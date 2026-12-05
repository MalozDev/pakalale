import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/adminAuth";
import { csvNextResponse } from "@/lib/csvExport";
import AdminLog from "@/models/AdminLog";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "logs:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const targetType = searchParams.get("targetType") || "all";
    const search = (searchParams.get("search") || "").trim();
    const format = searchParams.get("format");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "30", 10)));

    const query: Record<string, unknown> = {};
    if (targetType !== "all") query.targetType = targetType;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { adminName: { $regex: escaped, $options: "i" } },
        { adminEmail: { $regex: escaped, $options: "i" } },
        { action: { $regex: escaped, $options: "i" } },
        { targetLabel: { $regex: escaped, $options: "i" } },
      ];
    }

    const total = await AdminLog.countDocuments(query);
    const logsQuery = AdminLog.find(query).sort({ createdAt: -1 });
    if (format !== "csv") {
      logsQuery.skip((page - 1) * limit).limit(limit);
    }
    const logs = await logsQuery.lean();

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
          l.targetType,
          l.targetLabel || l.targetId || "",
          l.details ? JSON.stringify(l.details) : "",
        ])
      );
    }

    return NextResponse.json({
      logs: logs.map((l) => ({
        id: l._id.toString(),
        adminId: l.adminId.toString(),
        adminName: l.adminName,
        adminEmail: l.adminEmail,
        adminRole: l.adminRole,
        action: l.action,
        targetType: l.targetType,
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
