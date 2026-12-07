"use client";

import { useEffect } from "react";
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from "react-leaflet";

interface Point {
  lat: number;
  lng: number;
}

interface DeliveryMapProps {
  shopLabel: string;
  courierLabel: string;
  customerLabel: string;
  pickup?: Point;
  courier: Point;
  dropoff?: Point;
}

function FitTrip({ pickup, dropoff }: Pick<DeliveryMapProps, "pickup" | "dropoff">) {
  const map = useMap();

  useEffect(() => {
    if (pickup && dropoff) {
      map.fitBounds(
        [[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]],
        { padding: [36, 36], maxZoom: 14 }
      );
      return;
    }

    const point = pickup || dropoff;
    if (point) map.setView([point.lat, point.lng], 14);
  }, [dropoff?.lat, dropoff?.lng, map, pickup?.lat, pickup?.lng]);

  return null;
}

export default function DeliveryMap({
  shopLabel,
  courierLabel,
  customerLabel,
  pickup,
  courier,
  dropoff,
}: DeliveryMapProps) {
  return (
    <div className="h-56 w-full">
      <MapContainer
        center={[courier.lat, courier.lng]}
        zoom={13}
        scrollWheelZoom={false}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitTrip pickup={pickup} dropoff={dropoff} />
        {pickup && (
          <CircleMarker
            center={[pickup.lat, pickup.lng]}
            radius={9}
            pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#002583", fillOpacity: 1 }}
          >
            <Tooltip permanent direction="top" offset={[0, -8]} className="live-tracking-tooltip">
              {shopLabel}
            </Tooltip>
          </CircleMarker>
        )}
        <CircleMarker
          center={[courier.lat, courier.lng]}
          radius={10}
          pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#f59e0b", fillOpacity: 1 }}
        >
          <Tooltip permanent direction="top" offset={[0, -8]} className="live-tracking-tooltip">
            {courierLabel}
          </Tooltip>
        </CircleMarker>
        {dropoff && (
          <CircleMarker
            center={[dropoff.lat, dropoff.lng]}
            radius={9}
            pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#059669", fillOpacity: 1 }}
          >
            <Tooltip permanent direction="top" offset={[0, -8]} className="live-tracking-tooltip">
              {customerLabel}
            </Tooltip>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}