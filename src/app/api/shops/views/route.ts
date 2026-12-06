import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
    if (session.role !== "shop_owner" && session.role !== "admin") {
      return NextResponse.json({ error: "You cannot access shop visitors" }, { status: 403 });
    }

    const shop = await prisma.shop.findFirst({ where: { ownerId: session.id }, select: { id: true } });
    if (!shop) return NextResponse.json({ views: [] });

    const views = await prisma.shopView.findMany({
      where: { shopId: shop.id },
      orderBy: { lastViewedAt: "desc" },
      take: 100,
      include: { visitor: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
    });

    return NextResponse.json({
      views: views.map((view) => ({
        id: view.id,
        visitor: {
          id: view.visitor.id,
          firstName: view.visitor.firstName,
          lastName: view.visitor.lastName,
          avatar: view.visitor.avatarUrl,
        },
        lastViewedAt: view.lastViewedAt,
      })),
    });
  } catch (error) {
    console.error("Shop views GET error:", error);
    return NextResponse.json({ error: "Failed to load shop visitors" }, { status: 500 });
  }
}