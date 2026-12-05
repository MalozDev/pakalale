"use client";

import { X } from "lucide-react";
import MarketplaceImage from "@/components/MarketplaceImage";
import { isProductVideo } from "@/lib/product";
import { cn } from "@/lib/utils";

interface MediaCollageProps {
  items: string[];
  alt: string;
  onSelect: (index: number) => void;
  onRemove?: (index: number) => void;
  fallbackSrc?: string;
  maxHeightVh?: number;
  className?: string;
}

export default function MediaCollage({
  items,
  alt,
  onSelect,
  onRemove,
  fallbackSrc,
  maxHeightVh = 36,
  className,
}: MediaCollageProps) {
  if (items.length === 0) return null;

  const visibleItems = items.slice(0, 4);
  const gridLayout = items.length === 2
    ? "aspect-[2/1] grid-cols-2"
    : items.length === 3
      ? "aspect-[3/2] grid-cols-[1.2fr_1fr] grid-rows-2"
      : "aspect-square grid-cols-2 grid-rows-2";

  const renderItem = (item: string, index: number, collage = false) => (
    <div
      key={`${item}-${index}`}
      className={cn(
        "group relative overflow-hidden bg-muted",
        collage ? "min-h-0 min-w-0" : "w-full rounded-lg",
        collage && items.length === 3 && index === 0 && "row-span-2",
      )}
    >
      {isProductVideo(item) ? (
        <video
          src={item}
          className={cn(
            collage ? "absolute inset-0 h-full w-full" : "w-full",
            "object-contain",
          )}
          style={!collage && maxHeightVh ? { maxHeight: `${maxHeightVh}vh` } : undefined}
          muted
          autoPlay
          loop
          playsInline
          preload="metadata"
        />
      ) : (
        <MarketplaceImage
          src={item}
          fallbackSrc={fallbackSrc}
          alt={`${alt} ${index + 1}`}
          className={collage ? "absolute inset-0 h-full w-full" : "w-full"}
          fit="contain"
          loading="lazy"
          naturalAspectRatio={!collage}
          maxHeightVh={!collage ? maxHeightVh : undefined}
        />
      )}
      <button
        type="button"
        aria-label={`View ${alt} ${index + 1}`}
        onClick={() => onSelect(index)}
        className="absolute inset-0 z-10"
      />
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${alt} ${index + 1}`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove(index);
          }}
          className="absolute right-2 top-2 z-30 rounded-full bg-black/60 p-1.5 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      {collage && index === 3 && items.length > 4 && (
        <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/50 text-lg font-bold text-white">
          +{items.length - 4}
        </span>
      )}
    </div>
  );

  return (
    <div className={cn("w-full", className)}>
      {items.length === 1
        ? renderItem(items[0], 0)
        : (
          <div className={cn("grid w-full gap-1 overflow-hidden rounded-lg", gridLayout)}>
            {visibleItems.map((item, index) => renderItem(item, index, true))}
          </div>
        )}
    </div>
  );
}
