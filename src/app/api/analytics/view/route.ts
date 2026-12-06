import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIEW_SOURCES = ["search", "feed", "shop_page", "direct", "recommendation"] as const;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { productId, source } = body;

    if (typeof productId !== "string" || !UUID_PATTERN.test(productId)) {
      return NextResponse.json({ error: "A valid productId is required" }, { status: 400 });
    }
    const viewSource = VIEW_SOURCES.includes(source) ? source : "direct";

    await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: productId },
        data: { views: { increment: 1 } },
        select: { id: true },
      });
      await tx.productView.create({
        data: { productId, source: viewSource },
      });
    });

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("Product View POST error:", error);
    return NextResponse.json({ error: "Failed to record view" }, { status: 500 });
  }
}
