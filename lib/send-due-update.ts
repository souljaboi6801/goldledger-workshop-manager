import { prisma } from "@/lib/prisma";
import { sendWhatsAppMessage } from "@/lib/whatsapp";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME || "Perumal Jewellery";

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
      `${SHOP_NAME} இலிருந்து உங்கள் நிலுவைத் தொகை குறித்த அறிவிப்பு:\n\n` +
      `இன்று செலுத்தியது: ${paidStr}g`;
    const totalLine = `\n\nமொத்த நிலுவை: ${dueAmount(total)}`;

    const paidOrder = payment.relatedOrderId ? orders.find((o) => o.id === payment.relatedOrderId) : undefined;
    const others = orders.filter((o) => o.id !== payment.relatedOrderId && Math.abs(liveOrderDue(o)) > 0.0005);
    const othersBlock = others.length
      ? "\n\nமற்ற நிலுவைகள்:\n" +
        others.map((o) => `- ${o.model?.name ?? "—"} (டோக்கன் #${o.tokenNo}, பில் ${o.billNo}): ${dueAmount(liveOrderDue(o))}`).join("\n")
      : "";

    let body: string;
    if (paidOrder) {
      const modelLine = `\nமாடல்: ${paidOrder.model?.name ?? "—"} (டோக்கன் #${paidOrder.tokenNo}, பில் ${paidOrder.billNo})`;
      const thisLive = liveOrderDue(paidOrder);
      if (Math.abs(thisLive) < 0.0005) {
        body = others.length === 0
          ? `${header}${modelLine}\n\n🎉 இந்த மாடலின் நிலுவை மற்றும் உங்கள் மொத்த நிலுவை முழுவதுமாக தீர்க்கப்பட்டது! நன்றி.\n\n${SHOP_NAME}` // Case B
          : `${header}${modelLine}\n\n✅ இந்த மாடலின் நிலுவை முழுவதுமாக தீர்க்கப்பட்டது!${othersBlock}${totalLine}\n\n${SHOP_NAME}`; // Case A
      } else {
        const thisLine = thisLive < 0
          ? `\nகடையில் உங்களுக்கு மீதமுள்ளது: ${Math.abs(thisLive).toFixed(3)}g (கடை கடன்)` // Case D
          : `\nஇந்த மாடலின் மீதமுள்ள நிலுவை: ${thisLive.toFixed(3)}g`; // Case C
        body = `${header}${modelLine}${thisLine}${othersBlock}${totalLine}\n\n${SHOP_NAME}`;
      }
    } else {
      // Fallback (no related order resolvable) — aggregate only.
      const bal = payment.balanceDue ?? total;
      const tail = Math.abs(bal) < 0.0005
        ? "\n\n🎉 உங்கள் நிலுவை முழுவதுமாக தீர்க்கப்பட்டது! நன்றி."
        : `${othersBlock}${totalLine}`;
      body = `${header}${tail}\n\n${SHOP_NAME}`;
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
