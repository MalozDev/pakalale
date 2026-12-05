import { isProductVideo } from "@/lib/product";

export function getMessageReplyPreview(content: string, type: string): string {
  if (type === "voice") return "Voice message";
  if (type === "file") return "File";
  if (type === "image") return isProductVideo(content) ? "Video" : "Photo";

  const preview = content.replace(/\s+/g, " ").trim();
  return preview.length > 140 ? `${preview.slice(0, 140).trimEnd()}…` : preview;
}
