import { NextRequest, NextResponse } from "next/server";
import { AdminLogTargetType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/adminAuth";
import { csvNextResponse } from "@/lib/csvExport";

const TARGET_TYPES: Record<string, AdminLogTargetType> = {
  shop: AdminLogTargetType.Shop,
  user: AdminLogTargetType.User,
  location: AdminLogTargetType.Location,
  order: AdminLogTargetType.Order,
  settings: AdminLogTargetType.Settings,
  system: AdminLogTargetType.System,
};

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "logs:read");
    if (auth.response) return auth.response;

    const { searchParams } = new URL(request.url);
    const targetType = searchParams.get("targetType") || "all";
    const search = (searchParams.get("search") || "").trim();
    const format = searchParams.get("format");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "30", 10)));

    const where: Prisma.AdminLogWhereInput = {
      ...(targetType !== "all" && TARGET_TYPES[targetType] ? { targetType: TARGET_TYPES[targetType] } : {}),
      ...(search ? { OR: [
        { adminName: { contains: search, mode: "insensitive" } },
        { adminEmail: { contains: search, mode: "insensitive" } },
        { action: { contains: search, mode: "insensitive" } },
        { targetLabel: { contains: search, mode: "insensitive" } },
      ] } : {}),
    };

    const [total, logs] = await Promise.all([
      prisma.adminLog.count({ where }),
      prisma.adminLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(format === "csv" ? {} : { skip: (page - 1) * limit, take: limit }),
      }),
    ]);

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-admin-logs-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Timestamp", "Administrator", "Email", "Role", "Action", "Target Type", "Target", "Details"],
        logs.map((l) => [
          new Date(l.createdAt).toISOString(),
          l.adminName,
          l.adminEmail,
          l.adminRole,
          l.action,
          l.targetType.toLowerCase(),
          l.targetLabel || l.targetId || "",
          l.details ? JSON.stringify(l.details) : "",
        ])
      );
    }

    return NextResponse.json({
      logs: logs.map((l) => ({
        id: l.id,
        adminId: l.adminId,
        adminName: l.adminName,
        adminEmail: l.adminEmail,
        adminRole: l.adminRole,
        action: l.action,
        targetType: l.targetType.toLowerCase(),
        targetId: l.targetId || "",
        targetLabel: l.targetLabel || "",
        details: l.details || {},
        createdAt: l.createdAt,
      })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("Admin logs GET error:", error);
    return NextResponse.json({ error: "Failed to load activity logs" }, { status: 500 });
  }
}
