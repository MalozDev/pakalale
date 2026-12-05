"use client";

import { useState } from "react";
import MarketplaceImage from "@/components/MarketplaceImage";
import ImageViewerModal from "@/components/ImageViewerModal";
import MediaCollage from "@/components/MediaCollage";
import { isProductVideo } from "@/lib/product";

interface PostMediaProps {
  images: string[];
}

export default function PostMedia({ images }: PostMediaProps) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);

  if (images.length === 0) return null;

  const open = (index: number) => {
    setViewerIndex(index);
    setViewerOpen(true);
  };

  return (
    <>
      {images.length === 1 ? (
        <button
          type="button"
          onClick={() => open(0)}
          aria-label="Open media"
          className="relative mt-3 block w-full overflow-hidden rounded-lg bg-muted"
        >
          {isProductVideo(images[0]) ? (
            <video src={images[0]} className="w-full max-h-[60vh] object-contain" controls playsInline preload="metadata" />
          ) : (
            <MarketplaceImage src={images[0]} alt="Post media" className="w-full" />
          )}
        </button>
      ) : (
        <MediaCollage
          items={images}
          alt="Post media"
          className="mt-3"
          onSelect={open}
        />
      )}

      <ImageViewerModal
        isOpen={viewerOpen}
        onClose={() => setViewerOpen(false)}
        images={images}
        initialIndex={viewerIndex}
        alt="Post media"
      />
    </>
  );
}
