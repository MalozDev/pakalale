import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { LocationActivityType as DbActivityType, LocationPresenceType as DbPresenceType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { haversineKm } from "@/lib/geo";

const ACTIVITY_TYPES: Record<string, DbActivityType> = {
  location_visit: DbActivityType.LocationVisit,
  product_view: DbActivityType.ProductView,
  shop_view: DbActivityType.ShopView,
  search: DbActivityType.Search,
  favorite_add: DbActivityType.FavoriteAdd,
  cart_add: DbActivityType.CartAdd,
  checkout_start: DbActivityType.CheckoutStart,
  order_completed: DbActivityType.OrderCompleted,
};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function boundaryRadiusKm(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 5;
  const radius = (value as Record<string, unknown>).radiusKm;
  return typeof radius === "number" && Number.isFinite(radius) && radius > 0 ? radius : 5;
}

/**
 * Privacy-conscious location activity recorder.
 * Never assumes opening the site equals physically visiting a location:
 * `physical_permitted` is only recorded when the user explicitly shared
 * coordinates inside the location's boundary.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    const body = await request.json();

    const rawSlug = typeof body.locationSlug === "string" ? body.locationSlug.trim().toLowerCase() : "";
    const activityType = typeof body.activityType === "string" ? ACTIVITY_TYPES[body.activityType] : undefined;
    if (!rawSlug || !activityType) {
      return NextResponse.json({ error: "Valid locationSlug and activityType are required" }, { status: 400 });
    }

    const location = await prisma.location.findFirst({
      where: {
        OR: [{ slug: rawSlug }, ...(UUID_PATTERN.test(rawSlug) ? [{ id: rawSlug }] : [])],
      },
      select: { id: true, slug: true, latitude: true, longitude: true, boundaries: true },
    });

    const canonicalSlug = location?.slug || rawSlug;

    let presenceType: DbPresenceType = body.presenceType === "selected_marketplace"
      ? DbPresenceType.SelectedMarketplace
      : DbPresenceType.BrowsingContext;

    const coords = body.coordinates;
    if (
      coords &&
      typeof coords.lat === "number" &&
      typeof coords.lng === "number" &&
      location?.latitude !== null && location?.latitude !== undefined &&
      location?.longitude !== null && location?.longitude !== undefined
    ) {
      const radiusKm = boundaryRadiusKm(location.boundaries);
      const dist = haversineKm(
        { lat: coords.lat, lng: coords.lng },
        { lat: location.latitude, lng: location.longitude }
      );
      if (dist <= radiusKm) {
        presenceType = DbPresenceType.PhysicalPermitted;
      }
    }

    const ua = request.headers.get("user-agent") || "";
    const forwarded = request.headers.get("x-forwarded-for") || "local";
    const anonSeed = typeof body.visitorId === "string" && body.visitorId ? body.visitorId : `${forwarded}:${ua}`;
    const visitorKey = session?.id
      ? `u:${session.id}`
      : `v:${crypto.createHash("sha256").update(anonSeed).digest("hex").slice(0, 16)}`;

    await prisma.locationActivity.create({
      data: {
        locationSlug: canonicalSlug,
        locationId: location?.id,
        userId: session?.id,
        visitorKey,
        presenceType,
        activityType,
        targetId: typeof body.targetId === "string" ? body.targetId : undefined,
        category: typeof body.category === "string" ? body.category : undefined,
        searchQuery: typeof body.searchQuery === "string" ? body.searchQuery.slice(0, 120) : undefined,
        amount: typeof body.amount === "number" && Number.isFinite(body.amount) ? body.amount : undefined,
      },
    });

    return NextResponse.json({ success: true, presenceType });
  } catch (error) {
    console.error("Location activity POST error:", error);
    return NextResponse.json({ success: true });
  }
}
