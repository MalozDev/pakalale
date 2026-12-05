"use client";

import { useState } from "react";
import ImageWithFallback from "@/components/ImageWithFallback";
import { cn } from "@/lib/utils";
import type { ImgHTMLAttributes } from "react";

interface MarketplaceImageProps {
  src?: string | null;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
  fit?: "contain" | "cover";
  naturalAspectRatio?: boolean;
  maxHeightVh?: number;
  onError?: ImgHTMLAttributes<HTMLImageElement>["onError"];
  onLoad?: ImgHTMLAttributes<HTMLImageElement>["onLoad"];
}

export default function MarketplaceImage({
  src,
  fallbackSrc,
  alt,
  className,
  loading = "lazy",
  fit = "contain",
  naturalAspectRatio = true,
  maxHeightVh,
  onError,
  onLoad,
}: MarketplaceImageProps) {
  const imageKey = src?.trim() || fallbackSrc || "";
  const [loadedImage, setLoadedImage] = useState<{ key: string; ratio: number } | null>(null);
  const aspectRatio = loadedImage?.key === imageKey ? loadedImage.ratio : 1;

  const handleLoad: ImgHTMLAttributes<HTMLImageElement>["onLoad"] = (event) => {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    if (fit === "contain" && naturalWidth > 0 && naturalHeight > 0) {
      setLoadedImage({ key: imageKey, ratio: naturalWidth / naturalHeight });
    }
    onLoad?.(event);
  };

  return (
    <span
      className={cn(
        "relative block",
        fit === "cover" ? "overflow-hidden" : "w-full",
        className,
      )}
      style={fit === "contain" && naturalAspectRatio
        ? {
            aspectRatio,
            ...(maxHeightVh
              ? {
                  width: `min(100%, ${maxHeightVh * aspectRatio}vh)`,
                  maxHeight: `${maxHeightVh}vh`,
                }
              : {}),
          }
        : undefined}
    >
      <ImageWithFallback
        src={src}
        fallbackSrc={fallbackSrc}
        alt={alt}
        loading={loading}
        decoding="async"
        onError={onError}
        onLoad={handleLoad}
        fetchPriority={loading === "eager" ? "high" : "auto"}
        className={cn(
          "absolute inset-0 h-full w-full",
          fit === "cover" ? "object-cover" : "object-contain",
        )}
      />
    </span>
  );
}
