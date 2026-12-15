import { prisma } from "@/lib/prisma";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

type OrderWithDue = {
  id: string;
  tokenNo: number;
  billNo: string;
  orderBalance: number;
  originalBalance: number | null;
  goldReturnedImmediately: boolean;
  model: { name: string } | null;
  duePayments: { amountPaid: number }[];
};

/** Live per-order due = frozen completion anchor − linked payments (gold returned → 0). */
function liveOrderDue(o: OrderWithDue): number {
  const anchor = o.originalBalance ?? o.orderBalance ?? 0;
  const paid = o.duePayments.reduce((s, p) => s + p.amountPaid, 0);
  return o.goldReturnedImmediately ? 0 : anchor - (anchor > 0 ? paid : -paid);
}

/** One due amount, with shop-owes phrasing for negatives. */
function dueAmount(due: number): string {
  return `${Math.abs(due).toFixed(3)}g${due < -0.0005 ? " (கடை கடன்)" : ""}`;
}

/**
 * Transactional WhatsApp confirmation sent immediately after a customer's due changes
 * (Due-tab payment OR Edit Orders "Add Weight"). Breaks the due down by model/order:
 * which model the payment applied to, whether that order is cleared, and the remaining
 * due on the customer's other orders. NEVER throws — failures are caught and reported as
 * { whatsapp: "failed" } so the caller's due-update transaction always succeeds.
 *
 * Must be called AFTER the DuePayment + customer.totalDue have been committed, so the
 * live figures read from the DB already reflect this payment.
 */
export async function sendDueUpdateMessage(payment: {
  customerId: string;
  amountPaid: number;
  relatedOrderId?: string | null;
  balanceDue?: number;
}): Promise<{ whatsapp: "sent" | "failed" | "skipped"; customerName: string }> {
  let customerName = "customer";
  try {
    const customer = await prisma.customer.findUnique({ where: { id: payment.customerId } });
    if (!customer) return { whatsapp: "skipped", customerName };
    customerName = customer.name;
    if (!customer.phone) return { whatsapp: "skipped", customerName };

    const orders = (await prisma.order.findMany({
      where: { customerId: payment.customerId, status: { in: ["completed", "delivered"] } },
      include: { model: { select: { name: true } }, duePayments: { select: { amountPaid: true } } },
      orderBy: { createdAt: "desc" },
    })) as unknown as OrderWithDue[];

    const total = customer.totalDue;
    const paidStr = payment.amountPaid.toFixed(3);
    const header =
      `வணக்கம் ${customer.name} அவர்களே,\n\n` +
      `${SHOP_NAME} - உங்கள் Due அறிவிப்பு:\n\n` +
      `இன்று Pay பண்ணியது: ${paidStr}g`;
    const totalLine = `\n\nTotal Due: ${dueAmount(total)}`;

    // Group all due-bearing orders BY BILL (billNo + tokenNo). The bill-level due lives
    // on the primary row and siblings store 0, so summing the live per-order dues across
    // the bill yields the bill due. models = every item's model name (simple list, no
    // measurements). hasPaid marks the bill the payment was applied to.
    const billMap = new Map<string, { tokenNo: number; billNo: string; models: string[]; due: number; hasPaid: boolean }>();
    for (const o of orders) {
      const key = `${o.billNo}|${o.tokenNo}`;
      const entry = billMap.get(key) ?? { tokenNo: o.tokenNo, billNo: o.billNo, models: [], due: 0, hasPaid: false };
      if (o.model?.name) entry.models.push(o.model.name);
      entry.due += liveOrderDue(o);
      if (payment.relatedOrderId && o.id === payment.relatedOrderId) entry.hasPaid = true;
      billMap.set(key, entry);
    }
    const bills = [...billMap.values()];
    const paidBill = bills.find((b) => b.hasPaid);
    const modelsOf = (b: { models: string[] }) => (b.models.length ? b.models.join(", ") : "—");

    let body: string;
    if (paidBill) {
      const orderLine = `\nOrder: Bill ${paidBill.billNo} (Token #${paidBill.tokenNo}) — ${modelsOf(paidBill)}`;
      const others = bills.filter((b) => b !== paidBill && Math.abs(b.due) > 0.0005);
      const othersBlock = others.length
        ? "\n\nமற்ற Dues:\n" +
          others.map((b) => `- Bill ${b.billNo} — ${modelsOf(b)}: ${dueAmount(b.due)}`).join("\n")
        : "";
      const thisDue = paidBill.due;
      if (Math.abs(thisDue) < 0.0005) {
        body = others.length === 0
          ? `${header}${orderLine}\n\n🎉 இந்த Order மற்றும் உங்கள் மொத்த Due முழுவதும் Clear ஆகிவிட்டது! நன்றி.\n\n${SHOP_NAME}` // Case B
          : `${header}${orderLine}\n\n✅ இந்த Order-ன் Due Clear ஆகிவிட்டது!${othersBlock}${totalLine}\n\n${SHOP_NAME}`; // Case A
      } else {
        const thisLine = thisDue < 0
          ? `\nகடையில் உங்களுக்கு மீதமுள்ளது: ${Math.abs(thisDue).toFixed(3)}g (கடை கடன்)` // Case D
          : `\nமீதமுள்ள Due: ${thisDue.toFixed(3)}g`; // Case C
        body = `${header}${orderLine}${thisLine}${othersBlock}${totalLine}\n\n${SHOP_NAME}`;
      }
    } else {
      // Fallback (no related order resolvable) — list every bill with remaining due.
      const due = bills.filter((b) => Math.abs(b.due) > 0.0005);
      const block = due.length
        ? "\n\nDues:\n" + due.map((b) => `- Bill ${b.billNo} — ${modelsOf(b)}: ${dueAmount(b.due)}`).join("\n")
        : "";
      const bal = payment.balanceDue ?? total;
      body = Math.abs(bal) < 0.0005
        ? `${header}\n\n🎉 உங்கள் Due முழுவதும் Clear ஆகிவிட்டது! நன்றி.\n\n${SHOP_NAME}`
        : `${header}${block}${totalLine}\n\n${SHOP_NAME}`;
    }

    const res = await sendWhatsAppMessage(customer.phone, body);
    if (res.success) {
      await prisma.customer.update({ where: { id: customer.id }, data: { lastWhatsAppAlertAt: new Date() } });
      return { whatsapp: "sent", customerName };
    }
    console.error("Due update WhatsApp send failed:", res.error);
    return { whatsapp: "failed", customerName };
  } catch (e) {
    console.error("sendDueUpdateMessage error:", e);
    return { whatsapp: "failed", customerName };
  }
}
