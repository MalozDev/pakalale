"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock3,
  ExternalLink,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  Store,
} from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import PickupMap from "@/components/orders/PickupMap";

interface PickupShop {
  name: string;
  locationId?: string;
  physicalAddress?: string | null;
  coordinates?: { lat?: number; lng?: number };
}

interface PickupJourneyProps {
  orderId: string;
  role: "customer" | "shop";
  status: string;
  shop: PickupShop;
  customerLocation?: { lat: number; lng: number; updatedAt?: string };
  customerDistanceKm?: number;
  customerSpeedKmh?: number | null;
  customerEtaMinutes?: number | null;
  onShared?: () => void | Promise<void>;
}

function shopPoint(shop: PickupShop) {
  if (typeof shop.coordinates?.lat !== "number" || typeof shop.coordinates?.lng !== "number") return null;
  return { lat: shop.coordinates.lat, lng: shop.coordinates.lng };
}

function directionsUrl(
  shop: PickupShop,
  customer: { lat: number; lng: number },
  role: PickupJourneyProps["role"]
) {
  const params = new URLSearchParams({ api: "1" });
  const point = shopPoint(shop);
  if (role === "shop") {
    params.set("destination", `${customer.lat},${customer.lng}`);
    if (point) params.set("origin", `${point.lat},${point.lng}`);
  } else {
    params.set("origin", `${customer.lat},${customer.lng}`);
    params.set(
      "destination",
      point
        ? `${point.lat},${point.lng}`
        : shop.physicalAddress?.trim() || [shop.name, shop.locationId].filter(Boolean).join(" ")
    );
  }
  params.set("travelmode", "driving");
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** Navigation from the customer's current position to the shop pin. */
function shopNavigationUrl(shop: PickupShop) {
  const point = shopPoint(shop);
  const destination = point
    ? `${point.lat},${point.lng}`
    : shop.physicalAddress?.trim() || [shop.name, shop.locationId].filter(Boolean).join(" ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

function formatDistance(distanceKm: number) {
  if (distanceKm < 1) return `${Math.max(1, Math.round(distanceKm * 1000))} m`;
  return `${distanceKm.toFixed(1)} km`;
}

function formatAge(seconds: number) {
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hr ago`;
}

export default function PickupJourney({
  orderId,
  role,
  status,
  shop,
  customerLocation,
  customerDistanceKm,
  customerSpeedKmh,
  customerEtaMinutes,
  onShared,
}: PickupJourneyProps) {
  const [sharing, setSharing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(0);
  const watchId = useRef<number | null>(null);
  const lastSent = useRef(0);
  const point = shopPoint(shop);

  const clearWatch = useCallback(() => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
    setSharing(false);
  }, []);

  useEffect(() => clearWatch, [clearWatch]);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, []);

  const share = useCallback(
    async (lat: number, lng: number, accuracy: number) => {
      const response = await fetch("/api/orders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: orderId, customerLocation: { lat, lng, accuracy } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not share your location");
      await onShared?.();
    },
    [onShared, orderId]
  );

  const startSharing = useCallback(() => {
    if (!("geolocation" in navigator)) {
      toast.error("This device cannot share its location");
      return;
    }
    if (watchId.current !== null) return;
    setSharing(true);
    watchId.current = navigator.geolocation.watchPosition(
      async (position) => {
        if (Date.now() - lastSent.current < 20_000) return;
        lastSent.current = Date.now();
        try {
          await share(position.coords.latitude, position.coords.longitude, position.coords.accuracy);
        } catch (cause) {
          toast.error(cause instanceof Error ? cause.message : "Could not share your location");
          clearWatch();
        }
      },
      (cause) => {
        toast.error(
          cause.code === cause.PERMISSION_DENIED
            ? "Location permission was blocked. Allow it in your browser settings."
            : "Could not read your location. Make sure GPS is on."
        );
        clearWatch();
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 }
    );
  }, [clearWatch, share]);

  const stopSharing = async () => {
    clearWatch();
    setSaving(true);
    try {
      const response = await fetch("/api/orders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: orderId, stopSharingPickupLocation: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not stop sharing your location");
      await onShared?.();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not stop sharing your location");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = useCallback(
    async (next: "en_route" | "arrived") => {
      const response = await fetch("/api/orders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: orderId, status: next }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update this order");
      await onShared?.();
      return data;
    },
    [onShared, orderId]
  );

  // Opening Google Maps is the real "I have started off": it begins sharing and
  // flips the order to en_route so the shop can see the trip has started.
  const startOff = useCallback(() => {
    startSharing();
    if (status === "approved") {
      void setStatus("en_route").catch(() => {
        toast.error("Could not tell the shop you started off. They can still see you arriving.");
      });
    }
  }, [setStatus, startSharing, status]);

  const markArrived = async () => {
    setSaving(true);
    try {
      if (status === "approved") await setStatus("en_route");
      await setStatus("arrived");
      toast.success("The shop has been told you have arrived.", { id: "pickup-arrived" });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not mark you as arrived");
    } finally {
      setSaving(false);
    }
  };

  const locationAgeSeconds = customerLocation?.updatedAt
    ? now
      ? Math.max(0, Math.floor((now - new Date(customerLocation.updatedAt).getTime()) / 1000))
      : 0
    : null;
  const locationIsFresh = locationAgeSeconds !== null && locationAgeSeconds < 60;
  const canShowDistance = Boolean(customerLocation && typeof customerDistanceKm === "number");
  const etaLabel = customerEtaMinutes
    ? `~${customerEtaMinutes} min`
    : customerSpeedKmh === 0
      ? "Stopped"
      : "Calculating";
  const speedLabel = customerSpeedKmh === null || customerSpeedKmh === undefined
    ? "Calculating"
    : customerSpeedKmh < 0.5
      ? "Stopped"
      : `${Math.round(customerSpeedKmh)} km/h`;

  const canShare = ["approved", "en_route", "arrived"].includes(status);
  const customerPin = role === "customer" && customerLocation
    ? { lat: customerLocation.lat, lng: customerLocation.lng }
    : undefined;

  const customerStatus = status === "arrived"
    ? "Customer has arrived at your shop"
    : status === "en_route"
      ? "Customer has started off"
      : "Customer has not started off yet";

  return (
    <section
      aria-label="Pickup proximity"
      className="overflow-hidden rounded-2xl border border-brand/15 bg-gradient-to-br from-brand/[0.04] via-card to-primary/[0.06]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold">
            <Navigation className="h-4 w-4 text-brand" />
            {role === "customer" ? "Pickup trip" : "Customer pickup"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {role === "customer" ? `Your distance to ${shop.name}` : "Distance from your shop to the customer"}
          </p>
        </div>
        {locationIsFresh ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
            <Radio className="h-3 w-3 animate-pulse" /> LIVE
          </span>
        ) : customerLocation ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
            <Clock3 className="h-3 w-3" /> {formatAge(locationAgeSeconds ?? 0)}
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
            Not sharing
          </span>
        )}
      </div>

      <div className="p-4">
        {role === "shop" && (
          <p
            className={`mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${
              status === "arrived"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : status === "en_route"
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                  : "bg-muted text-muted-foreground"
            }`}
          >
            {status === "arrived" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : status === "en_route" ? (
              <Footprints className="h-3.5 w-3.5" />
            ) : (
              <Clock3 className="h-3.5 w-3.5" />
            )}
            {customerStatus}
          </p>
        )}

        {/* The customer gets the snapshot map; the shop follows on Google Maps. */}
        {role === "customer" && point && (
          <PickupMap
            shop={{ ...point, name: shop.name }}
            customer={customerPin}
            className="mb-3"
          />
        )}

        {canShowDistance ? (
          <>
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
              <div className="flex w-16 flex-col items-center gap-1.5 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-brand/20 bg-background text-brand shadow-sm">
                  <Store className="h-5 w-5" />
                </span>
                <span className="line-clamp-1 w-full text-[10px] font-medium text-muted-foreground">
                  {role === "customer" ? shop.name : "Your shop"}
                </span>
              </div>
              <div className="relative flex h-11 items-center justify-center">
                <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-brand/30" />
                <span className="relative rounded-full border border-brand/15 bg-background px-3 py-1 text-lg font-bold tabular-nums text-brand shadow-sm" aria-live="polite">
                  {formatDistance(customerDistanceKm!)}
                </span>
              </div>
              <div className="flex w-16 flex-col items-center gap-1.5 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 shadow-sm dark:text-emerald-400">
                  <MapPin className="h-5 w-5" />
                </span>
                <span className="text-[10px] font-medium text-muted-foreground">
                  {role === "customer" ? "You" : "Customer"}
                </span>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-center">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Estimated arrival</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-foreground" aria-live="polite">{etaLabel}</p>
              </div>
              <div className="rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-center">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Current pace</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-foreground" aria-live="polite">{speedLabel}</p>
              </div>
            </div>
            <p className="mt-3 text-center text-[10px] leading-relaxed text-muted-foreground">
              Distance is straight-line. Pace is calculated from recent GPS updates; arrival time is a rough estimate,
              not road-routing guidance.
            </p>
            <p className="mt-1 text-center text-[10px] text-muted-foreground">
              {locationIsFresh
                ? "Location is updating live while sharing is active."
                : `Last location shared ${formatAge(locationAgeSeconds ?? 0)}.`}
            </p>
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-background/70 px-4 py-5 text-center">
            <MapPin className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-2 text-xs font-semibold">
              {customerLocation ? "Shop location pin unavailable" : "Waiting for customer location"}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
              {customerLocation
                ? "The latest customer location is shared, but this shop has not pinned its exact map location yet."
                : role === "customer"
                  ? "Open the map below and your location starts sharing so the shop knows when you arrive."
                  : "The customer shares their location when they start following your shop on Google Maps."}
            </p>
          </div>
        )}

        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {role === "customer" ? (
            <>
              <a
                href={shopNavigationUrl(shop)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={startOff}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Navigation className="h-3.5 w-3.5" /> Follow shop on Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
              {status !== "arrived" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 rounded-full"
                  onClick={() => void markArrived()}
                  disabled={saving}
                >
                  {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />}
                  I&apos;ve arrived
                </Button>
              )}
              {sharing && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-9 rounded-full text-xs"
                  onClick={() => void stopSharing()}
                  disabled={saving}
                >
                  Stop sharing location
                </Button>
              )}
            </>
          ) : customerLocation ? (
            <a
              href={directionsUrl(shop, customerLocation, role)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold text-brand hover:bg-muted"
            >
              <Navigation className="h-3.5 w-3.5" /> Directions to customer
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>

        {role === "customer" && canShare && (
          <p className="mt-3 text-center text-[10px] leading-relaxed text-muted-foreground">
            Tapping the Google Maps button starts sharing your live location with the shop. Only you and the shop can
            see it, and you can stop at any time.
          </p>
        )}
      </div>
    </section>
  );
}
