"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import { cn } from "@/lib/utils";

interface MapPoint {
  lat: number;
  lng: number;
}

interface PickupMapProps {
  shop: MapPoint & { name: string };
  customer?: MapPoint;
  /** Where the two pins sit, e.g. customer sharing their live position. */
  showDistance?: boolean;
  height?: number;
  className?: string;
}

/** Straight-line distance in km — good enough for a pickup snapshot. */
function distanceKm(a: MapPoint, b: MapPoint) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistance(km: number) {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  return `${km.toFixed(1)} km`;
}

/**
 * A small, dependency-light map of the pickup trip.
 *
 * Tiles come from OpenStreetMap and markers are plain HTML, so nothing here
 * needs a Google Maps API key. Leaflet is imported inside the effect because it
 * touches `window` on load, which would break server rendering.
 */
export default function PickupMap({
  shop,
  customer,
  showDistance = true,
  height = 180,
  className,
}: PickupMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const customerLat = customer?.lat;
  const customerLng = customer?.lng;
  const km =
    customer && showDistance ? distanceKm(shop, customer) : null;

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    void (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (cancelled || !node) return;

        const map = L.map(node, {
          zoomControl: true,
          scrollWheelZoom: false,
          attributionControl: true,
        });

        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);

        const marker = (color: string) =>
          L.divIcon({
            className: "",
            iconSize: [22, 22],
            iconAnchor: [11, 11],
            html: `<span style="display:block;width:22px;height:22px;border-radius:9999px;background:${color};border:3px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
          });

        const shopMarker = L.marker([shop.lat, shop.lng], {
          icon: marker("#0f766e"),
          title: shop.name,
        }).addTo(map);
        shopMarker.bindTooltip(shop.name, { direction: "top", offset: [0, -12] });

        if (typeof customerLat === "number" && typeof customerLng === "number") {
          const customerMarker = L.marker([customerLat, customerLng], {
            icon: marker("#e11d48"),
            title: "Customer",
          }).addTo(map);
          customerMarker.bindTooltip("Customer", { direction: "top", offset: [0, -12] });
          L.polyline(
            [
              [shop.lat, shop.lng],
              [customerLat, customerLng],
            ],
            { color: "#0f766e", weight: 3, dashArray: "6 6", opacity: 0.8 }
          ).addTo(map);
          map.fitBounds(
            L.latLngBounds([
              [shop.lat, shop.lng],
              [customerLat, customerLng],
            ]),
            { padding: [26, 26] }
          );
        } else {
          map.setView([shop.lat, shop.lng], 15);
        }

        cleanup = () => map.remove();
      } catch (error) {
        console.error("Pickup map failed to load:", error);
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [shop.lat, shop.lng, shop.name, customerLat, customerLng]);

  return (
    <div className={cn("relative overflow-hidden rounded-lg border border-border", className)}>
      <div ref={containerRef} style={{ height }} className="w-full bg-muted" aria-label="Pickup map" />
      {failed ? (
        <p className="absolute inset-x-0 bottom-0 bg-background/90 px-2 py-1 text-[10px] text-muted-foreground">
          The map could not load. Open the pin in Google Maps instead.
        </p>
      ) : km !== null ? (
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-background/95 px-2 py-1 text-[10px] font-semibold text-brand shadow-sm">
          {formatDistance(km)} apart
        </span>
      ) : null}
    </div>
  );
}
