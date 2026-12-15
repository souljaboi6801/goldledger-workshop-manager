import { config } from "dotenv";
import type { TouchType } from "../lib/weightCalc";

// Load env BEFORE importing lib/prisma (it reads DATABASE_URL at module load).
config({ path: ".env.local" });
config();

/**
 * One-time backfill: recompute `weight` for every order that has a touch/fineness
 * pair, using the same floor-based formula as the Receiving form (lib/weightCalc.ts).
 * Fixes historical rows that were saved with the old Math.round(...) auto-calc,
 * which could round the 3rd decimal up instead of always flooring it to 0.
 *
 * Defaults to a dry run (no writes). Pass --apply to actually update rows:
 *   npx tsx scripts/fix-weight-calculation.ts            (dry run)
 *   npx tsx scripts/fix-weight-calculation.ts --apply     (writes)
 */
async function run() {
  const { prisma } = await import("../lib/prisma");
  const { calcWeight } = await import("../lib/weightCalc");

  const apply = process.argv.includes("--apply");
  console.log(apply ? "Running in APPLY mode (will write changes)." : "Running in DRY-RUN mode (no writes).");
  console.log("─────────────────────────────────────────");

  const orders = await prisma.order.findMany({
    where: {
      phoneOrder: false,
      touchValue: { gt: 0 },
      fineness: { gt: 0 },
    },
    select: {
      id: true,
      billNo: true,
      tokenNo: true,
      weight: true,
      touchValue: true,
      touchType: true,
      customPurity: true,
      fineness: true,
      status: true,
    },
    orderBy: { tokenNo: "asc" },
  });

  console.log(`Found ${orders.length} orders with a touch/fineness pair to check`);
  console.log("─────────────────────────────────────────");

  // Flooring vs. the old Math.round on the SAME raw value can never differ by more
  // than 0.01 (one cent at the 2nd decimal). A bigger gap means the stored weight
  // didn't come from this formula at all (manual entry/override) — never auto-touch those.
  const MAX_ROUNDING_DRIFT = 0.011;

  let changedCount = 0;
  let skippedCount = 0;
  let flaggedCount = 0;
  let errorCount = 0;
  let completedOrDeliveredChanged = 0;

  for (const order of orders) {
    try {
      // touchValue/fineness are guaranteed > 0 by the query filter.
      const touchType: TouchType =
        order.touchType === "full" ? "full" : order.touchType === "purity" ? "purity" : "half";

      const correctWeight = calcWeight(order.touchValue!, order.fineness, touchType, order.customPurity ?? undefined);
      if (correctWeight <= 0) {
        skippedCount++;
        continue;
      }

      const currentWeight = order.weight;
      const difference = Math.abs(currentWeight - correctWeight);

      // Tolerance of 0.001 to ignore float-precision noise, not real 1-cent differences.
      if (difference <= 0.001) {
        skippedCount++;
        continue;
      }

      if (difference > MAX_ROUNDING_DRIFT) {
        console.log(
          `⚠ SKIPPED (not a rounding difference — needs manual review) Bill ${order.billNo} / ` +
          `Token ${order.tokenNo} [${order.status}]: stored ${currentWeight.toFixed(3)} vs ` +
          `formula ${correctWeight.toFixed(3)} (touch ${order.touchValue}, fineness ${order.fineness}, ${touchType})`
        );
        flaggedCount++;
        continue;
      }

      const tag = ["completed", "delivered"].includes(order.status) ? ` [${order.status}]` : "";
      if (tag) completedOrDeliveredChanged++;

      console.log(
        `${apply ? "✓ Fixed" : "  Would fix"} Bill ${order.billNo} / Token ${order.tokenNo}${tag}: ` +
        `${currentWeight.toFixed(3)} → ${correctWeight.toFixed(3)}`
      );

      if (apply) {
        await prisma.order.update({ where: { id: order.id }, data: { weight: correctWeight } });
      }
      changedCount++;
    } catch (e) {
      console.error(`✗ Error on Order ID ${order.id}:`, e);
      errorCount++;
    }
  }

  console.log("─────────────────────────────────────────");
  console.log(`${apply ? "Updated" : "Would update"}: ${changedCount} orders`);
  console.log(`Skipped (already correct): ${skippedCount}`);
  console.log(`Flagged for manual review (not touched): ${flaggedCount}`);
  console.log(`Errors: ${errorCount}`);
  if (completedOrDeliveredChanged > 0) {
    console.log(
      `\n⚠ ${completedOrDeliveredChanged} of those are completed/delivered orders. Their orderBalance/` +
      `originalBalance were computed from the OLD weight and will NOT be recalculated by this script.`
    );
  }
  console.log("─────────────────────────────────────────");
}

run().then(() => process.exit(0)).catch((e) => { console.error("Script failed:", e); process.exit(1); });
