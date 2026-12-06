import { prisma } from "@/lib/prisma";

/**
 * Escrow settlement.
 *
 * New Airtel Money orders are created with `escrow.status = "held"`. The money
 * only moves when the customer confirms they got the goods:
 *
 *   goods amount  → shop owner
 *   delivery fee  → delivery partner (Yango)
 *
 * Cash pickup orders carry `escrow.status = "cash"`; completing one only marks
 * the cash as collected. Both paths are idempotent, so a double confirm cannot
 * pay out twice.
 */

export interface Settlement {
  changed: boolean;
  status: "held" | "released" | "refunded" | "cash" | "none";
  amount: number;
  goodsAmount: number;
  deliveryFee: number;
  shopPayout: number;
  courierPayout: number;
  cash: boolean;
}

const EMPTY: Settlement = {
  changed: false,
  status: "none",
  amount: 0,
  goodsAmount: 0,
  deliveryFee: 0,
  shopPayout: 0,
  courierPayout: 0,
  cash: false,
};

export async function settleOrderPayment(orderId: string | { toString(): string }): Promise<Settlement> {
  const id = typeof orderId === "string" ? orderId : orderId.toString();
  const order = await prisma.order.findUnique({
    where: { id },
    include: { escrow: true },
  });
  if (!order?.escrow) return EMPTY;

  const { escrow } = order;
  if (escrow.status === "Held") {
    const shopPayout = Number(escrow.goodsAmount) || Number(order.subtotal) || Number(order.total);
    const courierPayout = Number(escrow.deliveryFee) || Number(order.deliveryFee) || 0;
    const claimed = await prisma.orderEscrow.updateMany({
      where: { orderId: id, status: "Held" },
      data: {
        status: "Released",
        shopPayout,
        courierPayout,
        releasedAt: new Date(),
      },
    });
    if (claimed.count !== 1) return { ...EMPTY, status: "released" };
    return {
      changed: true,
      status: "released",
      amount: Number(escrow.amount),
      goodsAmount: shopPayout,
      deliveryFee: courierPayout,
      shopPayout,
      courierPayout,
      cash: false,
    };
  }

  if (escrow.status === "Cash") {
    const claimed = await prisma.orderEscrow.updateMany({
      where: { orderId: id, status: "Cash", releasedAt: null },
      data: { releasedAt: new Date() },
    });
    return {
      changed: claimed.count === 1,
      status: "cash",
      amount: Number(escrow.amount),
      goodsAmount: Number(escrow.goodsAmount),
      deliveryFee: 0,
      shopPayout: Number(escrow.goodsAmount),
      courierPayout: 0,
      cash: true,
    };
  }

  return {
    changed: false,
    status: escrow.status.toLowerCase() as Settlement["status"],
    amount: Number(escrow.amount),
    goodsAmount: Number(escrow.goodsAmount),
    deliveryFee: Number(escrow.deliveryFee),
    shopPayout: Number(escrow.shopPayout || 0),
    courierPayout: Number(escrow.courierPayout || 0),
    cash: false,
  };
}

/** A cancelled order gives the customer their escrow back. */
export async function refundOrderPayment(orderId: string | { toString(): string }): Promise<boolean> {
  const id = typeof orderId === "string" ? orderId : orderId.toString();
  const claimed = await prisma.orderEscrow.updateMany({
    where: { orderId: id, status: "Held" },
    data: { status: "Refunded", refundedAt: new Date() },
  });
  return claimed.count === 1;
}
