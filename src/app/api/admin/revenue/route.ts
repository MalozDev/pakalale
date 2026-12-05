import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { classifyOrderTransaction, getPlatformRates } from "@/lib/adminTransactions";
import { csvNextResponse } from "@/lib/csvExport";
import Order from "@/models/Order";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import PlatformConfig from "@/models/PlatformConfig";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "revenue:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const period = searchParams.get("period") || "monthly"; // daily | weekly | monthly | annual
    const categoryFilter = searchParams.get("category") || "all";
    const format = searchParams.get("format");

    const rates = await getPlatformRates();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    const query: Record<string, unknown> = {};
    if (dateFrom || dateTo) {
      const createdAt: Record<string, Date> = {};
      if (dateFrom) createdAt.$gte = new Date(dateFrom);
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      query.createdAt = createdAt;
    }

    const orders = await Order.find(query).sort({ createdAt: -1 }).lean();

    const shopIds = [...new Set(orders.map((o) => o.shopId?.toString()).filter(Boolean))];
    const productIds = [
      ...new Set(orders.flatMap((o) => (o.items || []).map((i) => i.productId?.toString())).filter(Boolean)),
    ];

    const [shops, products] = await Promise.all([
      shopIds.length ? Shop.find({ _id: { $in: shopIds } }).select("name locationId").lean() : [],
      productIds.length ? Product.find({ _id: { $in: productIds } }).select("name category").lean() : [],
    ]);
    const shopMap = new Map(shops.map((s) => [s._id.toString(), s]));
    const prodMap = new Map(products.map((p) => [p._id.toString(), p]));

    let totalPlatformRevenue = 0;
    let totalGmv = 0;
    let todayRevenue = 0;
    let weekRevenue = 0;
    let monthRevenue = 0;
    let annualRevenue = 0;
    let pendingRevenue = 0;
    let refundsAndAdjustments = 0;
    let outstandingSellerPayouts = 0;
    let currentPeriodRev = 0;
    let previousPeriodRev = 0;

    const currentStart =
      period === "daily"
        ? startOfToday
        : period === "weekly"
        ? startOfWeek
        : period === "annual"
        ? startOfYear
        : startOfMonth;
    const prevSpanMs = Math.max(86400_000, now.getTime() - currentStart.getTime());
    const prevStart = new Date(currentStart.getTime() - prevSpanMs);

    const byShopMap = new Map<string, { shopId: string; shopName: string; orders: number; gmv: number; commission: number; payouts: number }>();
    const byCategoryMap = new Map<string, { category: string; orders: number; revenue: number; commission: number }>();
    const byLocationMap = new Map<string, { location: string; orders: number; gmv: number; commission: number }>();
    const byMethodMap = new Map<string, { method: string; orders: number; gmv: number; commission: number }>();
    const trendBuckets = new Map<string, { label: string; revenue: number; gmv: number; commission: number }>();

    const records: Array<Record<string, unknown>> = [];

    for (const order of orders) {
      const c = classifyOrderTransaction(order, rates.commissionRate);
      const shop = shopMap.get(order.shopId?.toString() || "");
      const shopName = shop?.name || "Shop";
      const locName = order.locationSlug || shop?.locationId || "Unassigned";
      const firstProd = order.items?.[0]?.productId
        ? prodMap.get(order.items[0].productId.toString())
        : undefined;
      const primaryCategory = firstProd?.category || "General";

      if (categoryFilter !== "all" && primaryCategory !== categoryFilter) {
        continue;
      }

      const d = new Date(order.createdAt);

      if (c.txStatus === "successful") {
        totalPlatformRevenue += c.commission;
        totalGmv += c.totalAmount;
        if (d >= startOfToday) todayRevenue += c.commission;
        if (d >= startOfWeek) weekRevenue += c.commission;
        if (d >= startOfMonth) monthRevenue += c.commission;
        if (d >= startOfYear) annualRevenue += c.commission;

        if (d >= currentStart) currentPeriodRev += c.commission;
        else if (d >= prevStart && d < currentStart) previousPeriodRev += c.commission;

        // Shop breakdown
        const sKey = order.shopId?.toString() || "unknown";
        const sEntry = byShopMap.get(sKey) || { shopId: sKey, shopName, orders: 0, gmv: 0, commission: 0, payouts: 0 };
        sEntry.orders += 1;
        sEntry.gmv += c.totalAmount;
        sEntry.commission += c.commission;
        sEntry.payouts += c.shopPayout;
        byShopMap.set(sKey, sEntry);

        // Category breakdown
        const catEntry = byCategoryMap.get(primaryCategory) || { category: primaryCategory, orders: 0, revenue: 0, commission: 0 };
        catEntry.orders += 1;
        catEntry.revenue += c.totalAmount;
        catEntry.commission += c.commission;
        byCategoryMap.set(primaryCategory, catEntry);

        // Location breakdown
        const locEntry = byLocationMap.get(locName) || { location: locName, orders: 0, gmv: 0, commission: 0 };
        locEntry.orders += 1;
        locEntry.gmv += c.totalAmount;
        locEntry.commission += c.commission;
        byLocationMap.set(locName, locEntry);

        // Payment method breakdown
        const pmEntry = byMethodMap.get(c.paymentMethod) || { method: c.paymentMethod, orders: 0, gmv: 0, commission: 0 };
        pmEntry.orders += 1;
        pmEntry.gmv += c.totalAmount;
        pmEntry.commission += c.commission;
        byMethodMap.set(c.paymentMethod, pmEntry);
      } else if (c.txStatus === "pending") {
        pendingRevenue += c.commission;
        if (order.escrow?.status === "held") {
          outstandingSellerPayouts += c.shopPayout;
        }
      } else if (c.txStatus === "refunded") {
        refundsAndAdjustments += c.totalAmount;
      }

      const bucketKey =
        period === "daily"
          ? d.toISOString().slice(0, 10)
          : period === "annual"
          ? String(d.getFullYear())
          : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const bucketLabel =
        period === "daily"
          ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
          : period === "annual"
          ? String(d.getFullYear())
          : d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      const bEntry = trendBuckets.get(bucketKey) || { label: bucketLabel, revenue: 0, gmv: 0, commission: 0 };
      if (c.txStatus === "successful") {
        bEntry.revenue += c.commission;
        bEntry.commission += c.commission;
        bEntry.gmv += c.totalAmount;
      }
      trendBuckets.set(bucketKey, bEntry);

      records.push({
        id: order._id.toString(),
        reference: order.escrow?.reference || `REV-${order._id.toString().slice(-6).toUpperCase()}`,
        shopName,
        category: primaryCategory,
        location: locName,
        paymentMethod: c.paymentMethod,
        grossAmount: c.totalAmount,
        commission: c.commission,
        shopPayout: c.shopPayout,
        status: c.txStatus,
        createdAt: order.createdAt,
      });
    }

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-revenue-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Reference", "Shop", "Category", "Location", "Payment Method", "Gross (ZMW)", "Commission (ZMW)", "Seller Payout (ZMW)", "Status", "Date"],
        records.map((r) => [
          r.reference,
          r.shopName,
          r.category,
          r.location,
          r.paymentMethod,
          r.grossAmount,
          r.commission,
          r.shopPayout,
          r.status,
          new Date(r.createdAt as string).toISOString(),
        ])
      );
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const growthPct =
      previousPeriodRev > 0
        ? Math.round(((currentPeriodRev - previousPeriodRev) / previousPeriodRev) * 1000) / 10
        : currentPeriodRev > 0
        ? 100
        : 0;

    return NextResponse.json({
      config: rates,
      summary: {
        totalPlatformRevenue: round2(totalPlatformRevenue),
        totalCommissionsEarned: round2(totalPlatformRevenue),
        totalGmv: round2(totalGmv),
        todayRevenue: round2(todayRevenue),
        weekRevenue: round2(weekRevenue),
        monthRevenue: round2(monthRevenue),
        annualRevenue: round2(annualRevenue),
        pendingRevenue: round2(pendingRevenue),
        refundsAndAdjustments: round2(refundsAndAdjustments),
        outstandingSellerPayouts: round2(outstandingSellerPayouts),
        currentPeriodRevenue: round2(currentPeriodRev),
        previousPeriodRevenue: round2(previousPeriodRev),
        growthPct,
      },
      trend: Array.from(trendBuckets.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .slice(-12)
        .map(([, v]) => ({
          label: v.label,
          revenue: round2(v.revenue),
          gmv: round2(v.gmv),
        })),
      byShop: Array.from(byShopMap.values())
        .sort((a, b) => b.commission - a.commission)
        .slice(0, 10)
        .map((s) => ({ ...s, gmv: round2(s.gmv), commission: round2(s.commission), payouts: round2(s.payouts) })),
      byCategory: Array.from(byCategoryMap.values())
        .sort((a, b) => b.commission - a.commission)
        .map((c) => ({ ...c, revenue: round2(c.revenue), commission: round2(c.commission) })),
      byLocation: Array.from(byLocationMap.values())
        .sort((a, b) => b.commission - a.commission)
        .map((l) => ({ ...l, gmv: round2(l.gmv), commission: round2(l.commission) })),
      byPaymentMethod: Array.from(byMethodMap.values())
        .sort((a, b) => b.gmv - a.gmv)
        .map((m) => ({ ...m, gmv: round2(m.gmv), commission: round2(m.commission) })),
      records: records.slice(0, 100),
    });
  } catch (error) {
    console.error("Admin revenue GET error:", error);
    return NextResponse.json({ error: "Failed to load revenue report" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "revenue:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const commissionRate = Number(body.commissionRate);
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 0.5) {
      return NextResponse.json(
        { error: "Commission rate must be between 0% and 50%" },
        { status: 400 }
      );
    }

    const updated = await PlatformConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          commissionRate,
          ...(body.serviceFeeFlat !== undefined ? { serviceFeeFlat: Number(body.serviceFeeFlat) || 0 } : {}),
          updatedBy: auth.admin.id,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    ).lean();

    await logAdminAction({
      admin: auth.admin,
      action: "settings.update_commission",
      targetType: "settings",
      targetId: "default",
      targetLabel: `Commission ${(commissionRate * 100).toFixed(1)}%`,
      details: { commissionRate },
    });

    return NextResponse.json({ success: true, config: updated });
  } catch (error) {
    console.error("Admin revenue PUT error:", error);
    return NextResponse.json({ error: "Failed to update revenue settings" }, { status: 500 });
  }
}
