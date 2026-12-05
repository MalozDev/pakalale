import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import cloudinary from "@/lib/cloudinary";
import { connectToDatabase } from "@/lib/mongodb";
import { getSessionUser } from "@/lib/session";
import Shop from "@/models/Shop";

function collectShopDocUrls(docs?: {
  businessLicense?: string;
  taxCertificate?: string;
  nationalId?: string;
  other?: string[];
}): string[] {
  if (!docs) return [];
  const urls: string[] = [];
  if (docs.businessLicense) urls.push(docs.businessLicense);
  if (docs.taxCertificate) urls.push(docs.taxCertificate);
  if (docs.nationalId) urls.push(docs.nationalId);
  if (Array.isArray(docs.other)) {
    for (const u of docs.other) {
      if (u) urls.push(u);
    }
  }
  return urls;
}

function sniffContentType(buf: Buffer, headerType: string | null, url: string): string {
  if (buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "%PDF") {
    return "application/pdf";
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (headerType && headerType !== "application/octet-stream") {
    return headerType;
  }
  if (/\.pdf(\?|$)/i.test(url)) return "application/pdf";
  if (/\.png(\?|$)/i.test(url)) return "image/png";
  if (/\.(jpe?g)(\?|$)/i.test(url)) return "image/jpeg";
  if (/\.webp(\?|$)/i.test(url)) return "image/webp";
  return "application/octet-stream";
}

async function fetchDocumentWithCloudinaryFallback(docUrl: string): Promise<Response> {
  const res = await fetch(docUrl);
  if (res.ok) return res;

  // If Cloudinary restricted direct raw/PDF delivery, try generating a signed private download URL.
  if (docUrl.includes("res.cloudinary.com")) {
    const match = docUrl.match(/\/(image|raw|video)\/upload\/(?:v\d+\/)?(.+)$/);
    if (match) {
      const resourceType = match[1] as "image" | "raw" | "video";
      const publicIdWithExt = decodeURIComponent(match[2].split("?")[0]);
      const extMatch = publicIdWithExt.match(/\.([a-zA-Z0-9]+)$/);
      const format = extMatch ? extMatch[1] : "";
      const publicId = resourceType === "raw" ? publicIdWithExt : publicIdWithExt.replace(/\.[^.]+$/, "");
      try {
        const signedUrl = cloudinary.utils.private_download_url(publicId, format, {
          resource_type: resourceType,
          expires_at: Math.floor(Date.now() / 1000) + 120,
        });
        const signedRes = await fetch(signedUrl);
        if (signedRes.ok) return signedRes;
      } catch {
        // Ignore fallback error and return original upstream response
      }
    }
  }

  return res;
}

/**
 * Authenticated document proxy for shop verification files.
 * Allows only the shop owner or an admin to view/open/download documents
 * registered on that shop (prevents SSRF and fixes inline PDF/image viewing).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const shopId = searchParams.get("shopId");
    const docUrl = searchParams.get("url");
    const download = searchParams.get("download") === "1";

    if (!shopId || !docUrl || !mongoose.isValidObjectId(shopId)) {
      return NextResponse.json({ error: "Valid shopId and url are required" }, { status: 400 });
    }

    await connectToDatabase();
    const shop = await Shop.findById(shopId)
      .select("ownerId verificationDocuments")
      .lean();
    if (!shop) {
      return NextResponse.json({ error: "Shop not found" }, { status: 404 });
    }

    const isOwner = shop.ownerId.toString() === session.id;
    if (session.role !== "admin" && !isOwner) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const allowedUrls = collectShopDocUrls(shop.verificationDocuments);
    if (!allowedUrls.includes(docUrl)) {
      return NextResponse.json({ error: "Document not found on shop" }, { status: 404 });
    }

    const upstream = await fetchDocumentWithCloudinaryFallback(docUrl);
    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Could not retrieve document (${upstream.status})` },
        { status: 502 }
      );
    }

    const arrayBuffer = await upstream.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    const contentType = sniffContentType(buf, upstream.headers.get("content-type"), docUrl);
    const ext =
      contentType === "application/pdf"
        ? "pdf"
        : contentType.startsWith("image/")
        ? contentType.split("/")[1].replace("jpeg", "jpg")
        : "bin";
    const filename = `verification-document.${ext}`;

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    console.error("Shop document proxy error:", error);
    return NextResponse.json({ error: "Failed to load document" }, { status: 500 });
  }
}
