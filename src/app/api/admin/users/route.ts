import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { AdminSubRole as DbAdminSubRole, Prisma, UserRole, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, normalizeEmail } from "@/lib/authTokens";
import { csvNextResponse } from "@/lib/csvExport";
import type { AdminSubRole } from "@/lib/adminPermissions";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLE_FROM_API: Record<string, UserRole> = { customer: UserRole.Customer, shop_owner: UserRole.ShopOwner, admin: UserRole.Admin };
const ADMIN_ROLE_FROM_API: Record<AdminSubRole, DbAdminSubRole> = {
  super_admin: DbAdminSubRole.SuperAdmin,
  finance_admin: DbAdminSubRole.FinanceAdmin,
  verification_officer: DbAdminSubRole.VerificationOfficer,
  support_admin: DbAdminSubRole.SupportAdmin,
};
function apiRole(role: UserRole) { return role === UserRole.ShopOwner ? "shop_owner" : role.toLowerCase(); }
function apiAdminRole(role: DbAdminSubRole | null) { return role ? role.replace(/[A-Z]/g, (letter, index) => `${index ? "_" : ""}${letter.toLowerCase()}`) : undefined; }

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:read");
    if (auth.response) return auth.response;
    const { searchParams } = new URL(request.url);
    const detailUserId = searchParams.get("detailUserId");
    if (detailUserId) {
      if (!UUID_PATTERN.test(detailUserId)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
      const user = await prisma.user.findUnique({
        where: { id: detailUserId },
        select: {
          id: true, firstName: true, lastName: true, email: true, role: true, adminRole: true, status: true,
          suspendedReason: true, suspendedAt: true, avatarUrl: true, isVerified: true, emailVerifiedAt: true,
          location: true, phone: true, defaultAddress: true, bio: true, lastActiveAt: true, activeSeconds: true, createdAt: true,
        },
      });
      if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
      const [shops, orders, recentSearches, adminHistory] = await Promise.all([
        prisma.shop.findMany({ where: { ownerId: user.id }, include: { location: { select: { slug: true } } } }),
        prisma.order.findMany({ where: { customerId: user.id }, orderBy: { createdAt: "desc" }, take: 15, include: { shop: { select: { name: true } }, escrow: { select: { reference: true } } } }),
        prisma.searchHistory.findMany({ where: { userId: user.id }, orderBy: { timestamp: "desc" }, take: 10, include: { location: { select: { slug: true } } } }),
        prisma.adminLog.findMany({ where: { targetType: "User", targetId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
      ]);
      const products = shops.length ? await prisma.product.findMany({ where: { shopId: { in: shops.map((shop) => shop.id) } }, take: 30, select: { id: true, name: true, category: true, price: true, stock: true, isAvailable: true, soldCount: true, views: true, shopId: true } }) : [];
      return NextResponse.json({ detail: {
        user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, role: apiRole(user.role), adminRole: apiAdminRole(user.adminRole), status: user.status.toLowerCase(), suspendedReason: user.suspendedReason, suspendedAt: user.suspendedAt, avatar: user.avatarUrl, isVerified: user.isVerified, emailVerified: Boolean(user.emailVerifiedAt), location: user.location, phone: user.phone, defaultAddress: user.defaultAddress, bio: user.bio, lastActiveAt: user.lastActiveAt, activeSeconds: user.activeSeconds, createdAt: user.createdAt },
        shops: shops.map((shop) => ({ id: shop.id, name: shop.name, status: shop.status.toLowerCase(), locationId: shop.location?.slug || shop.locationId, totalSales: shop.totalSales, totalRevenue: Number(shop.totalRevenue) })),
        products: products.map((product) => ({ id: product.id, name: product.name, category: product.category, price: Number(product.price), stock: product.stock, isAvailable: product.isAvailable, soldCount: product.soldCount, views: product.views })),
        orders: orders.map((order) => ({ id: order.id, reference: order.escrow?.reference || `ORD-${order.id.slice(-6).toUpperCase()}`, shopName: order.shop.name, total: Number(order.total), status: order.status.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase(), paymentMethod: order.paymentMethod === "AirtelMoney" ? "airtel_money" : "cash", createdAt: order.createdAt })),
        recentSearches: recentSearches.map((item) => ({ query: item.query, locationId: item.location?.slug || item.locationId, timestamp: item.timestamp })),
        adminHistory: adminHistory.map((log) => ({ id: log.id, action: log.action, adminName: log.adminName, details: log.details, createdAt: log.createdAt })),
      } });
    }

    const roleParam = searchParams.get("role");
    const statusParam = searchParams.get("status");
    const search = (searchParams.get("search") || "").trim();
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const registered = searchParams.get("registered");
    const format = searchParams.get("format");
    const sortBy = searchParams.get("sortBy") || "active";
    const requestedPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const requestedLimit = Number.parseInt(searchParams.get("limit") || "20", 10);
    const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
    const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 20;
    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const dateFilters: Prisma.DateTimeFilter[] = [];
    const dateRange: Prisma.DateTimeFilter = {};
    if (dateFrom && !Number.isNaN(new Date(dateFrom).getTime())) dateRange.gte = new Date(dateFrom);
    if (dateTo && !Number.isNaN(new Date(dateTo).getTime())) {
      const end = new Date(dateTo);
      end.setUTCHours(23, 59, 59, 999);
      dateRange.lte = end;
    }
    if (Object.keys(dateRange).length) dateFilters.push(dateRange);
    if (registered === "today") {
      dateFilters.push({ gte: todayStart, lt: tomorrowStart });
    } else if (registered === "7d") {
      dateFilters.push({ gte: sevenDaysAgo, lte: now });
    } else if (registered === "month") {
      dateFilters.push({ gte: monthStart, lte: now });
    }
    const where: Prisma.UserWhereInput = {
      ...(roleParam && roleParam !== "all" && ROLE_FROM_API[roleParam] ? { role: ROLE_FROM_API[roleParam] } : {}),
      ...(statusParam === "suspended" ? { status: UserStatus.Suspended } : statusParam === "active" ? { status: UserStatus.Active } : {}),
      ...(dateFilters.length ? { AND: dateFilters.map((createdAt) => ({ createdAt })) } : {}),
      ...(search ? { OR: [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        ...(UUID_PATTERN.test(search) ? [{ id: search }] : []),
      ] } : {}),
    };
    const [totalAll, suspendedCount, newUsersToday, newUsers7d, newUsersMonth, customersCount, shopOwnersCount, adminsCount, total, users] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: UserStatus.Suspended } }),
      prisma.user.count({ where: { createdAt: { gte: todayStart, lt: tomorrowStart } } }),
      prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo, lte: now } } }),
      prisma.user.count({ where: { createdAt: { gte: monthStart, lte: now } } }),
      prisma.user.count({ where: { role: UserRole.Customer } }),
      prisma.user.count({ where: { role: UserRole.ShopOwner } }),
      prisma.user.count({ where: { role: UserRole.Admin } }),
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: sortBy === "newest"
          ? [{ createdAt: "desc" }]
          : sortBy === "oldest"
            ? [{ createdAt: "asc" }]
            : [{ activeSeconds: "desc" }, { createdAt: "desc" }],
        ...(format === "csv" ? {} : { skip: (page - 1) * limit, take: limit }),
        select: {
          id: true, firstName: true, lastName: true, email: true, phone: true, role: true,
          adminRole: true, status: true, suspendedReason: true, avatarUrl: true, isVerified: true,
          location: true, lastActiveAt: true, activeSeconds: true, createdAt: true,
        },
      }),
    ]);
    const ownerIds = users.filter((user) => user.role === UserRole.ShopOwner).map((user) => user.id);
    const shops = ownerIds.length ? await prisma.shop.findMany({ where: { ownerId: { in: ownerIds } }, select: { ownerId: true, name: true, status: true } }) : [];
    const shopMap = new Map(shops.map((shop) => [shop.ownerId, { name: shop.name, status: shop.status.toLowerCase() }]));
    const mapped = users.map((user) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: apiRole(user.role),
      adminRole: apiAdminRole(user.adminRole),
      status: user.status.toLowerCase(),
      suspendedReason: user.suspendedReason,
      avatar: user.avatarUrl,
      isVerified: user.isVerified,
      location: user.location || "",
      phone: user.phone || "",
      lastActiveAt: user.lastActiveAt,
      activeSeconds: user.activeSeconds,
      shopName: shopMap.get(user.id)?.name,
      shopStatus: shopMap.get(user.id)?.status,
      createdAt: user.createdAt,
    }));
    if (format === "csv") {
      return csvNextResponse(
        `pakalale-users-${new Date().toISOString().slice(0, 10)}.csv`,
        ["User ID", "Name", "Email", "Phone", "Role", "Admin Role", "Status", "Verified", "Location", "Shop", "Joined", "Tracked Active Seconds"],
        mapped.map((user) => [
          user.id,
          `${user.firstName} ${user.lastName}`.trim(),
          user.email,
          user.phone,
          user.role,
          user.adminRole || "",
          user.status,
          user.isVerified ? "Yes" : "No",
          user.location,
          user.shopName || "",
          new Date(user.createdAt).toISOString(),
          user.activeSeconds,
        ]),
      );
    }
    return NextResponse.json({
      summary: {
        totalUsers: totalAll,
        activeUsers: totalAll - suspendedCount,
        suspendedUsers: suspendedCount,
        newUsers7d,
        newUsersToday,
        newUsersMonth,
        customers: customersCount,
        shopOwners: shopOwnersCount,
        admins: adminsCount,
      },
      users: mapped,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("Admin users GET error:", error);
    return NextResponse.json({ error: "Failed to fetch users" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:write");
    if (auth.response) return auth.response;
    const body = await request.json();
    const { targetUserId, action, value, reason } = body;
    if (typeof targetUserId !== "string" || !UUID_PATTERN.test(targetUserId) || typeof action !== "string") return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    if (auth.admin.id === targetUserId) return NextResponse.json({ error: "Cannot modify your own account" }, { status: 400 });
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, firstName: true, lastName: true, email: true, role: true } });
    if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
    const targetLabel = `${target.firstName} ${target.lastName}`.trim() || target.email;
    const isSuperAdmin = auth.admin.adminRole === "super_admin";
    if (action === "setRole") {
      if (!isSuperAdmin) return NextResponse.json({ error: "Only Super Administrators can change user roles" }, { status: 403 });
      if (typeof value !== "string" || !ROLE_FROM_API[value]) return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      await prisma.user.update({ where: { id: targetUserId }, data: { role: ROLE_FROM_API[value], ...(value === "admin" ? { adminRole: ADMIN_ROLE_FROM_API[body.adminRole as AdminSubRole] || DbAdminSubRole.SupportAdmin } : { adminRole: null }) } });
      await logAdminAction({ admin: auth.admin, action: "user.set_role", targetType: "user", targetId: targetUserId, targetLabel, details: { newRole: value } });
      return NextResponse.json({ success: true });
    }
    if (action === "setAdminRole") {
      if (!isSuperAdmin) return NextResponse.json({ error: "Only Super Administrators can assign admin roles" }, { status: 403 });
      const adminRole = typeof value === "string" && value in ADMIN_ROLE_FROM_API ? ADMIN_ROLE_FROM_API[value as AdminSubRole] : undefined;
      if (!adminRole) return NextResponse.json({ error: "Invalid admin role" }, { status: 400 });
      await prisma.user.update({ where: { id: targetUserId }, data: { role: "Admin", adminRole } });
      await logAdminAction({ admin: auth.admin, action: "user.set_admin_role", targetType: "user", targetId: targetUserId, targetLabel, details: { adminRole: value } });
      return NextResponse.json({ success: true });
    }
    if (action === "suspend") {
      if (target.role === "Admin" && !isSuperAdmin) return NextResponse.json({ error: "Only Super Administrators can suspend admin accounts" }, { status: 403 });
      await prisma.user.update({ where: { id: targetUserId }, data: { status: "Suspended", suspendedAt: new Date(), suspendedReason: typeof reason === "string" && reason ? reason : "Suspended by platform administration" } });
      await logAdminAction({ admin: auth.admin, action: "user.suspend", targetType: "user", targetId: targetUserId, targetLabel, details: { reason } });
      return NextResponse.json({ success: true });
    }
    if (action === "reactivate") {
      await prisma.user.update({ where: { id: targetUserId }, data: { status: "Active", suspendedAt: null, suspendedReason: null } });
      await logAdminAction({ admin: auth.admin, action: "user.reactivate", targetType: "user", targetId: targetUserId, targetLabel });
      return NextResponse.json({ success: true });
    }
    if (action === "setVerified") {
      const isVerified = value === true || value === "true";
      await prisma.user.update({ where: { id: targetUserId }, data: { isVerified } });
      await logAdminAction({ admin: auth.admin, action: "user.set_verified", targetType: "user", targetId: targetUserId, targetLabel, details: { isVerified } });
      return NextResponse.json({ success: true });
    }
    if (action === "removeAdmin") {
      if (!isSuperAdmin) return NextResponse.json({ error: "Only Super Administrators can remove administrators" }, { status: 403 });
      await prisma.user.update({ where: { id: targetUserId }, data: { role: "Customer", adminRole: null } });
      await logAdminAction({ admin: auth.admin, action: "admin.remove", targetType: "user", targetId: targetUserId, targetLabel });
      return NextResponse.json({ success: true });
    }
    if (action === "delete") {
      if (target.role === "Admin" && !isSuperAdmin) return NextResponse.json({ error: "Only Super Administrators can remove administrator accounts" }, { status: 403 });
      const [orders, reviews, comments, messages] = await Promise.all([
        prisma.order.count({ where: { customerId: targetUserId } }),
        prisma.review.count({ where: { customerId: targetUserId } }),
        prisma.feedComment.count({ where: { authorId: targetUserId } }),
        prisma.message.count({ where: { senderId: targetUserId } }),
      ]);
      if (orders || reviews || comments || messages) return NextResponse.json({ error: "This account has transaction or conversation history and cannot be deleted" }, { status: 409 });
      await prisma.user.delete({ where: { id: targetUserId } });
      await logAdminAction({ admin: auth.admin, action: "user.delete", targetType: "user", targetId: targetUserId, targetLabel, details: { deletedRole: apiRole(target.role) } });
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Admin users PUT error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:roles");
    if (auth.response) return auth.response;
    const body = await request.json();
    const email = normalizeEmail(body.email);
    const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
    const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const adminRole = typeof body.adminRole === "string" && body.adminRole in ADMIN_ROLE_FROM_API ? ADMIN_ROLE_FROM_API[body.adminRole as AdminSubRole] : DbAdminSubRole.SupportAdmin;
    if (!EMAIL_PATTERN.test(email)) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role === "Admin") return NextResponse.json({ error: "An administrator with this email already exists" }, { status: 409 });
      const promoted = await prisma.user.update({ where: { id: existing.id }, data: {
        role: "Admin", adminRole, isVerified: true, emailVerifiedAt: new Date(), status: "Active",
        ...(firstName ? { firstName } : {}), ...(lastName ? { lastName } : {}),
      } });
      await logAdminAction({ admin: auth.admin, action: "admin.add", targetType: "user", targetId: promoted.id, targetLabel: promoted.email, details: { adminRole: body.adminRole, promotedExisting: true } });
      return NextResponse.json({ success: true, id: promoted.id, promoted: true }, { status: 201 });
    }
    if (!firstName || password.length < MIN_PASSWORD_LENGTH) return NextResponse.json({ error: `First name and password (min ${MIN_PASSWORD_LENGTH} characters) are required` }, { status: 400 });
    const created = await prisma.user.create({ data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      firstName,
      lastName,
      role: "Admin",
      adminRole,
      status: "Active",
      isVerified: true,
      emailVerifiedAt: new Date(),
      authProvider: "email",
    } });
    await logAdminAction({ admin: auth.admin, action: "admin.add", targetType: "user", targetId: created.id, targetLabel: created.email, details: { adminRole: body.adminRole } });
    return NextResponse.json({ success: true, id: created.id }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return NextResponse.json({ error: "An administrator with this email already exists" }, { status: 409 });
    console.error("Admin users POST error:", error);
    return NextResponse.json({ error: "Failed to add administrator" }, { status: 500 });
  }
}
