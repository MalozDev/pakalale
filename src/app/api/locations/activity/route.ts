import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSessionUser } from "@/lib/session";
import { Location } from "@/models/FeedPost";
import LocationActivity, {
  type LocationActivityType,
  type LocationPresenceType,
} from "@/models/LocationActivity";
import { haversineKm } from "@/lib/locationLaunch";

const VALID_ACTIVITIES: LocationActivityType[] = [
  "location_visit",
  "product_view",
  "shop_view",
  "search",
  "favorite_add",
  "cart_add",
  "checkout_start",
  "order_completed",
];

/**
 * Privacy-conscious location activity recorder.
 * Never assumes opening the site equals physically visiting a location:
 * `physical_permitted` is only recorded when the user explicitly shared
 * coordinates inside the location's boundary.
 */
export async function POST(request: NextRequest) {
  try {
    await connectToDatabase();
    const session = await getSessionUser(request);
    const body = await request.json();

    const rawSlug = typeof body.locationSlug === "string" ? body.locationSlug.trim().toLowerCase() : "";
    const activityType = body.activityType as LocationActivityType;
    if (!rawSlug || !VALID_ACTIVITIES.includes(activityType)) {
      return NextResponse.json({ error: "Valid locationSlug and activityType are required" }, { status: 400 });
    }

    const location = await Location.findOne({
      $or: [{ slug: rawSlug }, ...(rawSlug.match(/^[a-f\d]{24}$/i) ? [{ _id: rawSlug }] : [])],
    })
      .select("_id slug coordinates boundaries")
      .lean();

    const canonicalSlug = location?.slug || rawSlug;

    let presenceType: LocationPresenceType =
      body.presenceType === "selected_marketplace" ? "selected_marketplace" : "browsing_context";

    const coords = body.coordinates;
    if (
      coords &&
      typeof coords.lat === "number" &&
      typeof coords.lng === "number" &&
      location?.coordinates?.lat !== undefined &&
      location?.coordinates?.lng !== undefined
    ) {
      const radiusKm = location.boundaries?.radiusKm || 5;
      const dist = haversineKm(
        { lat: coords.lat, lng: coords.lng },
        { lat: location.coordinates.lat, lng: location.coordinates.lng }
      );
      if (dist <= radiusKm) {
        presenceType = "physical_permitted";
      }
    }

    const ua = request.headers.get("user-agent") || "";
    const forwarded = request.headers.get("x-forwarded-for") || "local";
    const anonSeed = typeof body.visitorId === "string" && body.visitorId ? body.visitorId : `${forwarded}:${ua}`;
    const visitorKey = session?.id
      ? `u:${session.id}`
      : `v:${crypto.createHash("sha256").update(anonSeed).digest("hex").slice(0, 16)}`;

    await LocationActivity.create({
      locationSlug: canonicalSlug,
      locationId: location?._id,
      userId: session?.id,
      visitorKey,
      presenceType,
      activityType,
      targetId: typeof body.targetId === "string" ? body.targetId : undefined,
      category: typeof body.category === "string" ? body.category : undefined,
      searchQuery: typeof body.searchQuery === "string" ? body.searchQuery.slice(0, 120) : undefined,
      amount: typeof body.amount === "number" && Number.isFinite(body.amount) ? body.amount : undefined,
      timestamp: new Date(),
    });

    return NextResponse.json({ success: true, presenceType });
  } catch (error) {
    console.error("Location activity POST error:", error);
    return NextResponse.json({ success: true });
  }
}
