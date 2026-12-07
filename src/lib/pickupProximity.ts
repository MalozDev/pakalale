import { haversineKm, type Coordinates } from "@/lib/geo";

interface PickupLocationSample extends Coordinates {
  updatedAt: number;
  accuracyMeters: number;
  speedKmh: number | null;
  eastKmh: number;
  northKmh: number;
}

interface PickupMetrics {
  distanceKm: number | null;
  customerSpeedKmh: number | null;
  etaMinutes: number | null;
}

const recentLocations = new Map<string, PickupLocationSample>();
const SAMPLE_MAX_AGE_MS = 90_000;
const MAX_ACCURACY_METERS = 100;
const MAX_SPEED_KMH = 45;
const MIN_MOVEMENT_KM = 0.012;

export function recordPickupLocation(
  orderId: string,
  location: Coordinates & { accuracyMeters?: number },
  updatedAt = Date.now()
) {
  const accuracyMeters = location.accuracyMeters ?? Number.POSITIVE_INFINITY;
  const previous = recentLocations.get(orderId);
  let speedKmh: number | null = null;
  let eastKmh = 0;
  let northKmh = 0;

  if (
    previous &&
    updatedAt > previous.updatedAt &&
    updatedAt - previous.updatedAt <= SAMPLE_MAX_AGE_MS &&
    accuracyMeters <= MAX_ACCURACY_METERS &&
    previous.accuracyMeters <= MAX_ACCURACY_METERS
  ) {
    const elapsedHours = (updatedAt - previous.updatedAt) / 3_600_000;
    const movementKm = haversineKm(previous, location);

    if (movementKm < MIN_MOVEMENT_KM) {
      speedKmh = 0;
    } else {
      const observedSpeed = movementKm / elapsedHours;
      if (observedSpeed <= MAX_SPEED_KMH) {
        const latitudeRadians = ((previous.lat + location.lat) / 2) * Math.PI / 180;
        const eastKm = (location.lng - previous.lng) * 111.32 * Math.cos(latitudeRadians);
        const northKm = (location.lat - previous.lat) * 110.574;
        eastKmh = eastKm / elapsedHours;
        northKmh = northKm / elapsedHours;
        speedKmh = observedSpeed;
      }
    }
  }

  recentLocations.set(orderId, { ...location, accuracyMeters, updatedAt, speedKmh, eastKmh, northKmh });
}

export function getPickupMetrics(
  orderId: string,
  shop: Coordinates | null,
  customer: Coordinates | null
): PickupMetrics {
  const customerSample = recentLocations.get(orderId);
  const now = Date.now();
  const freshCustomer = customerSample && now - customerSample.updatedAt <= SAMPLE_MAX_AGE_MS ? customerSample : null;
  const customerPoint = freshCustomer || customer;
  const distanceKm = shop && customerPoint ? haversineKm(shop, customerPoint) : null;
  const customerSpeedKmh = freshCustomer?.speedKmh ?? null;

  let etaMinutes: number | null = null;
  if (
    distanceKm !== null &&
    freshCustomer &&
    freshCustomer.speedKmh !== null &&
    distanceKm <= 0.02
  ) {
    etaMinutes = 0;
  } else if (distanceKm !== null && freshCustomer && shop && freshCustomer.speedKmh !== null) {
    const east = (freshCustomer.lng - shop.lng) * 111.32 * Math.cos(((freshCustomer.lat + shop.lat) / 2) * Math.PI / 180);
    const north = (freshCustomer.lat - shop.lat) * 110.574;
    const distance = Math.hypot(east, north);
    if (distance > 0) {
      const closingSpeedKmh = -((freshCustomer.eastKmh * east + freshCustomer.northKmh * north) / distance);
      if (closingSpeedKmh >= 0.5) etaMinutes = Math.max(1, Math.round((distanceKm / closingSpeedKmh) * 60));
    }
  }

  return { distanceKm, customerSpeedKmh, etaMinutes };
}

export function clearPickupProximity(orderId: string) {
  recentLocations.delete(orderId);
}
