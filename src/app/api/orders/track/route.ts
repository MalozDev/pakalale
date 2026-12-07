import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { normalizeOrderStatus } from "@/lib/orderStatus";
import { DELIVERY_INTEGRATION_ENABLED } from "@/lib/delivery/config";
import { emitCourierLocationUpdated, emitOrderStatusChanged } from "@/lib/orderRealtime";

/**
 * The delivery agent has no account in Pakalale, so the shop shares a tracking
 * link (`/track/<token>`) with them. The token is the only credential here: it
 * can read the delivery details of that one order, push its position and mark
 * the hand-off as delivered. It cannot touch anything else.
 */
const badToken = () => NextResponse.json({ error: "This tracking link is not valid" }, { status: 404 });

function validCoords(lat: unknown, lng: unknown) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

async function findByToken(token: string) {
  if (!token || token.length < 16) return null;
return prisma.order.findFirst({
    where: {
      deliveryAgentTrackingToken: token,
      status: { in: ["Approved", "AgentAssigned", "DeliveryInProgress"] },
    },
    include: {
      shop: { select: { id: true, name: true, ownerId: true, locationId: true, latitude: true, longitude: true, location: { select: { slug: true } } } },
      delivery: true,
      items: { select: { id: true } },
    },
  });}

export async function GET(request: NextRequest) {
  if (!DELIVERY_INTEGRATION_ENABLED) {
    return NextResponse.json(
      { error: "Delivery tracking is unavailable until the delivery integration is configured", code: "DELIVERY_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  try {
    const token = new URL(request.url).searchParams.get("token") || "";
    const order = await findByToken(token);
    if (!order) return badToken();

    return NextResponse.json({
      order: {
        status: normalizeOrderStatus(order.status),
        deliveryMethod: order.deliveryMethod.toLowerCase(),
        deliveryAddress: order.deliveryAddress,
        customerPhone: order.customerPhone,
        notes: order.notes,
        items: order.items.length,
        shop: { name: order.shop.name, locationId: order.shop.location?.slug || order.shop.locationId, coordinates: order.shop.latitude === null || order.shop.longitude === null ? undefined : { lat: order.shop.latitude, lng: order.shop.longitude } },
        delivery: {
          provider: order.delivery?.provider.toLowerCase(),
          stage: order.delivery?.stage,
          etaMinutes: order.delivery?.etaMinutes,
          dropoff: order.delivery && order.delivery.dropoffLat !== null && order.delivery.dropoffLng !== null ? { lat: Number(order.delivery.dropoffLat), lng: Number(order.delivery.dropoffLng) } : undefined,
          mock: order.delivery?.isMock,
        },
        agent: {
          name: order.deliveryAgentName,
          phone: order.deliveryAgentPhone,
          location: order.deliveryAgentLat === null || order.deliveryAgentLng === null ? undefined : { lat: order.deliveryAgentLat, lng: order.deliveryAgentLng, updatedAt: order.deliveryAgentLocationUpdatedAt },
        },
      },
    });
  } catch (error) {
    console.error("Order tracking GET error:", error);
    return NextResponse.json({ error: "Could not load this delivery" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!DELIVERY_INTEGRATION_ENABLED) {
    return NextResponse.json(
      { error: "Delivery tracking is unavailable until the delivery integration is configured", code: "DELIVERY_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const order = await findByToken(token);
    if (!order) return badToken();

    const status = normalizeOrderStatus(order.status);

    // The agent says the goods changed hands.
    if (body.action === "delivered") {
      if (status !== "delivery_in_progress") {
        return NextResponse.json({ error: "This order is not out for delivery" }, { status: 409 });
      }
      const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.order.updateMany({
          where: { id: order.id, deliveryAgentTrackingToken: token, status: "DeliveryInProgress" },
          data: { status: "Delivered" },
        });
        if (claimed.count !== 1) return false;
        if (order.delivery) await tx.orderDelivery.update({ where: { orderId: order.id }, data: { stage: "delivered", deliveredAt: new Date() } });
        return true;
      });
      if (!updated) {
        return NextResponse.json({ error: "This order was already updated" }, { status: 409 });
      }

      emitOrderStatusChanged({
        orderId: order.id,
        customerId: order.customerId,
        shopOwnerId: order.shop.ownerId,
        status: "delivered",
        previousStatus: "delivery_in_progress",
        deliveryMethod: order.deliveryMethod.toLowerCase(),
      });

const orderRef = `#${order.id.slice(-6).toUpperCase()}`;
      await Promise.all([
        createNotification({
          userId: order.customerId,
          type: "order",
          title: `Order delivered ${orderRef}`,
          message: `Your order from ${order.shop.name || "the shop"} has been delivered. Confirm you received it to complete the order.`,
          actionUrl: "/customer/orders",
          relatedId: order.id,
        }),
        order.shop.ownerId
          ? createNotification({
              userId: order.shop.ownerId,
              type: "order",
              title: `Order delivered ${orderRef}`,
              message: "The delivery agent marked this order as delivered. Waiting for the customer to confirm.",
              actionUrl: "/shop/orders",
              relatedId: order.id,
            })
          : Promise.resolve(null),
      ]).catch((error) => console.error("Delivered notifications failed:", error));

      return NextResponse.json({ order: { status: "delivered" } });
    }

    if (!validCoords(body.lat, body.lng)) {
      return NextResponse.json({ error: "A valid location is required" }, { status: 400 });
    }
    // The rider may share while heading to the shop and on the way to the
    // customer; both screens watch the same position.
    if (!["agent_assigned", "delivery_in_progress"].includes(status)) {
      return NextResponse.json({ error: "This delivery is not active" }, { status: 409 });
    }

    const locationUpdatedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { deliveryAgentLat: body.lat, deliveryAgentLng: body.lng, deliveryAgentLocationUpdatedAt: locationUpdatedAt },
      });
      if (order.delivery) await tx.orderDelivery.update({ where: { orderId: order.id }, data: { lastSyncedAt: new Date() } });
    });

    emitCourierLocationUpdated({
      orderId: order.id,
      customerId: order.customerId,
      shopOwnerId: order.shop.ownerId,
      lat: body.lat,
      lng: body.lng,
      updatedAt: locationUpdatedAt.toISOString(),
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Order tracking PUT error:", error);
    return NextResponse.json({ error: "Could not update the delivery location" }, { status: 500 });
  }
}
