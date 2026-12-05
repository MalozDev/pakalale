import { Location } from "@/models/FeedPost";

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Ensures Copperbelt University (CBU) is available as Pakalale's initial
 * launched campus market without touching existing locations.
 */
export async function ensureCbuLaunchLocation() {
  await Location.updateOne(
    { slug: "cbu" },
    {
      $setOnInsert: {
        name: "Copperbelt University (CBU)",
        slug: "cbu",
        description:
          "Copperbelt University campus marketplace serving students, staff, and nearby Kitwe vendors.",
        category: "University",
        locationType: "campus",
        hierarchy: {
          country: "Zambia",
          province: "Copperbelt",
          district: "Kitwe",
          town: "Kitwe",
          area: "Jambo Drive / CBU Campus",
        },
        status: "active",
        launchedAt: new Date(),
        boundaries: {
          radiusKm: 3.5,
          boundsLabel: "CBU Main Campus, Jambo Drive & Riverside",
        },
        specialties: [
          "Electronics",
          "Books & Stationery",
          "Food & Snacks",
          "Fashion",
          "Campus Services",
        ],
        hours: "6:00 AM - 10:00 PM",
        contact: "+260 212 222066",
        coordinates: { lat: -12.8056, lng: 28.2397 },
        shopCount: 0,
        userCount: 0,
        rating: 0,
      },
    },
    { upsert: true }
  );
}
