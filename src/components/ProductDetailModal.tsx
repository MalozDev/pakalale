"use client";

import { useState, useEffect, useRef } from "react";
import { useModalBack } from "@/hooks/useModalBack";
import { ShoppingBag, Star, Package, Store, Maximize2, X } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAuthStore } from "@/store/authStore";
import ProductReviewsDialog from "@/components/ProductReviewsDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { cloudflareStreamPlayerUrl, isProductVideo } from "@/lib/product";
import MarketplaceImage from "@/components/MarketplaceImage";
import ImageViewerModal from "@/components/ImageViewerModal";
import { productPlaceholder } from "@/lib/placeholders";
import type { ProductData } from "@/hooks/useApi";

interface ProductDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductData;
  shopName?: string;
  /** Public storefront action, e.g. Add to Cart. */
  primaryActionLabel?: string;
  onPrimaryAction?: (product: ProductData) => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: (product: ProductData) => void;
  secondaryActionDisabled?: boolean;
}

export default function ProductDetailModal({
  isOpen,
  onClose,
  product,
  shopName,
  primaryActionLabel,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
  secondaryActionDisabled,
}: ProductDetailModalProps) {
  useModalBack(isOpen, onClose);

  const [imageIndex, setImageIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const role = useAuthStore((state) => state.user?.role);
  const profileBase = role === "shop_owner" ? "/shop/profile" : "/customer/profile";
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  // Track product view when modal opens
  useEffect(() => {
    if (isOpen && product?.id) {
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "product_view", targetId: product.id, source: "feed" }),
      }).catch(() => {});
    }
  }, [isOpen, product?.id]);

  const productMedia = product.images?.map((url) => url.trim()).filter(Boolean) || [];
  const fallbackImage = productPlaceholder(product.category, product.id);
  const images = productMedia.length > 0 ? productMedia : [fallbackImage];
  const imageIndexInRange = Math.min(imageIndex, images.length - 1);

  const nextImage = () => {
    setImageIndex((prev) => (prev + 1) % images.length);
  };

  const prevImage = () => {
    setImageIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
    swipedRef.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || images.length < 2) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    // Only treat clearly horizontal drags as swipes, so vertical scrolling still works.
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swipedRef.current = true;
    if (dx < 0) nextImage();
    else prevImage();
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent overlayClassName="z-[70]" className="z-[70] w-[calc(100vw-1rem)] max-w-md p-0 gap-0 max-h-[90vh] overflow-hidden flex flex-col sm:w-full rounded-2xl">
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-10 p-1.5 bg-background/80 backdrop-blur rounded-full text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Image Slider */}
        <div
          className="relative flex shrink-0 justify-center overflow-hidden touch-pan-y"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {isProductVideo(images[imageIndexInRange]) ? (
            cloudflareStreamPlayerUrl(images[imageIndexInRange]) ? (
              <iframe
                src={cloudflareStreamPlayerUrl(images[imageIndexInRange])!}
                title={`${product.name} video`}
                allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
                allowFullScreen
                className="aspect-video w-full"
              />
            ) : (
              <video src={images[imageIndexInRange]} className="w-full max-h-[55vh] object-contain" controls playsInline preload="metadata" />
            )
          ) : (
                <button
                  type="button"
                  onClick={() => {
                    // A swipe must not also count as a tap that opens the viewer.
                    if (swipedRef.current) {
                      swipedRef.current = false;
                      return;
                    }
                    setViewerOpen(true);
                  }}
                  aria-label={`View ${product.name} image ${imageIndexInRange + 1} full screen`}
                  className="relative z-0 flex w-full cursor-zoom-in justify-center p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                >
                  <MarketplaceImage
                    src={images[imageIndexInRange]}
                    fallbackSrc={fallbackImage}
                    alt=""
                    maxHeightVh={55}
                    loading="eager"
                  />
                </button>
          )}
          {images.length > 1 && (
            <>
                  {/* Dots */}
                  <div className="absolute bottom-2 inset-x-0 z-10 flex justify-center gap-1">
                    {images.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setImageIndex(i)}
                        aria-label={`View product media ${i + 1}`}
                          aria-current={i === imageIndexInRange ? "true" : undefined}
                        className={cn(
                          "w-1.5 h-1.5 rounded-full transition-colors",
                          i === imageIndex ? "bg-white" : "bg-white/40"
                        )}
                      />
                    ))}
                  </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            aria-label="View product media full screen"
            title="View full media"
            className="absolute bottom-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm backdrop-blur transition-colors hover:bg-background"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="overflow-y-auto flex-1 min-h-0 p-4 space-y-4">
          {/* Product name + shop */}
          <div>
            <h2 className="text-lg font-bold leading-tight">{product.name}</h2>
            {shopName && (
              <p className="text-xs text-muted-foreground mt-0.5">by {shopName}</p>
            )}
          </div>

          {/* Price */}
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-brand">K{product.price.toLocaleString()}</span>
          </div>

          {/* Rating + reviews + stock */}
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => setReviewsOpen(true)}
              className="flex items-center gap-1 hover:text-brand"
              aria-label={`See the ${product.reviews} reviews for ${product.name}`}
            >
              <Star className="h-3.5 w-3.5 text-yellow-400 fill-yellow-400" />
              <span className="font-medium">{product.reviews > 0 ? product.rating : "New"}</span>
              <span>({product.reviews} {product.reviews === 1 ? "review" : "reviews"})</span>
            </button>
            <div className="flex items-center gap-1">
              <Package className="h-3.5 w-3.5" />
              <span>{product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}</span>
            </div>
            <div className="flex items-center gap-1">
              <span>{product.views} views</span>
            </div>
          </div>

          {/* Category + tags */}
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary" className="text-[10px]">{product.category}</Badge>
            {(product.tags || []).map((tag) => (
              <Badge key={tag} variant="outline" className="text-[10px]">{tag}</Badge>
            ))}
          </div>

          {/* Description */}
          {product.description && (
            <div>
              <h4 className="text-xs font-semibold mb-1">Description</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">{product.description}</p>
            </div>
          )}
        </div>

        {/* Primary action — fixed at bottom */}
        {(onPrimaryAction || secondaryActionLabel) && (
        <div className="p-4 border-t border-border shrink-0 space-y-2">
          {onPrimaryAction && (
            <Button
              className="w-full h-11 bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
              onClick={() => onPrimaryAction(product)}
              disabled={product.stock <= 0}
            >
              <ShoppingBag className="h-4 w-4 mr-2" />
              {product.stock > 0 ? primaryActionLabel || "View" : "Out of Stock"}
            </Button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <Button
              variant="outline"
              className="w-full h-10 text-sm"
              onClick={() => onSecondaryAction(product)}
              disabled={secondaryActionDisabled ?? product.stock <= 0}
            >
              <Store className="mr-2 h-4 w-4" />
              {secondaryActionLabel}
            </Button>
          )}
        </div>
        )}
      </DialogContent>
    </Dialog>
    <ImageViewerModal
      isOpen={viewerOpen}
      onClose={() => setViewerOpen(false)}
      images={images}
      initialIndex={imageIndexInRange}
      alt={product.name}
    />
    <ProductReviewsDialog
      productId={product.id}
      productName={product.name}
      open={reviewsOpen}
      onOpenChange={setReviewsOpen}
      profileBase={profileBase}
    />
    </>
  );
}
