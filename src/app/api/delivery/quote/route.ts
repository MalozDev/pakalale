import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildQuote, distanceBetweenKm, estimateDistanceKm } from "@/lib/delivery/pricing";
import { DELIVERY_INTEGRATION_ENABLED } from "@/lib/delivery/config";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Prices a delivery before checkout. One quote per shop because each shop has
 * its own pickup pin. The returned `quoteId` is signed and is required when the
 * order is placed, so the browser cannot decide its own delivery fee.
 */
export async function POST(request: NextRequest) {
  if (!DELIVERY_INTEGRATION_ENABLED) {
    return NextResponse.json(
      { error: "Delivery quotes are unavailable until the delivery integration is configured", code: "DELIVERY_NOT_CONFIGURED" },
      { status: 503 }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const shopIds: unknown[] = Array.isArray(body.shopIds) ? body.shopIds : [];
    const provider = body.provider;
    const address = typeof body.deliveryAddress === "string" ? body.deliveryAddress.trim() : "";
    const customerCoordinates =
      body.customerCoordinates && typeof body.customerCoordinates.lat === "number" && typeof body.customerCoordinates.lng === "number"
        ? { lat: body.customerCoordinates.lat, lng: body.customerCoordinates.lng }
        : undefined;

    if (provider !== "yango") {
      return NextResponse.json({ error: "Choose Yango or pick up from the shop" }, { status: 400 });
    }
    if (shopIds.length === 0 || shopIds.length > 20 || !shopIds.every((id) => typeof id === "string" && UUID_PATTERN.test(id))) {
      return NextResponse.json({ error: "Invalid shop list" }, { status: 400 });
    }
    if (!address) {
      return NextResponse.json({ error: "Add a delivery address to see the courier price" }, { status: 400 });
    }

    const shops = await prisma.shop.findMany({
      where: { id: { in: shopIds as string[] } },
      select: { id: true, name: true, latitude: true, longitude: true },
    });

    const quotes = shops.map((shop) => {
      const id = shop.id;
      const distanceKm =
        customerCoordinates && shop.latitude !== null && shop.longitude !== null
          ? distanceBetweenKm({ lat: shop.latitude, lng: shop.longitude }, customerCoordinates)
          : estimateDistanceKm(`${id}:${address.toLowerCase()}`);
      return buildQuote({ shopId: id, provider: "yango", distanceKm: Math.max(1, distanceKm), address });
    });

    return NextResponse.json({
      quotes,
      // The UI labels this so nobody mistakes a sandbox price for Yango's live one.
      placeholder: !process.env.YANGO_DELIVERY_TOKEN,
    });
  } catch (error) {
    console.error("Delivery quote error:", error);
    return NextResponse.json({ error: "Could not calculate the delivery price" }, { status: 500 });
  }
}
