"use client";

import { Play, X } from "lucide-react";
import ImageWithFallback from "@/components/ImageWithFallback";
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

/**
 * Renders 1..5+ photos/videos in Facebook-style responsive collage layouts
 * without stretching, overflowing, or leaving awkward gray letterboxing bars
 * inside multi-image grids.
 */
export default function MediaCollage({
  items,
  alt,
  onSelect,
  onRemove,
  fallbackSrc,
  maxHeightVh = 62,
  className,
}: MediaCollageProps) {
  if (items.length === 0) return null;

  if (items.length === 1) {
    const item = items[0];
    const isVideo = isProductVideo(item);
    return (
      <div className={cn("w-full", className)}>
        <div className="group relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-border/50 bg-muted/40">
          {isVideo ? (
            <video
              src={item}
              className="block w-full bg-black object-contain"
              style={{ maxHeight: `${maxHeightVh}vh` }}
              controls
              playsInline
              preload="metadata"
            />
          ) : (
            <>
              <ImageWithFallback
                src={item}
                fallbackSrc={fallbackSrc}
                alt={`${alt} 1`}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full object-contain"
                style={{ maxHeight: `${maxHeightVh}vh` }}
              />
              <button
                type="button"
                aria-label={`View ${alt} 1`}
                onClick={() => onSelect(0)}
                className="absolute inset-0 z-10 cursor-pointer"
              />
            </>
          )}
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove ${alt} 1`}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(0);
              }}
              className="absolute right-2 top-2 z-30 rounded-full bg-black/65 p-1.5 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const visibleCount = Math.min(items.length, 5);
  const visibleItems = items.slice(0, visibleCount);
  const extraCount = items.length - 5;

  const gridClass =
    visibleCount === 2
      ? "grid-cols-2 aspect-[16/10]"
      : visibleCount === 3
      ? "grid-cols-[1.4fr_1fr] grid-rows-2 aspect-[4/3]"
      : visibleCount === 4
      ? "grid-cols-2 grid-rows-2 aspect-[5/4]"
      : "grid-cols-6 grid-rows-[1.15fr_1fr] aspect-[5/4]";

  const tileSpanClass = (index: number) => {
    if (visibleCount === 3 && index === 0) return "row-span-2";
    if (visibleCount === 5) {
      return index < 2 ? "col-span-3" : "col-span-2";
    }
    return "";
  };

  return (
    <div className={cn("w-full", className)}>
      <div
        className={cn(
          "grid w-full gap-1 overflow-hidden rounded-xl border border-border/40 bg-border/30",
          gridClass
        )}
      >
        {visibleItems.map((item, index) => {
          const isVideo = isProductVideo(item);
          const showMoreOverlay = visibleCount === 5 && index === 4 && extraCount > 0;

          return (
            <div
              key={`${item}-${index}`}
              className={cn(
                "group relative min-h-0 min-w-0 overflow-hidden bg-muted",
                tileSpanClass(index)
              )}
            >
              {isVideo ? (
                <>
                  <video
                    src={item}
                    className="h-full w-full object-cover"
                    muted
                    playsInline
                    preload="metadata"
                  />
                  <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white shadow">
                      <Play className="h-5 w-5 fill-current pl-0.5" />
                    </span>
                  </span>
                </>
              ) : (
                <ImageWithFallback
                  src={item}
                  fallbackSrc={fallbackSrc}
                  alt={`${alt} ${index + 1}`}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                />
              )}

              <button
                type="button"
                aria-label={`View ${alt} ${index + 1}`}
                onClick={() => onSelect(index)}
                className="absolute inset-0 z-10 cursor-pointer"
              />

              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove ${alt} ${index + 1}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(index);
                  }}
                  className="absolute right-2 top-2 z-30 rounded-full bg-black/65 p-1.5 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {showMoreOverlay && (
                <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/55 text-xl font-bold text-white">
                  +{extraCount}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
