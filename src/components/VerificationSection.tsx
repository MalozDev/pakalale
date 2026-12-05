"use client";

import { useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  FileText,
  Upload,
  CheckCircle,
  Clock,
  XCircle,
  X,
  Loader2,
  ExternalLink,
  Eye,
  Download,
  Shield,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useUpload } from "@/hooks/useUpload";
import { useAuthStore } from "@/store/authStore";
import { updateShop } from "@/hooks/useApi";

interface VerificationDocs {
  businessLicense?: string;
  taxCertificate?: string;
  nationalId?: string;
  other?: string[];
}

interface ShopData {
  shop?: {
    id: string;
    status: string;
    verificationDocuments?: VerificationDocs;
    verificationNotes?: string;
    infoRequestMessage?: string;
    infoRequestedAt?: string;
    rejectedReason?: string;
    verifiedAt?: string;
  };
}

interface Props {
  shopData: ShopData | null;
  refetch: () => Promise<void>;
}

const DOC_TYPES = [
  { key: "businessLicense", label: "Business License", description: "Official business registration document" },
  { key: "taxCertificate", label: "Tax Certificate", description: "Tax compliance certificate" },
  { key: "nationalId", label: "National ID / Passport", description: "Owner's identification document" },
] as const;

function hasVerificationDocuments(docs?: VerificationDocs) {
  return Boolean(
    docs?.businessLicense ||
      docs?.taxCertificate ||
      docs?.nationalId ||
      docs?.other?.some((url) => Boolean(url))
  );
}

function buildDocProxyUrl(shopId: string, rawUrl: string, download = false) {
  const params = new URLSearchParams({ shopId, url: rawUrl });
  if (download) params.set("download", "1");
  return `/api/shops/documents?${params.toString()}`;
}

