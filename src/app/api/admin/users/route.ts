import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, normalizeEmail } from "@/lib/authTokens";
import { csvNextResponse } from "@/lib/csvExport";
import User, { type AdminSubRole } from "@/models/User";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import Order from "@/models/Order";
import AdminLog from "@/models/AdminLog";
import SearchHistory from "@/models/SearchHistory";

function toStr(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null && "_id" in val) {
    return String((val as { _id: unknown })._id);
  }
  return String(val);
}

// GET — list users or load detailed single-user profile
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);

    // Individual user dossier (profile, shops, products, orders, activity)
    const detailUserId = searchParams.get("detailUserId");
    if (detailUserId) {
      if (!mongoose.isValidObjectId(detailUserId)) {
        return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
      }
      const u = await User.findById(detailUserId).select("-password +googleId").lean();
      if (!u) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }

      const [shops, orders, recentSearches, adminHistory] = await Promise.all([
        Shop.find({ ownerId: u._id }).lean(),
        Order.find({ customerId: u._id }).sort({ createdAt: -1 }).limit(15).lean(),
        SearchHistory.find({ userId: u._id }).sort({ timestamp: -1 }).limit(10).lean(),
        AdminLog.find({ targetType: "user", targetId: u._id.toString() })
          .sort({ createdAt: -1 })
          .limit(10)
          .lean(),
      ]);

      const shopIds = shops.map((s) => s._id);
      const products = shopIds.length
        ? await Product.find({ shopId: { $in: shopIds } })
            .select("name category price stock isAvailable soldCount views shopId")
            .limit(30)
            .lean()
        : [];

      const orderShopIds = [...new Set(orders.map((o) => toStr(o.shopId)).filter(Boolean))];
      const orderShops = orderShopIds.length
        ? await Shop.find({ _id: { $in: orderShopIds } }).select("name").lean()
        : [];
      const orderShopMap = new Map(orderShops.map((s) => [s._id.toString(), s.name]));

      return NextResponse.json({
        detail: {
          user: {
            id: u._id.toString(),
            firstName: u.firstName,
            lastName: u.lastName,
            email: u.email,
            role: u.role,
            adminRole: u.adminRole,
            status: u.status || "active",
            suspendedReason: u.suspendedReason,
            suspendedAt: u.suspendedAt,
            avatar: u.avatar,
            isVerified: u.isVerified,
            emailVerified: u.emailVerified,
            location: u.location,
            phone: u.phone,
            defaultAddress: u.defaultAddress,
            bio: u.bio,
            lastActiveAt: u.lastActiveAt,
            activeSeconds: u.activeSeconds || 0,
            createdAt: u.createdAt,
          },
          shops: shops.map((s) => ({
            id: s._id.toString(),
            name: s.name,
            status: s.status,
            locationId: s.locationId,
            totalSales: s.totalSales || 0,
            totalRevenue: s.totalRevenue || 0,
          })),
          products: products.map((p) => ({
            id: p._id.toString(),
            name: p.name,
            category: p.category,
            price: p.price,
            stock: p.stock,
            isAvailable: p.isAvailable,
            soldCount: p.soldCount || 0,
            views: p.views || 0,
          })),
          orders: orders.map((o) => ({
            id: o._id.toString(),
            reference: o.escrow?.reference || `ORD-${o._id.toString().slice(-6).toUpperCase()}`,
            shopName: orderShopMap.get(toStr(o.shopId)) || "Shop",
            total: o.total,
            status: o.status,
            paymentMethod: o.paymentMethod || "cash",
            createdAt: o.createdAt,
          })),
          recentSearches: recentSearches.map((s) => ({
            query: s.query,
            locationId: s.locationId,
            timestamp: s.timestamp,
          })),
          adminHistory: adminHistory.map((l) => ({
            id: l._id.toString(),
            action: l.action,
            adminName: l.adminName,
            details: l.details,
            createdAt: l.createdAt,
          })),
        },
      });
    }

    const role = searchParams.get("role");
    const status = searchParams.get("status");
    const search = (searchParams.get("search") || "").trim();
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const registered = searchParams.get("registered");
    const format = searchParams.get("format");
    const sortBy = searchParams.get("sortBy") || "active";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [
      totalAll,
      suspendedCount,
      newUsersToday,
      newUsers7d,
      newUsersMonth,
      customersCount,
      shopOwnersCount,
      adminsCount,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ status: "suspended" }),
      User.countDocuments({ createdAt: { $gte: todayStart } }),
      User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      User.countDocuments({ createdAt: { $gte: monthStart } }),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({ role: "shop_owner" }),
      User.countDocuments({ role: "admin" }),
    ]);

    const query: Record<string, unknown> = {};
    if (role && role !== "all") query.role = role;
    if (status === "suspended") {
      query.status = "suspended";
    } else if (status === "active") {
      query.status = { $ne: "suspended" };
    }
    const createdAtFilters: Array<{ createdAt: Record<string, Date> }> = [];
    if (dateFrom || dateTo) {
      const createdAt: Record<string, Date> = {};
      if (dateFrom) createdAt.$gte = new Date(dateFrom);
      if (dateTo) {
        const end = new Date(dateTo);
        end.setUTCHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      createdAtFilters.push({ createdAt });
    }
    if (registered === "today") {
      const tomorrowStart = new Date(todayStart);
      tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);
      createdAtFilters.push({ createdAt: { $gte: todayStart, $lt: tomorrowStart } });
    } else if (registered === "7d") {
      createdAtFilters.push({ createdAt: { $gte: sevenDaysAgo, $lte: now } });
    } else if (registered === "month") {
      createdAtFilters.push({ createdAt: { $gte: monthStart, $lte: now } });
    }
    if (createdAtFilters.length === 1) {
      query.createdAt = createdAtFilters[0].createdAt;
    } else if (createdAtFilters.length > 1) {
      query.$and = createdAtFilters;
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const orFilters: Array<Record<string, unknown>> = [
        { firstName: { $regex: escaped, $options: "i" } },
        { lastName: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
        { phone: { $regex: escaped, $options: "i" } },
      ];
      if (mongoose.isValidObjectId(search)) {
        orFilters.push({ _id: new mongoose.Types.ObjectId(search) });
      }
      query.$or = orFilters;
    }

    const total = await User.countDocuments(query);
    const sortOrder: Record<string, 1 | -1> =
      sortBy === "newest"
        ? { createdAt: -1 }
        : sortBy === "oldest"
          ? { createdAt: 1 }
          : { activeSeconds: -1, createdAt: -1 };
    const usersQuery = User.find(query)
      .sort(sortOrder)
      .select(
        "firstName lastName email role adminRole status suspendedReason avatar isVerified location phone lastActiveAt activeSeconds createdAt"
      );
    if (format !== "csv") {
      usersQuery.skip((page - 1) * limit).limit(limit);
    }
    const users = await usersQuery.lean();

    // For shop owners, get their shop name/status
    const shopOwners = users.filter((u) => u.role === "shop_owner");
    const ownerIds = shopOwners.map((u) => toStr(u._id));
    const shops = ownerIds.length > 0
      ? await Shop.find({ ownerId: { $in: ownerIds } })
          .select("ownerId name status")
          .lean()
      : [];
    const shopMap = new Map<string, { name: string; status: string }>();
    shops.forEach((s) => shopMap.set(toStr(s.ownerId), { name: s.name, status: s.status }));

    const mapped = users.map((u) => ({
      id: u._id.toString(),
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      role: u.role,
      adminRole: u.adminRole,
      status: u.status || "active",
      suspendedReason: u.suspendedReason,
      avatar: u.avatar,
      isVerified: u.isVerified,
      location: u.location || "",
      phone: u.phone || "",
      lastActiveAt: u.lastActiveAt,
      activeSeconds: u.activeSeconds || 0,
      shopName: shopMap.get(toStr(u._id))?.name,
      shopStatus: shopMap.get(toStr(u._id))?.status,
      createdAt: u.createdAt,
    }));

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-users-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "User ID",
          "Name",
          "Email",
          "Phone",
          "Role",
          "Admin Role",
          "Status",
          "Verified",
          "Location",
          "Shop",
          "Joined",
          "Tracked Active Seconds",
        ],
        mapped.map((u) => [
          u.id,
          `${u.firstName} ${u.lastName}`.trim(),
          u.email,
          u.phone,
          u.role,
          u.adminRole || "",
          u.status,
          u.isVerified ? "Yes" : "No",
          u.location,
          u.shopName || "",
          new Date(u.createdAt).toISOString(),
          u.activeSeconds,
        ])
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

