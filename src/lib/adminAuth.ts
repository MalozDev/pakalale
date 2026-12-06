import { NextRequest, NextResponse } from "next/server";
import { AdminLogTargetType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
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

const ADMIN_ROLE_FROM_DB: Record<string, AdminSubRole> = {
  SuperAdmin: "super_admin",
  FinanceAdmin: "finance_admin",
  VerificationOfficer: "verification_officer",
  SupportAdmin: "support_admin",
};

const ADMIN_LOG_TARGET_FROM_API: Record<
  "shop" | "user" | "location" | "order" | "settings" | "system",
  AdminLogTargetType
> = {
  shop: AdminLogTargetType.Shop,
  user: AdminLogTargetType.User,
  location: AdminLogTargetType.Location,
  order: AdminLogTargetType.Order,
  settings: AdminLogTargetType.Settings,
  system: AdminLogTargetType.System,
};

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

  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { id: true, email: true, firstName: true, lastName: true, role: true, adminRole: true, status: true },
  });

  if (!user || user.role !== "Admin") {
    return {
      admin: null,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  if (user.status === "Suspended") {
    return {
      admin: null,
      response: NextResponse.json(
        { error: "Administrator account is suspended" },
        { status: 403 }
      ),
    };
  }

  const adminRole = user.adminRole ? ADMIN_ROLE_FROM_DB[user.adminRole] : undefined;
  if (!adminRole) {
    return {
      admin: null,
      response: NextResponse.json(
        { error: "Administrator role is not configured" },
        { status: 403 }
      ),
    };
  }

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
      id: user.id,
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
    await prisma.adminLog.create({
      data: {
        adminId: params.admin.id,
        adminName: `${params.admin.firstName} ${params.admin.lastName}`.trim() || params.admin.email,
        adminEmail: params.admin.email,
        adminRole: params.admin.adminRole,
        action: params.action,
        targetType: ADMIN_LOG_TARGET_FROM_API[params.targetType],
        targetId: params.targetId,
        targetLabel: params.targetLabel,
        details: params.details === undefined
          ? undefined
          : JSON.parse(JSON.stringify(params.details)) as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    console.error("Failed to write admin log:", err);
  }
}
