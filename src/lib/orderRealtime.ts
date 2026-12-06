import { normalizeOrderStatus, orderStatusLabel } from "@/lib/orderStatus";

type IoLike = {
  to: (room: string) => { emit: (event: string, payload: unknown) => unknown };
};

interface OrderStatusUpdate {
  orderId: string;
  customerId: string;
  shopOwnerId?: string;
  status: string;
  previousStatus?: string;
  deliveryMethod?: string;
  actorId?: string;
  cancellationReason?: string;
}

function getIo(): IoLike | null {
  const global = globalThis as typeof globalThis & { __pakalaleIo?: IoLike };
  return global.__pakalaleIo ?? null;
}

export function emitOrderStatusChanged(update: OrderStatusUpdate) {
  const io = getIo();
  if (!io) {
    console.warn("Order status update was not sent: Socket.IO server is unavailable");
    return;
  }

  const status = normalizeOrderStatus(update.status);
  const previousStatus = update.previousStatus
    ? normalizeOrderStatus(update.previousStatus)
    : undefined;
  if (previousStatus === status) return;

  const orderRef = `#${update.orderId.slice(-6).toUpperCase()}`;
  const label = orderStatusLabel(status, update.deliveryMethod);
  const message = update.cancellationReason
    ? `Order ${orderRef} is now ${label.toLowerCase()}. Reason: ${update.cancellationReason}`
    : `Order ${orderRef} is now ${label.toLowerCase()}.`;
  const payload = {
    orderId: update.orderId,
    orderRef,
    status,
    previousStatus,
    title: `Order ${orderRef}: ${label}`,
    message,
    actorId: update.actorId,
  };
  const recipients = new Set(
    [update.customerId, update.shopOwnerId].filter((userId): userId is string => Boolean(userId))
  );

  try {
    for (const userId of recipients) {
      io.to(`user:${userId}`).emit("order_status_changed", payload);
    }
  } catch (error) {
    console.error("Failed to emit order status update:", error);
  }
}