// PUT — update user (suspend, reactivate, setRole, setAdminRole, setVerified, delete)
export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const { targetUserId, action, value, reason } = body;

    if (!targetUserId || !action) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (auth.admin.id === targetUserId) {
      return NextResponse.json({ error: "Cannot modify your own account" }, { status: 400 });
    }

    const target = await User.findById(targetUserId).select("firstName lastName email role").lean();
    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    const targetLabel = `${target.firstName} ${target.lastName}`.trim() || target.email;

    if (action === "setRole") {
      if (auth.admin.adminRole !== "super_admin") {
        return NextResponse.json({ error: "Only Super Administrators can change user roles" }, { status: 403 });
      }
      const validRoles = ["customer", "shop_owner", "admin"];
      if (!validRoles.includes(value)) {
        return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      }
      const update: Record<string, unknown> = { role: value };
      if (value === "admin") update.adminRole = body.adminRole || "support_admin";
      await User.findByIdAndUpdate(targetUserId, update);

      await logAdminAction({
        admin: auth.admin,
        action: "user.set_role",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
        details: { newRole: value },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "setAdminRole") {
      if (auth.admin.adminRole !== "super_admin") {
        return NextResponse.json({ error: "Only Super Administrators can assign admin roles" }, { status: 403 });
      }
      const validAdminRoles: AdminSubRole[] = [
        "super_admin",
        "finance_admin",
        "verification_officer",
        "support_admin",
      ];
      if (!validAdminRoles.includes(value)) {
        return NextResponse.json({ error: "Invalid admin role" }, { status: 400 });
      }
      await User.findByIdAndUpdate(targetUserId, { role: "admin", adminRole: value });

      await logAdminAction({
        admin: auth.admin,
        action: "user.set_admin_role",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
        details: { adminRole: value },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "suspend") {
      if (target.role === "admin" && auth.admin.adminRole !== "super_admin") {
        return NextResponse.json({ error: "Only Super Administrators can suspend admin accounts" }, { status: 403 });
      }
      const suspendReason = reason || "Suspended by platform administration";
      await User.findByIdAndUpdate(targetUserId, {
        status: "suspended",
        suspendedAt: new Date(),
        suspendedReason: suspendReason,
      });

      await logAdminAction({
        admin: auth.admin,
        action: "user.suspend",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
        details: { reason: suspendReason },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "reactivate") {
      await User.findByIdAndUpdate(targetUserId, {
        $set: { status: "active" },
        $unset: { suspendedAt: 1, suspendedReason: 1 },
      });

      await logAdminAction({
        admin: auth.admin,
        action: "user.reactivate",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
      });
      return NextResponse.json({ success: true });
    }

    if (action === "setVerified") {
      const verified = value === true || value === "true";
      await User.findByIdAndUpdate(targetUserId, { isVerified: verified });

      await logAdminAction({
        admin: auth.admin,
        action: "user.set_verified",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
        details: { isVerified: verified },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "removeAdmin") {
      if (auth.admin.adminRole !== "super_admin") {
        return NextResponse.json({ error: "Only Super Administrators can remove administrators" }, { status: 403 });
      }
      await User.findByIdAndUpdate(targetUserId, {
        $set: { role: "customer" },
        $unset: { adminRole: 1 },
      });

      await logAdminAction({
        admin: auth.admin,
        action: "admin.remove",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
      });
      return NextResponse.json({ success: true });
    }

    if (action === "delete") {
      if (target.role === "admin" && auth.admin.adminRole !== "super_admin") {
        return NextResponse.json({ error: "Only Super Administrators can remove administrator accounts" }, { status: 403 });
      }
      await User.findByIdAndDelete(targetUserId);

      await logAdminAction({
        admin: auth.admin,
        action: "user.delete",
        targetType: "user",
        targetId: targetUserId,
        targetLabel,
        details: { deletedRole: target.role },
      });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Admin users PUT error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

// POST — super admin adds a new administrator
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:roles");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const email = normalizeEmail(body.email);
    const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
    const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const adminRole: AdminSubRole = (
      ["super_admin", "finance_admin", "verification_officer", "support_admin"].includes(body.adminRole)
        ? body.adminRole
        : "support_admin"
    ) as AdminSubRole;

    if (!EMAIL_PATTERN.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role === "admin") {
        return NextResponse.json({ error: "An administrator with this email already exists" }, { status: 409 });
      }
      existing.role = "admin";
      existing.adminRole = adminRole;
      existing.isVerified = true;
      existing.emailVerified = true;
      existing.status = "active";
      if (firstName) existing.firstName = firstName;
      if (lastName) existing.lastName = lastName;
      await existing.save();

      await logAdminAction({
        admin: auth.admin,
        action: "admin.add",
        targetType: "user",
        targetId: existing._id.toString(),
        targetLabel: existing.email,
        details: { adminRole, promotedExisting: true },
      });

      return NextResponse.json({ success: true, id: existing._id.toString(), promoted: true }, { status: 201 });
    }

    if (!firstName || password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `First name and password (min ${MIN_PASSWORD_LENGTH} characters) are required` },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const created = await User.create({
      email,
      password: hashedPassword,
      firstName,
      lastName,
      role: "admin",
      adminRole,
      status: "active",
      isVerified: true,
      emailVerified: true,
      authProvider: "email",
    });

    await logAdminAction({
      admin: auth.admin,
      action: "admin.add",
      targetType: "user",
      targetId: created._id.toString(),
      targetLabel: created.email,
      details: { adminRole },
    });

    return NextResponse.json({ success: true, id: created._id.toString() }, { status: 201 });
  } catch (error) {
    console.error("Admin users POST error:", error);
    return NextResponse.json({ error: "Failed to add administrator" }, { status: 500 });
  }
}
