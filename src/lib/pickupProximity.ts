import { haversineKm, type Coordinates } from "@/lib/geo";

interface PickupLocationSample extends Coordinates {
  updatedAt: number;
  accuracyMeters: number;
}

interface PickupProximity {
  speedKmh: number | null;
}

const recentLocations = new Map<string, PickupLocationSample>();
const proximityByOrder = new Map<string, PickupProximity>();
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
        const previousSpeed = proximityByOrder.get(orderId)?.speedKmh;
        speedKmh = previousSpeed === null || previousSpeed === undefined
          ? observedSpeed
          : previousSpeed * 0.65 + observedSpeed * 0.35;
      }
    }
  }

  recentLocations.set(orderId, { ...location, accuracyMeters, updatedAt });
  proximityByOrder.set(orderId, { speedKmh });
}

export function getPickupProximity(orderId: string, distanceKm: number) {
  const lastLocation = recentLocations.get(orderId);
  if (!lastLocation || Date.now() - lastLocation.updatedAt > SAMPLE_MAX_AGE_MS) {
    return { speedKmh: null, etaMinutes: null };
  }

  const proximity = proximityByOrder.get(orderId);
  const speedKmh = proximity?.speedKmh ?? null;
  const etaMinutes = speedKmh !== null && speedKmh >= 0.5
    ? Math.max(1, Math.round((distanceKm / speedKmh) * 60))
    : null;

  return { speedKmh, etaMinutes };
}

export function clearPickupProximity(orderId: string) {
  recentLocations.delete(orderId);
  proximityByOrder.delete(orderId);
}
