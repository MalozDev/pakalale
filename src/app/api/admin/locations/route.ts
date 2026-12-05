import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { csvNextResponse } from "@/lib/csvExport";
import { invalidateCache } from "@/lib/cache";
import { ensureCbuLaunchLocation } from "@/lib/locationLaunch";
import { Location } from "@/models/FeedPost";
import LocationActivity from "@/models/LocationActivity";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import User from "@/models/User";
import Order from "@/models/Order";
import SearchHistory from "@/models/SearchHistory";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "locations:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    await ensureCbuLaunchLocation();

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const statusFilter = searchParams.get("status") || "all";
    const categoryFilter = searchParams.get("category") || "all";
    const detailSlug = searchParams.get("slug");
    const format = searchParams.get("format");

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [locations, allShops, allUsers, allOrders, allActivities] = await Promise.all([
      Location.find().sort({ createdAt: 1, name: 1 }).lean(),
      Shop.find().select("name locationId status totalViews totalSales totalRevenue rating").lean(),
      User.find().select("location lastActiveAt createdAt").lean(),
      Order.find().select("shopId total status locationSlug createdAt").lean(),
      LocationActivity.find()
        .sort({ timestamp: -1 })
        .limit(5000)
        .lean(),
    ]);

    const allShopIds = allShops.map((s) => s._id);
    const [productCounts, topProductsRaw] = await Promise.all([
      allShopIds.length
        ? Product.aggregate([
            { $match: { shopId: { $in: allShopIds } } },
            { $group: { _id: "$shopId", count: { $sum: 1 } } },
          ])
        : [],
      allShopIds.length
        ? Product.find({ shopId: { $in: allShopIds } })
            .sort({ views: -1, soldCount: -1 })
            .select("name category price views soldCount shopId")
            .limit(400)
            .lean()
        : [],
    ]);
    const prodCountByShop = new Map<string, number>(
      productCounts.map((p: { _id: mongoose.Types.ObjectId; count: number }) => [
        p._id.toString(),
        p.count,
      ])
    );

    const shopIdToLocationKey = new Map<string, string>();
    const canonicalByKey = new Map<string, string>();
    for (const loc of locations) {
      const slug = (loc.slug || "").toLowerCase();
      canonicalByKey.set(loc._id.toString(), slug);
      canonicalByKey.set(slug, slug);
      canonicalByKey.set(loc.name.toLowerCase(), slug);
    }

    for (const s of allShops) {
      const key = canonicalByKey.get((s.locationId || "").toLowerCase()) || (s.locationId || "").toLowerCase();
      shopIdToLocationKey.set(s._id.toString(), key);
    }

    const enriched = locations.map((loc) => {
      const slug = (loc.slug || "").toLowerCase();
      const locKeys = new Set([slug, loc._id.toString().toLowerCase(), loc.name.toLowerCase()]);

      const locShops = allShops.filter((s) => locKeys.has((s.locationId || "").toLowerCase()));
      const locShopIds = new Set(locShops.map((s) => s._id.toString()));

      const locProductsCount = locShops.reduce(
        (acc, s) => acc + (prodCountByShop.get(s._id.toString()) || 0),
        0
      );

      const locUsers = allUsers.filter((u) => {
        const uLoc = (u.location || "").toLowerCase();
        return uLoc && (locKeys.has(uLoc) || uLoc.includes(slug));
      });
      const activeRegisteredUsers = locUsers.filter(
        (u) => u.lastActiveAt && new Date(u.lastActiveAt) >= sevenDaysAgo
      ).length;

      const locOrders = allOrders.filter(
        (o) =>
          locKeys.has((o.locationSlug || "").toLowerCase()) ||
          locShopIds.has(o.shopId?.toString() || "")
      );
      const completedOrders = locOrders.filter((o) => o.status === "completed" || o.status === "delivered");
      const locRevenue = completedOrders.reduce((sum, o) => sum + (o.total || 0), 0);

      const activities = allActivities.filter((a) => a.locationSlug === slug);
      const visitorCounts = new Map<string, number>();
      let physicalVisits = 0;
      let remoteVisits = 0;
      let productViews = 0;
      let shopViews = 0;
      let searches = 0;
      let favoritesAdded = 0;
      let cartsAdded = 0;
      let transactionsInitiated = 0;
      let transactionsCompleted = 0;

      for (const act of activities) {
        visitorCounts.set(act.visitorKey, (visitorCounts.get(act.visitorKey) || 0) + 1);
        if (act.activityType === "location_visit") {
          if (act.presenceType === "physical_permitted") physicalVisits += 1;
          else remoteVisits += 1;
        } else if (act.activityType === "product_view") productViews += 1;
        else if (act.activityType === "shop_view") shopViews += 1;
        else if (act.activityType === "search") searches += 1;
        else if (act.activityType === "favorite_add") favoritesAdded += 1;
        else if (act.activityType === "cart_add") cartsAdded += 1;
        else if (act.activityType === "checkout_start") transactionsInitiated += 1;
        else if (act.activityType === "order_completed") transactionsCompleted += 1;
      }

      const uniqueVisitors = visitorCounts.size;
      const returningVisitors = Array.from(visitorCounts.values()).filter((c) => c > 1).length;

      const topShops = [...locShops]
        .sort((a, b) => (b.totalViews || 0) + (b.totalSales || 0) * 10 - ((a.totalViews || 0) + (a.totalSales || 0) * 10))
        .slice(0, 5)
        .map((s) => ({
          id: s._id.toString(),
          name: s.name,
          status: s.status,
          views: s.totalViews || 0,
          sales: s.totalSales || 0,
          revenue: s.totalRevenue || 0,
        }));

      const topProducts = topProductsRaw
        .filter((p) => locShopIds.has(p.shopId?.toString() || ""))
        .slice(0, 5)
        .map((p) => ({
          id: p._id.toString(),
          name: p.name,
          category: p.category,
          price: p.price,
          views: p.views || 0,
          soldCount: p.soldCount || 0,
        }));

      const totalVisits = physicalVisits + remoteVisits;

      return {
        id: loc._id.toString(),
        name: loc.name,
        slug: loc.slug,
        description: loc.description,
        category: loc.category || "Market",
        locationType: loc.locationType || "area",
        hierarchy: loc.hierarchy || { country: "Zambia" },
        status: loc.status || "active",
        launchedAt: loc.launchedAt || loc.createdAt,
        boundaries: loc.boundaries || {},
        specialties: loc.specialties || [],
        hours: loc.hours || "",
        contact: loc.contact || "",
        coordinates: loc.coordinates || { lat: -15.4167, lng: 28.2833 },
        registeredUsers: locUsers.length,
        activeUsers: Math.max(activeRegisteredUsers, uniqueVisitors),
        shopCount: locShops.length,
        productCount: locProductsCount,
        transactionCount: locOrders.length,
        completedTransactions: completedOrders.length,
        revenue: Math.round(locRevenue * 100) / 100,
        analytics: {
          totalVisits,
          uniqueVisitors,
          returningVisitors,
          physicalVisits,
          remoteVisits,
          productViews,
          shopViews,
          searches,
          favoritesAdded,
          cartsAdded,
          transactionsInitiated,
          transactionsCompleted: Math.max(transactionsCompleted, completedOrders.length),
        },
        topShops,
        topProducts,
      };
    });

    // If single location detailed analytics requested
    if (detailSlug) {
      const target = enriched.find(
        (l) => l.slug === detailSlug || l.id === detailSlug
      );
      if (!target) {
        return NextResponse.json({ error: "Location not found" }, { status: 404 });
      }

      const locActs = allActivities.filter((a) => a.locationSlug === target.slug);

      // Most active days of week & hours
      const byDay = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => ({
        day,
        count: 0,
      }));
      const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
      const categoryCounts = new Map<string, number>();
      const searchCounts = new Map<string, number>();
      const dailyTrendMap = new Map<
        string,
        { date: string; physical: number; remote: number; engagements: number }
      >();

      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400_000);
        const key = d.toISOString().slice(0, 10);
        dailyTrendMap.set(key, {
          date: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
          physical: 0,
          remote: 0,
          engagements: 0,
        });
      }

      for (const act of locActs) {
        const dt = new Date(act.timestamp);
        byDay[dt.getDay()].count += 1;
        byHour[dt.getHours()].count += 1;
        if (act.category) {
          categoryCounts.set(act.category, (categoryCounts.get(act.category) || 0) + 1);
        }
        if (act.searchQuery) {
          const q = act.searchQuery.toLowerCase();
          searchCounts.set(q, (searchCounts.get(q) || 0) + 1);
        }
        const dayKey = dt.toISOString().slice(0, 10);
        const bucket = dailyTrendMap.get(dayKey);
        if (bucket) {
          bucket.engagements += 1;
          if (act.activityType === "location_visit") {
            if (act.presenceType === "physical_permitted") bucket.physical += 1;
            else bucket.remote += 1;
          }
        }
      }

      // Include SearchHistory scoped to this location
      const histSearches = await SearchHistory.find({ locationId: target.slug })
        .sort({ timestamp: -1 })
        .limit(200)
        .lean();
      for (const s of histSearches) {
        const q = s.query.toLowerCase();
        searchCounts.set(q, (searchCounts.get(q) || 0) + 1);
      }

      const topSearches = Array.from(searchCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([query, count]) => ({ query, count }));

      const topCategories = Array.from(categoryCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([category, count]) => ({ category, count }));

      return NextResponse.json({
        location: target,
        detail: {
          byDay,
          byHour,
          dailyTrend: Array.from(dailyTrendMap.values()),
          topSearches,
          topCategories,
        },
      });
    }

    const filtered = enriched.filter((l) => {
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      if (categoryFilter !== "all" && l.category !== categoryFilter) return false;
      if (search) {
        const hay = `${l.name} ${l.slug} ${l.category} ${l.hierarchy?.province || ""} ${l.hierarchy?.district || ""} ${l.hierarchy?.town || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-locations-report-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Location",
          "Slug",
          "Category",
          "Province",
          "District",
          "Town",
          "Status",
          "Registered Users",
          "Active Users",
          "Physical Visits",
          "Remote Visits",
          "Unique Visitors",
          "Returning Visitors",
          "Shops",
          "Products",
          "Transactions",
          "Revenue (ZMW)",
        ],
        filtered.map((l) => [
          l.name,
          l.slug,
          l.category,
          l.hierarchy?.province || "",
          l.hierarchy?.district || "",
          l.hierarchy?.town || "",
          l.status,
          l.registeredUsers,
          l.activeUsers,
          l.analytics.physicalVisits,
          l.analytics.remoteVisits,
          l.analytics.uniqueVisitors,
          l.analytics.returningVisitors,
          l.shopCount,
          l.productCount,
          l.transactionCount,
          l.revenue,
        ])
      );
    }

    const provinces = new Set(enriched.map((l) => l.hierarchy?.province).filter(Boolean));
    const districts = new Set(enriched.map((l) => l.hierarchy?.district).filter(Boolean));
    const towns = new Set(enriched.map((l) => l.hierarchy?.town).filter(Boolean));

    return NextResponse.json({
      summary: {
        totalLocations: enriched.length,
        activeLocations: enriched.filter((l) => l.status === "active").length,
        comingSoonLocations: enriched.filter((l) => l.status === "coming_soon").length,
        inactiveLocations: enriched.filter((l) => l.status === "inactive").length,
        totalProvinces: provinces.size,
        totalDistricts: districts.size,
        totalTowns: towns.size,
        totalPhysicalVisits: enriched.reduce((s, l) => s + l.analytics.physicalVisits, 0),
        totalRemoteVisits: enriched.reduce((s, l) => s + l.analytics.remoteVisits, 0),
      },
      locations: filtered,
    });
  } catch (error) {
    console.error("Admin locations GET error:", error);
    return NextResponse.json({ error: "Failed to load locations" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "locations:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const slug = slugify(body.slug || name);
    const description = typeof body.description === "string" ? body.description.trim() : "";

    if (!name || !slug || !description) {
      return NextResponse.json(
        { error: "Name, slug, and description are required" },
        { status: 400 }
      );
    }

    const existing = await Location.findOne({ slug }).lean();
    if (existing) {
      return NextResponse.json({ error: "A location with this slug already exists" }, { status: 409 });
    }

    const created = await Location.create({
      name,
      slug,
      description,
      category: body.category || "University",
      locationType: body.locationType || "campus",
      hierarchy: {
        country: body.hierarchy?.country || "Zambia",
        province: body.hierarchy?.province || "",
        district: body.hierarchy?.district || "",
        town: body.hierarchy?.town || "",
        area: body.hierarchy?.area || "",
      },
      status: body.status || "active",
      launchedAt: body.status === "active" ? new Date() : body.launchedAt ? new Date(body.launchedAt) : undefined,
      boundaries: {
        radiusKm: Number(body.boundaries?.radiusKm) || 3.5,
        boundsLabel: body.boundaries?.boundsLabel || "",
      },
      specialties: Array.isArray(body.specialties) ? body.specialties : [],
      hours: body.hours || "",
      contact: body.contact || "",
      coordinates: {
        lat: Number(body.coordinates?.lat) || -12.8056,
        lng: Number(body.coordinates?.lng) || 28.2397,
      },
    });

    invalidateCache("loc:");

    await logAdminAction({
      admin: auth.admin,
      action: "location.create",
      targetType: "location",
      targetId: created._id.toString(),
      targetLabel: created.name,
      details: { slug: created.slug, status: created.status, category: created.category },
    });

    return NextResponse.json({ success: true, id: created._id.toString() }, { status: 201 });
  } catch (error) {
    console.error("Admin locations POST error:", error);
    return NextResponse.json({ error: "Failed to create location" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "locations:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const { locationId } = body;

    if (!locationId) {
      return NextResponse.json({ error: "locationId is required" }, { status: 400 });
    }

    const loc = await Location.findById(locationId);
    if (!loc) {
      return NextResponse.json({ error: "Location not found" }, { status: 404 });
    }

    if (typeof body.name === "string" && body.name.trim()) loc.name = body.name.trim();
    if (typeof body.description === "string" && body.description.trim()) loc.description = body.description.trim();
    if (body.category) loc.category = body.category;
    if (body.locationType) loc.locationType = body.locationType;
    if (body.hierarchy) {
      loc.hierarchy = {
        country: body.hierarchy.country || loc.hierarchy?.country || "Zambia",
        province: body.hierarchy.province ?? loc.hierarchy?.province,
        district: body.hierarchy.district ?? loc.hierarchy?.district,
        town: body.hierarchy.town ?? loc.hierarchy?.town,
        area: body.hierarchy.area ?? loc.hierarchy?.area,
      };
    }
    if (body.boundaries) {
      loc.boundaries = {
        ...loc.boundaries,
        radiusKm: body.boundaries.radiusKm !== undefined ? Number(body.boundaries.radiusKm) : loc.boundaries?.radiusKm,
        boundsLabel: body.boundaries.boundsLabel ?? loc.boundaries?.boundsLabel,
      };
    }
    if (body.coordinates && body.coordinates.lat !== undefined && body.coordinates.lng !== undefined) {
      loc.coordinates = {
        lat: Number(body.coordinates.lat),
        lng: Number(body.coordinates.lng),
      };
    }
    if (body.status && ["active", "coming_soon", "inactive"].includes(body.status)) {
      loc.status = body.status;
      if (body.status === "active" && !loc.launchedAt) {
        loc.launchedAt = new Date();
      }
    }
    if (typeof body.hours === "string") loc.hours = body.hours;
    if (typeof body.contact === "string") loc.contact = body.contact;
    if (Array.isArray(body.specialties)) loc.specialties = body.specialties;

    await loc.save();
    invalidateCache("loc:");

    await logAdminAction({
      admin: auth.admin,
      action: "location.update",
      targetType: "location",
      targetId: loc._id.toString(),
      targetLabel: loc.name,
      details: { status: loc.status },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Admin locations PUT error:", error);
    return NextResponse.json({ error: "Failed to update location" }, { status: 500 });
  }
}
