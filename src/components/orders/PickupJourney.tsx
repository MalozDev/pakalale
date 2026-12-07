"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Clock3,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Radio,
} from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";

const PickupMap = dynamic(() => import("./PickupMap"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse bg-muted" aria-label="Loading pickup map" />,
});

interface PickupJourneyProps {
  orderId: string;
  role: "customer" | "shop";
  status: string;
  shop: { name: string; locationId?: string; coordinates?: { lat?: number; lng?: number } };
  customerLocation?: { lat: number; lng: number; updatedAt?: string };
  customerDistanceKm?: number;
  customerSpeedKmh?: number | null;
  customerEtaMinutes?: number | null;
  onShared?: () => void | Promise<void>;
}

function hasShopCoordinates(shop: PickupJourneyProps["shop"]) {
  return typeof shop.coordinates?.lat === "number" && typeof shop.coordinates?.lng === "number";
}

function shopMapsUrl(shop: PickupJourneyProps["shop"]) {
  const query = hasShopCoordinates(shop)
    ? `${shop.coordinates!.lat},${shop.coordinates!.lng}`
    : [shop.name, shop.locationId].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query || "shop")}`;
}

function directionsUrl(
  shop: PickupJourneyProps["shop"],
  customer: { lat: number; lng: number },
  role: PickupJourneyProps["role"]
) {
  const params = new URLSearchParams({ api: "1" });
  if (role === "shop") {
    params.set("destination", `${customer.lat},${customer.lng}`);
    if (hasShopCoordinates(shop)) {
      params.set("origin", `${shop.coordinates!.lat},${shop.coordinates!.lng}`);
    }
  } else {
    params.set("origin", `${customer.lat},${customer.lng}`);
    params.set(
      "destination",
      hasShopCoordinates(shop)
        ? `${shop.coordinates!.lat},${shop.coordinates!.lng}`
        : [shop.name, shop.locationId].filter(Boolean).join(" ")
    );
  }
  params.set("travelmode", "driving");
  return `https://www.google.com/maps/dir/?${params.toString()}`;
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

  const startSharing = () => {
    if (!("geolocation" in navigator)) {
      toast.error("This device cannot share its location");
      return;
    }
    setSharing(true);
    watchId.current = navigator.geolocation.watchPosition(
      async (position) => {
        if (Date.now() - lastSent.current < 20_000) return;
        lastSent.current = Date.now();
        setSaving(true);
        try {
          await share(position.coords.latitude, position.coords.longitude, position.coords.accuracy);
        } catch (cause) {
          toast.error(cause instanceof Error ? cause.message : "Could not share your location");
          clearWatch();
        } finally {
          setSaving(false);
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
  };

  const locationAgeSeconds = customerLocation?.updatedAt
    ? now
      ? Math.max(0, Math.floor((now - new Date(customerLocation.updatedAt).getTime()) / 1000))
      : 0
    : null;
  const locationIsFresh = locationAgeSeconds !== null && locationAgeSeconds < 60;
  const canShowDistance = Boolean(customerLocation && typeof customerDistanceKm === "number");
  const shopPoint = hasShopCoordinates(shop)
    ? { lat: shop.coordinates!.lat!, lng: shop.coordinates!.lng! }
    : undefined;
  const canShowMap = Boolean(shopPoint || customerLocation);
  const etaLabel = customerEtaMinutes === 0
    ? "Arrived"
    : customerEtaMinutes
      ? `~${customerEtaMinutes} min`
      : customerSpeedKmh === null || customerSpeedKmh === undefined
        ? "Calculating"
        : customerSpeedKmh < 0.5
          ? "Stopped"
          : "Not moving toward shop";
  const speedLabel = customerSpeedKmh === null || customerSpeedKmh === undefined
    ? "Calculating"
    : customerSpeedKmh < 0.5
      ? "Stopped"
      : `${Math.round(customerSpeedKmh)} km/h`;

  return (
    <section
      aria-label="Live pickup proximity"
      className="overflow-hidden rounded-2xl border border-brand/15 bg-gradient-to-br from-brand/[0.04] via-card to-primary/[0.06]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-bold">
            <Navigation className="h-4 w-4 text-brand" />
            Pickup proximity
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

      <div className="p-0">
        {canShowMap ? (
          <div className="relative">
            <PickupMap
              shopName={shop.name}
              customerLabel={role === "customer" ? "You" : "Customer"}
              shop={shopPoint}
              customer={customerLocation}
            />
            <div className="absolute bottom-3 left-3 z-[1000] flex flex-wrap gap-1.5">
              {shopPoint && <span className="rounded-full border border-white/80 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-[#002583] shadow">Shop · fixed pin</span>}
              {customerLocation && <span className="rounded-full border border-white/80 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 shadow">Customer · live</span>}
            </div>
          </div>
        ) : (
          <div className="flex h-48 items-center justify-center bg-muted/30 px-6 text-center">
            <div>
              <MapPin className="mx-auto h-6 w-6 text-muted-foreground" />
              <p className="mt-2 text-xs font-semibold">Map appears when the customer shares location</p>
              <p className="mt-1 text-[11px] text-muted-foreground">The shop marker uses its saved, fixed address.</p>
            </div>
          </div>
        )}

        {canShowDistance && (
          <div className="grid grid-cols-2 divide-x divide-y divide-border border-y border-border sm:grid-cols-4 sm:divide-y-0">
            <div className="p-3 text-center">
              <p className="text-[10px] font-medium uppercase text-muted-foreground">Distance apart</p>
              <p className="mt-1 text-sm font-bold tabular-nums" aria-live="polite">{formatDistance(customerDistanceKm!)}</p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[10px] font-medium uppercase text-muted-foreground">Customer pace</p>
              <p className="mt-1 text-sm font-bold tabular-nums" aria-live="polite">{speedLabel}</p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[10px] font-medium uppercase text-muted-foreground">Shop location</p>
              <p className="mt-1 text-sm font-bold">Fixed pin</p>
            </div>
            <div className="p-3 text-center">
              <p className="text-[10px] font-medium uppercase text-muted-foreground">Arrival estimate</p>
              <p className="mt-1 text-sm font-bold tabular-nums" aria-live="polite">{etaLabel}</p>
            </div>
          </div>
        )}
        <p className="px-4 pt-3 text-center text-[10px] leading-relaxed text-muted-foreground">
          {locationIsFresh
            ? "Customer location is updating live. Distance is straight-line; arrival is a rough estimate from recent movement, not road directions."
            : customerLocation
              ? `Customer location last shared ${formatAge(locationAgeSeconds ?? 0)}. The shop pin stays fixed at its saved address.`
              : "The customer can optionally share their live location with this shop. The shop pin stays fixed at its saved address."}
        </p>

        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {role === "customer" ? (
            <>
              {status === "approved" && (
                <Button
                  type="button"
                  size="sm"
                  variant={sharing ? "default" : "outline"}
                  className="h-9 rounded-full"
                  onClick={() => void (sharing ? stopSharing() : startSharing())}
                  disabled={saving}
                >
                  {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Navigation className="mr-1.5 h-3.5 w-3.5" />}
                  {sharing ? "Stop sharing" : "Share live location"}
                </Button>
              )}
              {customerLocation && (
                <a
                  href={directionsUrl(shop, customerLocation, role)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold text-brand hover:bg-muted"
                >
                  <Navigation className="h-3.5 w-3.5" /> Directions to shop
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <a
                href={shopMapsUrl(shop)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold text-brand hover:bg-muted"
              >
                <MapPin className="h-3.5 w-3.5" /> Shop pin
                <ExternalLink className="h-3 w-3" />
              </a>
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

        {role === "customer" && status === "approved" && (
          <p className="mt-3 text-center text-[10px] leading-relaxed text-muted-foreground">
            Sharing is optional. Only you and the shop can see this order&apos;s location, and you can stop at any time.
          </p>
        )}
      </div>
    </section>
  );
}