export default function VerificationSection({ shopData, refetch }: Props) {
  const { user } = useAuthStore();
  const shop = shopData?.shop;
  const [uploading, setUploading] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ label: string; url: string; rawUrl: string } | null>(null);
  const savingRef = useRef(false);
  const { upload: uploadFile } = useUpload({ folder: "pakalale/verification" });
  const [draftDocs, setDraftDocs] = useState<VerificationDocs | null>(null);
  const docs = draftDocs ?? shop?.verificationDocuments ?? {};

  const status = shop?.status || "pending";
  const isVerified = status === "verified";
  const isSuspended = status === "suspended";
  const isRejected = status === "rejected" && !submitted;
  const infoRequested = Boolean(shop?.infoRequestedAt && shop?.infoRequestMessage) && !submitted;
  const hasDocs = hasVerificationDocuments(docs);
  const hasSavedDocs = hasVerificationDocuments(shop?.verificationDocuments);
  const isUnderReview =
    !infoRequested && (submitted || (status === "pending" && hasSavedDocs));
  const canEditDocuments = !isVerified && !isSuspended && !isUnderReview;

  const handleUpload = async (key: string, label: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,.pdf";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      setUploading(key);
      try {
        const result = await uploadFile(file);
        if (!result?.url) throw new Error("The upload did not return a file URL");
        if (key === "other") {
          setDraftDocs((prev) => {
            const base = prev ?? shop?.verificationDocuments ?? {};
            return { ...base, other: [...(base.other || []), result.url] };
          });
        } else {
          setDraftDocs((prev) => ({
            ...(prev ?? shop?.verificationDocuments ?? {}),
            [key]: result.url,
          }));
        }
        toast.success(`${label} uploaded. Remember to submit for verification.`, { id: "verification-upload" });
      } catch (err) {
        console.error("Upload failed:", err);
        toast.error(
          err instanceof Error ? `Could not upload ${label.toLowerCase()}: ${err.message}` : `Could not upload ${label.toLowerCase()}`,
          { id: "verification-upload" }
        );
      } finally {
        setUploading(null);
      }
    };
    input.click();
  };

  const handleSave = async () => {
    if (!user?.id || !shop?.id || savingRef.current || !canEditDocuments) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await updateShop(user.id, {
        verificationDocuments: docs,
      });
      if (!result?.shop) throw new Error("The documents were not saved");
      setSubmitted(true);
      setDraftDocs(null);
      await refetch();
      toast.success("Documents submitted. We will review them shortly.", { id: "verification-save" });
    } catch (err) {
      console.error("Failed to save documents:", err);
      toast.error(err instanceof Error ? err.message : "Could not submit your documents", { id: "verification-save" });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleRemove = (key: string, otherIndex?: number) => {
    setDraftDocs((prev) => {
      const next = { ...(prev ?? shop?.verificationDocuments ?? {}) };
      if (key === "other" && typeof otherIndex === "number") {
        next.other = (next.other || []).filter((_, i) => i !== otherIndex);
      } else {
        delete next[key as keyof VerificationDocs];
      }
      return next;
    });
  };

  const openViewer = (label: string, rawUrl: string) => {
    const viewUrl = shop?.id ? buildDocProxyUrl(shop.id, rawUrl) : rawUrl;
    setPreviewDoc({ label, url: viewUrl, rawUrl });
  };

  return (
    <Card className="bg-card border-border overflow-hidden">
      <CardContent className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-brand" />
            <div>
              <h3 className="text-sm font-semibold">Shop Verification</h3>
              <p className="text-[10px] text-muted-foreground">
                Upload documents to get verified
              </p>
            </div>
          </div>
          <Badge
            variant="secondary"
            className={`text-[10px] ${
              isVerified
                ? "bg-emerald-500/10 text-emerald-500"
                : isSuspended || isRejected
                ? "bg-destructive/10 text-destructive"
                : infoRequested
                ? "bg-amber-500/10 text-amber-600"
                : isUnderReview
                ? "bg-orange-500/10 text-orange-500"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {isVerified ? (
              <><CheckCircle className="h-2.5 w-2.5 mr-0.5" /> Verified</>
            ) : isSuspended ? (
              <><AlertTriangle className="h-2.5 w-2.5 mr-0.5" /> Suspended</>
            ) : isRejected ? (
              <><XCircle className="h-2.5 w-2.5 mr-0.5" /> Rejected</>
            ) : infoRequested ? (
              <><AlertTriangle className="h-2.5 w-2.5 mr-0.5" /> Info Requested</>
            ) : isUnderReview ? (
              <><Clock className="h-2.5 w-2.5 mr-0.5" /> Under Review</>
            ) : hasDocs ? (
              "Ready to Submit"
            ) : (
              "Not Verified"
            )}
          </Badge>
        </div>

        {/* Additional Info Requested */}
        {infoRequested && shop?.infoRequestMessage && (
          <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg">
            <p className="text-[10px] font-semibold text-amber-600 mb-1">
              Additional Information Requested
            </p>
            <p className="text-xs text-foreground">{shop.infoRequestMessage}</p>
          </div>
        )}

        {/* Rejection Reason */}
        {isRejected && shop?.rejectedReason && (
          <div className="p-3 bg-destructive/5 border border-destructive/20 rounded-lg">
            <p className="text-[10px] font-medium text-destructive mb-1">
              Why was this rejected?
            </p>
            <p className="text-xs text-destructive">{shop.rejectedReason}</p>
          </div>
        )}

        {/* Verified Message */}
        {isVerified && (
          <div className="p-3 bg-emerald-500/5 border border-emerald-500/20 rounded-lg">
            <p className="text-xs text-emerald-500 font-medium">
              ✓ Your shop is verified! Customers will see a verified badge on your profile.
            </p>
          </div>
        )}

        {/* Document Uploads */}
        <div className="space-y-3">
          {DOC_TYPES.map(({ key, label, description }) => {
            const storedUrl = docs[key as keyof VerificationDocs];
            const url = Array.isArray(storedUrl) ? storedUrl[0] : storedUrl;
            const isUploading = uploading === key;
            const openUrl = url && shop?.id ? buildDocProxyUrl(shop.id, url) : url;

            return (
              <div
                key={key}
                className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg"
              >
                <div className="h-9 w-9 bg-primary/10 rounded-lg flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4 text-brand" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium">{label}</p>
                  <p className="text-[10px] text-muted-foreground">{description}</p>
                  {url && (
                    <div className="flex items-center gap-1 mt-1">
                      <CheckCircle className="h-2.5 w-2.5 text-emerald-500" />
                      <span className="text-[10px] text-emerald-500">Uploaded</span>
                    </div>
                  )}
                </div>
                <div className="shrink-0">
                  {url ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Preview document"
                        onClick={() => openViewer(label, url)}
                        className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                      >
                        <Eye className="h-3.5 w-3.5 text-brand" />
                      </button>
                      <a
                        href={openUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open in new tab"
                        className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                      </a>
                      {canEditDocuments && (
                        <button
                          type="button"
                          title="Remove document"
                          onClick={() => handleRemove(key)}
                          className="p-1.5 rounded-lg hover:bg-destructive/10 transition-colors"
                        >
                          <X className="h-3.5 w-3.5 text-destructive" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px]"
                      onClick={() => handleUpload(key, label)}
                      disabled={isUploading || !canEditDocuments}
                    >
                      {isUploading ? (
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                      ) : (
                        <Upload className="h-3 w-3 mr-1" />
                      )}
                      Upload
                    </Button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Supporting / Other Documents */}
          {(docs.other || []).map((url, idx) => {
            const openUrl = shop?.id ? buildDocProxyUrl(shop.id, url) : url;
            return (
              <div
                key={`${url}-${idx}`}
                className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg"
              >
                <div className="h-9 w-9 bg-primary/10 rounded-lg flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4 text-brand" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium">Supporting Document {idx + 1}</p>
                  <div className="flex items-center gap-1 mt-1">
                    <CheckCircle className="h-2.5 w-2.5 text-emerald-500" />
                    <span className="text-[10px] text-emerald-500">Uploaded</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openViewer(`Supporting Document ${idx + 1}`, url)}
                    className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                  >
                    <Eye className="h-3.5 w-3.5 text-brand" />
                  </button>
                  <a
                    href={openUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                  {canEditDocuments && (
                    <button
                      type="button"
                      onClick={() => handleRemove("other", idx)}
                      className="p-1.5 rounded-lg hover:bg-destructive/10 transition-colors"
                    >
                      <X className="h-3.5 w-3.5 text-destructive" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {canEditDocuments && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full text-xs text-muted-foreground border border-dashed border-border"
              onClick={() => handleUpload("other", "Supporting Document")}
              disabled={uploading === "other"}
            >
              {uploading === "other" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Upload className="h-3.5 w-3.5 mr-1.5" />
              )}
              Add Supporting Document
            </Button>
          )}
        </div>

        {/* Save Button */}
        {hasDocs && canEditDocuments && (
          <Button
            className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={handleSave}
            disabled={saving || !canEditDocuments}
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin mr-1" />
            ) : (
              <FileText className="h-4 w-4 mr-1" />
            )}
            {saving
              ? "Submitting..."
              : isRejected || infoRequested
              ? "Resubmit for Verification"
              : "Submit for Verification"}
          </Button>
        )}

        {!hasDocs && !isVerified && (
          <p className="text-[10px] text-muted-foreground text-center">
            Upload at least one document to request verification
          </p>
        )}
      </CardContent>

      {/* Inline Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="bg-card border border-border rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <span className="text-sm font-semibold truncate">{previewDoc.label}</span>
              <div className="flex items-center gap-2">
                {shop?.id && (
                  <a
                    href={buildDocProxyUrl(shop.id, previewDoc.rawUrl, true)}
                    className="text-xs text-brand hover:underline flex items-center gap-1"
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </a>
                )}
                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1 rounded-lg hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-muted/30 min-h-[60vh] flex items-center justify-center overflow-auto p-2">
              <iframe
                src={previewDoc.url}
                title={previewDoc.label}
                className="w-full h-[70vh] rounded border-0 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
