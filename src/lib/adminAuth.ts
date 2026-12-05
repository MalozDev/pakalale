import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSessionUser } from "@/lib/session";
import User from "@/models/User";
import AdminLog from "@/models/AdminLog";
import {
  ADMIN_ROLE_LABELS,
  hasAdminPermission,
  type AdminPermission,
  type AdminSubRole,
} from "@/lib/adminPermissions";

export { ADMIN_ROLE_LABELS, hasAdminPermission };
export type { AdminPermission, AdminSubRole };

export interface AuthenticatedAdmin {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  adminRole: AdminSubRole;
}

export async function requireAdmin(
  request: NextRequest,
  permission?: AdminPermission
): Promise<
  | { admin: AuthenticatedAdmin; response: null }
  | { admin: null; response: NextResponse }
> {
  const session = await getSessionUser(request);
  if (!session) {
    return {
      admin: null,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (session.role !== "admin") {
    return {
      admin: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  await connectToDatabase();
  const user = await User.findById(session.id)
    .select("email firstName lastName role adminRole status")
    .lean();

  if (!user || user.role !== "admin") {
    return {
      admin: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  if (user.status === "suspended") {
    return {
      admin: null,
      response: NextResponse.json(
        { error: "Administrator account is suspended" },
        { status: 403 }
      ),
    };
  }

  const adminRole: AdminSubRole = user.adminRole || "super_admin";
  if (permission && !hasAdminPermission(adminRole, permission)) {
    return {
      admin: null,
      response: NextResponse.json(
        { error: `Missing permission: ${permission}` },
        { status: 403 }
      ),
    };
  }

  return {
    admin: {
      id: user._id.toString(),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      adminRole,
    },
    response: null,
  };
}

export async function logAdminAction(params: {
  admin: AuthenticatedAdmin;
  action: string;
  targetType: "shop" | "user" | "location" | "order" | "settings" | "system";
  targetId?: string;
  targetLabel?: string;
  details?: Record<string, unknown>;
}) {
  try {
    await AdminLog.create({
      adminId: params.admin.id,
      adminName: `${params.admin.firstName} ${params.admin.lastName}`.trim() || params.admin.email,
      adminEmail: params.admin.email,
      adminRole: params.admin.adminRole,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      targetLabel: params.targetLabel,
      details: params.details,
    });
  } catch (err) {
    console.error("Failed to write admin log:", err);
  }
}
