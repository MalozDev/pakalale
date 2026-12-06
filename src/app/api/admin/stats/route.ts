import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/adminAuth";
import { classifyOrderTransaction, getPlatformRates } from "@/lib/adminTransactions";
import User from "@/models/User";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import Order from "@/models/Order";
import AdminLog from "@/models/AdminLog";
import { Chat, Message } from "@/models/Message";

type TrendPeriod = "daily" | "weekly" | "monthly" | "yearly";

function buildBuckets(period: TrendPeriod) {
  const now = new Date();
  const buckets: Array<{ key: string; label: string; start: Date; end: Date }> = [];

  if (period === "daily") {
    for (let i = 13; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i + 1);
      buckets.push({
        key: start.toISOString().slice(0, 10),
        label: start.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        start,
        end,
      });
    }
  } else if (period === "weekly") {
    for (let i = 7; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7 - 6);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7 + 1);
      buckets.push({
        key: `W${8 - i}`,
        label: `${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
        start,
        end,
      });
    }
  } else if (period === "yearly") {
    for (let i = 4; i >= 0; i--) {
      const year = now.getFullYear() - i;
      const start = new Date(year, 0, 1);
      const end = new Date(year + 1, 0, 1);
      buckets.push({ key: String(year), label: String(year), start, end });
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      buckets.push({
        key: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
        label: start.toLocaleDateString("en-US", { month: "short" }),
        start,
        end,
      });
    }
  }

  return buckets;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "dashboard:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const periodParam = searchParams.get("period") as TrendPeriod | null;
    const period: TrendPeriod =
      periodParam && ["daily", "weekly", "monthly", "yearly"].includes(periodParam)
        ? periodParam
        : "monthly";

    const rates = await getPlatformRates();

    const [
      totalUsers,
      suspendedUsers,
      totalShops,
      totalProducts,
      totalChats,
      totalMessages,
      pendingShops,
      verifiedShops,
      rejectedShops,
      suspendedShops,
      usersByRole,
      recentUsers,
      recentShops,
      allOrders,
      topShops,
      popularProducts,
      recentLogs,
      userDates,
      shopDates,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ status: "suspended" }),
      Shop.countDocuments(),
      Product.countDocuments(),
      Chat.countDocuments({ isActive: true }),
      Message.countDocuments(),
      Shop.countDocuments({ status: "pending" }),
      Shop.countDocuments({ status: "verified" }),
      Shop.countDocuments({ status: "rejected" }),
      Shop.countDocuments({ status: "suspended" }),
      User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
      User.find()
        .sort({ createdAt: -1 })
        .limit(5)
        .select("firstName lastName email role status createdAt")
        .lean(),
      Shop.find()
        .sort({ createdAt: -1 })
        .limit(6)
        .select("name status ownerId locationId createdAt")
        .lean(),
      Order.find()
        .sort({ createdAt: -1 })
        .select("customerId shopId total subtotal deliveryFee status paymentStatus paymentMethod commissionAmount commissionRate escrow createdAt")
        .lean(),
      Shop.find({ status: "verified" })
        .sort({ totalRevenue: -1, totalSales: -1, rating: -1 })
        .limit(5)
        .select("name locationId totalSales totalRevenue rating totalReviews profileImage")
        .lean(),
      Product.find({ isAvailable: true })
        .sort({ soldCount: -1, views: -1 })
        .limit(5)
        .select("name category price soldCount views shopId images")
        .lean(),
      AdminLog.find().sort({ createdAt: -1 }).limit(8).lean(),
      User.find().select("createdAt").lean(),
      Shop.find().select("createdAt status").lean(),
    ]);

    const roleMap: Record<string, number> = {};
    usersByRole.forEach((r: { _id: string; count: number }) => {
      roleMap[r._id] = r.count;
    });

    let successfulTransactions = 0;
    let pendingTransactions = 0;
    let failedTransactions = 0;
    let refundedTransactions = 0;
    let totalGmv = 0;
    let totalPlatformRevenue = 0;

    const classifiedOrders = allOrders.map((order) => {
      const c = classifyOrderTransaction(order, rates.commissionRate);
      if (c.txStatus === "successful") {
        successfulTransactions += 1;
        totalGmv += c.totalAmount;
        totalPlatformRevenue += c.commission;
      } else if (c.txStatus === "pending") {
        pendingTransactions += 1;
      } else if (c.txStatus === "failed") {
        failedTransactions += 1;
      } else if (c.txStatus === "refunded") {
        refundedTransactions += 1;
      }
      return { order, c };
    });

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 6);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const transactionPeriods = {
      today: { count: 0, amount: 0 },
      last7Days: { count: 0, amount: 0 },
      thisMonth: { count: 0, amount: 0 },
    };

    for (const { order, c } of classifiedOrders) {
      const createdAt = new Date(order.createdAt);
      if (createdAt > now) continue;
      if (createdAt >= todayStart) {
        transactionPeriods.today.count += 1;
        transactionPeriods.today.amount += c.totalAmount;
      }
      if (createdAt >= weekStart) {
        transactionPeriods.last7Days.count += 1;
        transactionPeriods.last7Days.amount += c.totalAmount;
      }
      if (createdAt >= monthStart) {
        transactionPeriods.thisMonth.count += 1;
        transactionPeriods.thisMonth.amount += c.totalAmount;
      }
    }

    for (const periodTotals of Object.values(transactionPeriods)) {
      periodTotals.amount = Math.round(periodTotals.amount * 100) / 100;
    }

    // Hydrate recent transactions with buyer & shop names
    const recentSlice = classifiedOrders.slice(0, 6);
    const buyerIds = [...new Set(recentSlice.map((x) => x.order.customerId?.toString()).filter(Boolean))];
    const shopIds = [...new Set(recentSlice.map((x) => x.order.shopId?.toString()).filter(Boolean))];
    const prodShopIds = [...new Set(popularProducts.map((p) => p.shopId?.toString()).filter(Boolean))];
    const allShopLookupIds = [...new Set([...shopIds, ...prodShopIds])];

    const [buyers, shopsLookup] = await Promise.all([
      buyerIds.length
        ? User.find({ _id: { $in: buyerIds } }).select("firstName lastName email").lean()
        : [],
      allShopLookupIds.length
        ? Shop.find({ _id: { $in: allShopLookupIds } }).select("name").lean()
        : [],
    ]);
    const buyerMap = new Map(buyers.map((u) => [u._id.toString(), `${u.firstName} ${u.lastName}`.trim()]));
    const shopMap = new Map(shopsLookup.map((s) => [s._id.toString(), s.name]));

    const buckets = buildBuckets(period);
    const trends = buckets.map((b) => {
      let revenue = 0;
      let gmv = 0;
      let transactions = 0;
      let newUsers = 0;
      let newShops = 0;

      for (const { order, c } of classifiedOrders) {
        const d = new Date(order.createdAt);
        if (d >= b.start && d < b.end) {
          transactions += 1;
          if (c.txStatus === "successful") {
            revenue += c.commission;
            gmv += c.totalAmount;
          }
        }
      }
      for (const u of userDates) {
        const d = new Date(u.createdAt);
        if (d >= b.start && d < b.end) newUsers += 1;
      }
      for (const s of shopDates) {
        const d = new Date(s.createdAt);
        if (d >= b.start && d < b.end) newShops += 1;
      }

      return {
        label: b.label,
        revenue: Math.round(revenue * 100) / 100,
        gmv: Math.round(gmv * 100) / 100,
        transactions,
        newUsers,
        newShops,
      };
    });

    return NextResponse.json({
      totalUsers,
      activeUsers: totalUsers - suspendedUsers,
      suspendedUsers,
      totalShops,
      totalProducts,
      totalChats,
      totalMessages,
      pendingShops,
      verifiedShops,
      rejectedShops,
      suspendedShops,
      customers: roleMap.customer || 0,
      shopOwners: roleMap.shop_owner || 0,
      admins: roleMap.admin || 0,
      totalTransactions: allOrders.length,
      transactionPeriods,
      successfulTransactions,
      pendingTransactions,
      failedTransactions,
      refundedTransactions,
      totalGmv: Math.round(totalGmv * 100) / 100,
      totalPlatformRevenue: Math.round(totalPlatformRevenue * 100) / 100,
      commissionRate: rates.commissionRate,
      period,
      trends,
      topShops: topShops.map((s) => ({
        id: s._id.toString(),
        name: s.name,
        locationId: s.locationId || "",
        totalSales: s.totalSales || 0,
        totalRevenue: s.totalRevenue || 0,
        rating: s.rating || 0,
        totalReviews: s.totalReviews || 0,
        profileImage: s.profileImage || "",
      })),
      popularProducts: popularProducts.map((p) => ({
        id: p._id.toString(),
        name: p.name,
        category: p.category,
        price: p.price,
        soldCount: p.soldCount || 0,
        views: p.views || 0,
        shopName: shopMap.get(p.shopId?.toString() || "") || "Shop",
        image: p.images?.[0] || "",
      })),
      recentTransactions: recentSlice.map(({ order, c }) => ({
        id: order._id.toString(),
        reference: order.escrow?.reference || `ORD-${order._id.toString().slice(-6).toUpperCase()}`,
        buyerName: buyerMap.get(order.customerId?.toString() || "") || "Customer",
        shopName: shopMap.get(order.shopId?.toString() || "") || "Shop",
        amount: c.totalAmount,
        commission: c.commission,
        paymentMethod: c.paymentMethod,
        status: c.txStatus,
        orderStatus: order.status,
        createdAt: order.createdAt,
      })),
      recentUsers: recentUsers.map((u) => ({
        id: u._id.toString(),
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        role: u.role,
        status: u.status || "active",
        createdAt: u.createdAt,
      })),
      recentShops: recentShops.map((s) => ({
        id: s._id.toString(),
        name: s.name,
        status: s.status,
        locationId: s.locationId || "",
        ownerId: s.ownerId.toString(),
        createdAt: s.createdAt,
      })),
      recentActivities: recentLogs.map((l) => ({
        id: l._id.toString(),
        adminName: l.adminName,
        adminRole: l.adminRole,
        action: l.action,
        targetType: l.targetType,
        targetLabel: l.targetLabel || "",
        createdAt: l.createdAt,
      })),
    });
  } catch (error) {
    console.error("Admin stats error:", error);
    return NextResponse.json({ error: "Failed to fetch stats" }, { status: 500 });
  }
}
