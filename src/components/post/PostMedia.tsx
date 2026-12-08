"use client";

import { useState } from "react";
import ImageViewerModal from "@/components/ImageViewerModal";
import MediaCollage from "@/components/MediaCollage";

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
      <MediaCollage
        items={images}
        alt="Post media"
        className="mt-3"
        maxHeightVh={62}
        onSelect={open}
      />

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
