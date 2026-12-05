import PlatformConfig from "@/models/PlatformConfig";

export type NormalizedTxStatus = "successful" | "pending" | "failed" | "refunded";

export async function getPlatformRates() {
  const cfg = await PlatformConfig.findOne({ key: "default" }).lean();
  return {
    commissionRate: cfg?.commissionRate ?? 0.05,
    serviceFeeFlat: cfg?.serviceFeeFlat ?? 0,
    defaultLaunchLocationSlug: cfg?.defaultLaunchLocationSlug ?? "cbu",
  };
}

/**
 * Classifies an Order document into a financial transaction status, using
 * explicit `paymentStatus`, `escrow.status`, and `status` consistently across
 * Dashboard, Transactions, and Revenue.
 */
export function classifyOrderTransaction(order: {
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  total?: number;
  subtotal?: number;
  deliveryFee?: number;
  commissionAmount?: number;
  commissionRate?: number;
  escrow?: {
    status?: string;
    amount?: number;
    goodsAmount?: number;
    deliveryFee?: number;
    shopPayout?: number;
    courierPayout?: number;
    reference?: string;
    heldAt?: Date;
    releasedAt?: Date;
    refundedAt?: Date;
  };
}, defaultCommissionRate: number) {
  const goodsAmount = order.escrow?.goodsAmount ?? order.subtotal ?? Math.max(0, (order.total || 0) - (order.deliveryFee || 0));
  const deliveryFee = order.escrow?.deliveryFee ?? order.deliveryFee ?? 0;
  const totalAmount = order.total || order.escrow?.amount || goodsAmount + deliveryFee;

  let txStatus: NormalizedTxStatus = "pending";
  if (order.paymentStatus === "refunded" || order.escrow?.status === "refunded") {
    txStatus = "refunded";
  } else if (order.paymentStatus === "failed") {
    txStatus = "failed";
  } else if (order.status === "cancelled") {
    txStatus = order.escrow?.status === "refunded" ? "refunded" : "failed";
  } else if (
    order.paymentStatus === "paid" ||
    order.escrow?.status === "released" ||
    order.status === "completed" ||
    order.status === "delivered"
  ) {
    txStatus = "successful";
  } else {
    txStatus = "pending";
  }

  const rate = order.commissionRate ?? defaultCommissionRate;
  const commission =
    order.commissionAmount !== undefined
      ? order.commissionAmount
      : Math.round(goodsAmount * rate * 100) / 100;
  const shopPayout =
    order.escrow?.shopPayout !== undefined
      ? order.escrow.shopPayout
      : Math.max(0, Math.round((goodsAmount - commission) * 100) / 100);

  return {
    txStatus,
    totalAmount,
    goodsAmount,
    deliveryFee,
    commission,
    commissionRate: rate,
    shopPayout,
    paymentMethod: (order.paymentMethod || "cash").toLowerCase(),
  };
}
