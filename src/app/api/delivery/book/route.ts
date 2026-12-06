import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { emitOrderStatusChanged } from "@/lib/orderRealtime";
import { getSessionUser } from "@/lib/session";
import { bookOrderCourier } from "@/lib/delivery/booking";
import { normalizeOrderStatus } from "@/lib/orderStatus";
import { DELIVERY_INTEGRATION_ENABLED } from "@/lib/delivery/config";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Books (or retries booking) the courier for an approved delivery order. The
 * normal path calls this from the order approval step; this route exists for
 * the shop's "Retry courier booking" button when Yango was unreachable.
 */
export async function POST(request: NextRequest) {
  if (!DELIVERY_INTEGRATION_ENABLED) {
    return NextResponse.json(
      { error: "Delivery booking is unavailable until the delivery integration is configured", code: "DELIVERY_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  try {
    const session = await getSessionUser(request);
    if (!session) return NextResponse.json({ error: "Please sign in" }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const orderId = body.orderId;
    if (typeof orderId !== "string" || !UUID_PATTERN.test(orderId)) {
      return NextResponse.json({ error: "Invalid order" }, { status: 400 });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        shop: { select: { id: true, name: true, ownerId: true, contactPhone: true } },
        customer: { select: { id: true, firstName: true, lastName: true } },
        delivery: true,
      },
    });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const shop = order.shop;
    if (session.role !== "admin" && shop.ownerId !== session.id) {
      return NextResponse.json({ error: "You cannot book this delivery" }, { status: 403 });
    }
    if (order.deliveryMethod === "Pickup") {
      return NextResponse.json({ error: "Pickup orders do not need a courier" }, { status: 400 });
    }
    if (order.status !== "Approved") {
      return NextResponse.json({ error: "Confirm the order before booking a courier" }, { status: 409 });
    }
    if (order.delivery?.externalId) {
      return NextResponse.json({ error: "A courier is already booked for this order" }, { status: 409 });
    }

    const customerName =
      [order.customer.firstName, order.customer.lastName].filter(Boolean).join(" ") || "Customer";

    let booked;
    try {
      booked = await bookOrderCourier({
        id: order.id,
        provider: order.deliveryMethod === "Indrive" ? "indrive" : "yango",
        shopName: shop.name,
        shopPhone: shop.contactPhone,
        customerName,
        customerPhone: order.customerPhone || "",
        deliveryAddress: order.deliveryAddress || undefined,
        note: order.notes || undefined,
        pickup: order.delivery?.pickupLat === null || order.delivery?.pickupLng === null || !order.delivery
          ? undefined
          : { lat: Number(order.delivery.pickupLat), lng: Number(order.delivery.pickupLng) },
        dropoff: order.delivery?.dropoffLat === null || order.delivery?.dropoffLng === null || !order.delivery
          ? undefined
          : { lat: Number(order.delivery.dropoffLat), lng: Number(order.delivery.dropoffLng) },
        distanceKm: order.delivery?.distanceKm === null || !order.delivery ? undefined : Number(order.delivery.distanceKm),
        trackingToken: order.deliveryAgentTrackingToken || undefined,
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The courier could not be booked";
      if (order.delivery) await prisma.orderDelivery.update({ where: { orderId }, data: { errorMessage: message.slice(0, 300), stage: "failed" } });
      return NextResponse.json({ error: message }, { status: 502 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const moved = await tx.order.updateMany({
        where: { id: order.id, status: "Approved" },
        data: {
          status: "AgentAssigned",
          deliveryAgentTrackingToken: booked.trackingToken,
          deliveryAgentName: booked.booking.agent.name,
          deliveryAgentPhone: booked.booking.agent.phone,
          deliveryAgentVehicle: booked.booking.agent.vehicle,
          deliveryAgentPlate: booked.booking.agent.plate,
        },
      });
      if (!moved.count || !order.delivery) return false;
      await tx.orderDelivery.update({
        where: { orderId: order.id },
        data: {
          provider: booked.booking.provider === "indrive" ? "Indrive" : "Yango",
          externalId: booked.booking.externalId,
          stage: booked.booking.stage,
          trackingUrl: booked.booking.trackingUrl,
          etaMinutes: booked.booking.etaMinutes,
          bookedAt: new Date(),
          isMock: booked.booking.mock,
          pickupLat: booked.booking.pickup.lat,
          pickupLng: booked.booking.pickup.lng,
          dropoffLat: booked.booking.dropoff.lat,
          dropoffLng: booked.booking.dropoff.lng,
          errorMessage: null,
        },
      });
      return true;
    });
    if (!updated) return NextResponse.json({ error: "This order changed while booking the courier" }, { status: 409 });

    emitOrderStatusChanged({
      orderId: order.id,
      customerId: order.customerId,
      shopOwnerId: shop.ownerId,
      status: normalizeOrderStatus("AgentAssigned"),
      previousStatus: normalizeOrderStatus(order.status),
      deliveryMethod: order.deliveryMethod.toLowerCase(),
      actorId: session.id,
    });

    const orderRef = `#${order.id.slice(-6).toUpperCase()}`;
    await createNotification({
      userId: order.customerId,
      type: "order",
      title: `Courier assigned ${orderRef}`,
      message: `${booked.booking.agent.name} is heading to ${shop.name} to collect your order. Open the order to follow the courier.`,
      actionUrl: "/customer/orders",
      relatedId: order.id,
    }).catch((error) => console.error("Courier notification failed:", error));

    return NextResponse.json({
      order: { id: order.id, status: "agent_assigned" },
      courier: {
        name: booked.booking.agent.name,
        phone: booked.booking.agent.phone,
        etaMinutes: booked.booking.etaMinutes,
        mock: booked.booking.mock,
      },
    });
  } catch (error) {
    console.error("Courier booking error:", error);
    return NextResponse.json({ error: "Could not book the courier" }, { status: 500 });
  }
}
