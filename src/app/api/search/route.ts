import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const query = new URL(request.url).searchParams.get("q")?.trim();
    if (!query) return NextResponse.json({ products: [], shops: [], locations: [] });
    const [products, shops, locations] = await Promise.all([
      prisma.product.findMany({
        where: {
          isAvailable: true,
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { description: { contains: query, mode: "insensitive" } },
            { category: { contains: query, mode: "insensitive" } },
            { tags: { has: query } },
          ],
        },
        take: 10,
        include: { shop: { select: { id: true, name: true, locationId: true, rating: true, location: { select: { slug: true } } } } },
      }),
      prisma.shop.findMany({
        where: { OR: [
          { name: { contains: query, mode: "insensitive" } },
          { description: { contains: query, mode: "insensitive" } },
          { specialties: { has: query } },
        ] },
        take: 10,
        include: { location: { select: { slug: true } } },
      }),
      prisma.location.findMany({
        where: { status: { not: "Inactive" }, OR: [
          { name: { contains: query, mode: "insensitive" } },
          { description: { contains: query, mode: "insensitive" } },
          { specialties: { has: query } },
        ] },
        take: 5,
      }),
    ]);
    return NextResponse.json({
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        price: Number(product.price),
        category: product.category,
        shopName: product.shop.name,
        shopId: { id: product.shop.id, name: product.shop.name, locationId: product.shop.location?.slug || product.shop.locationId, rating: product.shop.rating === null ? 0 : Number(product.shop.rating) },
      })),
      shops: shops.map((shop) => ({ id: shop.id, name: shop.name, description: shop.description.slice(0, 100), specialties: shop.specialties, rating: shop.rating === null ? 0 : Number(shop.rating), locationId: shop.location?.slug || shop.locationId })),
      locations: locations.map((location) => ({ id: location.id, name: location.name, slug: location.slug, description: (location.description || "").slice(0, 100), specialties: location.specialties, shopCount: location.shopCount })),
    });
  } catch (error) {
    console.error("Search GET error:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
