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

interface PickupLocationUpdate {
  orderId: string;
  customerId: string;
  shopOwnerId?: string;
  updatedAt: string;
  sharing: boolean;
  distanceKm?: number;
  speedKmh?: number | null;
  etaMinutes?: number | null;
}

function getIo(): IoLike | null {
  const global = globalThis as typeof globalThis & { __pakalaleIo?: IoLike };
  return global.__pakalaleIo ?? null;
}

function emitToOrderParties(event: string, customerId: string, shopOwnerId: string | undefined, payload: unknown) {
  const io = getIo();
  if (!io) {
    console.warn(`Order event ${event} was not sent: Socket.IO server is unavailable`);
    return;
  }

  const recipients = new Set([customerId, shopOwnerId].filter((userId): userId is string => Boolean(userId)));
  try {
    for (const userId of recipients) io.to(`user:${userId}`).emit(event, payload);
  } catch (error) {
    console.error(`Failed to emit ${event}:`, error);
  }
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

export function emitDeliveryArrived(update: {
  orderId: string;
  customerId: string;
  shopOwnerId?: string;
  shopName: string;
}) {
  const orderRef = `#${update.orderId.slice(-6).toUpperCase()}`;
  emitToOrderParties("delivery_stage_changed", update.customerId, update.shopOwnerId, {
    orderId: update.orderId,
    deliveryStage: "delivery_arrived",
    status: "delivery_in_progress",
    title: `Courier arrived ${orderRef}`,
    message: `The courier has arrived at your address from ${update.shopName}. Handover is pending; the customer will confirm receipt after delivery is complete.`,
  });
}

export function emitCourierLocationUpdated(update: {
  orderId: string;
  customerId: string;
  shopOwnerId?: string;
  lat: number;
  lng: number;
  updatedAt: string;
}) {
  emitToOrderParties("courier_location_updated", update.customerId, update.shopOwnerId, {
    orderId: update.orderId,
    location: { lat: update.lat, lng: update.lng, updatedAt: update.updatedAt },
  });
}

export function emitPickupLocationUpdated(update: PickupLocationUpdate) {
  const io = getIo();
  if (!io) {
    console.warn("Pickup location update was not sent: Socket.IO server is unavailable");
    return;
  }

  const payload = {
    orderId: update.orderId,
    updatedAt: update.updatedAt,
    sharing: update.sharing,
    distanceKm: update.distanceKm,
    speedKmh: update.speedKmh,
    etaMinutes: update.etaMinutes,
  };
  const recipients = new Set(
    [update.customerId, update.shopOwnerId].filter((userId): userId is string => Boolean(userId))
  );

  try {
    for (const userId of recipients) {
      io.to(`user:${userId}`).emit("pickup_location_updated", payload);
    }
  } catch (error) {
    console.error("Failed to emit pickup location update:", error);
  }
}
