import { NextRequest, NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/adminAuth";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:read");
    if (auth.response) return auth.response;

    const body = await request.json();
    const requestedIds: unknown =
      body && typeof body === "object" ? (body as { userIds?: unknown }).userIds : undefined;

    if (
      !Array.isArray(requestedIds) ||
      requestedIds.length > 2000 ||
      !requestedIds.every(
        (id): id is string => typeof id === "string" && UUID_PATTERN.test(id)
      )
    ) {
      return NextResponse.json({ error: "Invalid online user IDs" }, { status: 400 });
    }

    const userIds = [...new Set(requestedIds)];
    if (userIds.length === 0) {
      return NextResponse.json({ users: [] });
    }

    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true, role: true },
    });

    return NextResponse.json({
      users: users.map((user) => ({
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        role: user.role === UserRole.ShopOwner ? "shop_owner" : user.role.toLowerCase(),
      })),
    });
  } catch (error) {
    console.error("Admin online users error:", error);
    return NextResponse.json({ error: "Failed to fetch online users" }, { status: 500 });
  }
}
