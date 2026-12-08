"use client";

import { useState, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUpload } from "@/hooks/useUpload";
import UploadProgressBar from "@/components/UploadProgressBar";
import { Plus, Upload, Loader2, ImageIcon } from "lucide-react";
import toast from "react-hot-toast";
import { createProduct, type ProductData } from "@/hooks/useApi";
import ImageViewerModal from "@/components/ImageViewerModal";
import MediaCollage from "@/components/MediaCollage";

interface AddProductModalProps {
  shopId: string;
  onProductAdded?: (product: ProductData) => void;
}

const CATEGORIES = [
  "Electronics",
  "Fashion",
  "Food & Groceries",
  "Home & Garden",
  "Health & Beauty",
  "Sports",
  "Automotive",
  "Books",
  "Toys",
  "Services",
  "Other",
];

export default function AddProductModal({
  shopId,
  onProductAdded,
}: AddProductModalProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addingFiles, setAddingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);

  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    costPrice: "",
    category: "Other",
    stock: "1",
    tags: "",
  });

  const [images, setImages] = useState<string[]>([]);
  const { upload: uploadFile, uploading, progress: uploadProgress, error: uploadError } = useUpload({ folder: "pakalale/products" });
  const hasProductMedia = images.length > 0;
  const busyUploading = uploading || addingFiles;
  const unitProfit =
    form.price && form.costPrice && parseFloat(form.price) > 0
      ? Math.round((parseFloat(form.price) - parseFloat(form.costPrice)) * 100) / 100
      : null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setAddingFiles(true);
    try {
      for (const file of Array.from(files)) {
        const result = await uploadFile(file);
        if (result?.url) {
          setImages((prev) => [...prev, result.url]);
        }
      }
    } finally {
      setAddingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.description.trim() || !form.price) return;
    if (!hasProductMedia || busyUploading) return;

    setSaving(true);
    try {
      const productData = {
        name: form.name.trim(),
        description: form.description.trim(),
        price: parseFloat(form.price),
        // What the shop paid for the item. It feeds the account book's profit
        // figure; discounts come from promotion posts, never from this field.
        costPrice: form.costPrice ? parseFloat(form.costPrice) : undefined,
        category: form.category,
        stock: parseInt(form.stock) || 0,
        isAvailable: parseInt(form.stock) > 0,
        shopId,
        images,
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        views: 0,
        rating: 5,
        reviews: 0,
      };

      const result = await createProduct(productData);
      if (!result?.product) throw new Error(result?.error || "Failed to create product");
      const savedProduct = result.product as ProductData;

      // Reset form
      setForm({
        name: "",
        description: "",
        price: "",
        costPrice: "",
        category: "Other",
        stock: "1",
        tags: "",
      });
      setImages([]);
      setOpen(false);
      onProductAdded?.({ ...productData, ...savedProduct, id: savedProduct.id } as ProductData);
    } catch (err) {
      console.error("Failed to create product:", err);
      toast.error(err instanceof Error ? err.message : "Couldn't add the product. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            size="sm"
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          />
        }
      >
        <Plus className="h-4 w-4 mr-1" />
        Add Product
      </DialogTrigger>

      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Product</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Image Upload */}
          <div className="space-y-2">
            <Label className="text-xs">Product Images</Label>
            <div className="flex flex-col gap-2">
              <MediaCollage
                items={images}
                alt="Product image"
                maxHeightVh={35}
                onSelect={(index) => { setViewerIndex(index); setViewerOpen(true); }}
                onRemove={removeImage}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busyUploading}
                className="w-full h-12 rounded-lg border-2 border-dashed border-border hover:border-primary/50 flex items-center justify-center gap-2 transition-colors text-muted-foreground hover:text-brand"
              >
                {busyUploading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <ImageIcon className="h-5 w-5" />
                    <span className="text-sm font-medium">Add Photo/Video</span>
                  </>
                )}
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleImageUpload}
              className="hidden"
            />
            <p className="text-[10px] text-muted-foreground">
              Add at least one photo or video. Photos should be JPEG, PNG, or WebP (max 10MB each); videos up to 50MB.
            </p>
            <UploadProgressBar uploading={busyUploading} progress={uploadProgress} error={uploadError} />
          </div>

          {/* Product Name */}
          <div className="space-y-1.5">
            <Label className="text-xs">Product Name *</Label>
            <Input
              placeholder="e.g. iPhone 15 Pro"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label className="text-xs">Description *</Label>
            <Textarea
              placeholder="Describe your product..."
              required
              value={form.description}
              onChange={(e) =>
                setForm((p) => ({ ...p, description: e.target.value }))
              }
              rows={2}
              className="resize-none"
            />
          </div>

          {/* Selling price & what the shop paid for the stock */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Selling price (K) *</Label>
              <Input
                type="number"
                placeholder="0"
                value={form.price}
                onChange={(e) =>
                  setForm((p) => ({ ...p, price: e.target.value }))
                }
                min="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Cost price (K)</Label>
              <Input
                type="number"
                placeholder="What you paid"
                value={form.costPrice}
                onChange={(e) =>
                  setForm((p) => ({ ...p, costPrice: e.target.value }))
                }
                min="0"
              />
            </div>
          </div>
          <p className="-mt-2 text-[10px] text-muted-foreground">
            The cost price is what you paid for the item. It is private and only used to work out
            your profit and capital. Discounts come from promotion posts.
          </p>
          {unitProfit !== null && (
            <p className="text-[11px] font-medium text-emerald-600">
              Profit on each sale: K{unitProfit.toLocaleString()}
            </p>
          )}

          {/* Category & Stock */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Category</Label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((p) => ({ ...p, category: e.target.value }))
                }
                className="w-full px-3 py-2 bg-muted border border-border rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Stock Quantity</Label>
              <Input
                type="number"
                placeholder="0"
                value={form.stock}
                onChange={(e) =>
                  setForm((p) => ({ ...p, stock: e.target.value }))
                }
                min="0"
              />
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-1.5">
            <Label className="text-xs">Tags (comma separated)</Label>
            <Input
              placeholder="e.g. phone, apple, flagship"
              value={form.tags}
              onChange={(e) => setForm((p) => ({ ...p, tags: e.target.value }))}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={handleSubmit}
            disabled={saving || busyUploading || !form.name.trim() || !form.description.trim() || !form.price || !hasProductMedia}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin mr-1" />
            ) : (
              <Upload className="h-4 w-4 mr-1" />
            )}
            {saving ? "Adding..." : busyUploading ? "Uploading..." : "Add Product"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <ImageViewerModal
        isOpen={viewerOpen}
        onClose={() => setViewerOpen(false)}
        images={images}
        initialIndex={viewerIndex}
        onDeleteImage={removeImage}
        alt="Product image"
      />
    </Dialog>
  );
}
