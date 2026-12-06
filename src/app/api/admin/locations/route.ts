import { NextRequest, NextResponse } from "next/server";
import { LocationStatus, LocationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { csvNextResponse } from "@/lib/csvExport";
import { invalidateCache } from "@/lib/cache";
// import { ensureCbuLaunchLocation } from "@/lib/locationLaunch";

const NODE_TYPES = {
  province: LocationType.Province,
  cluster: LocationType.Cluster,
  location: LocationType.Area,
} as const;
const STATUSES: Record<string, LocationStatus> = {
  active: LocationStatus.Active,
  coming_soon: LocationStatus.ComingSoon,
  inactive: LocationStatus.Inactive,
};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isNodeType(value: unknown): value is keyof typeof NODE_TYPES {
  return typeof value === "string" && Object.hasOwn(NODE_TYPES, value);
}

function slugify(input: string): string {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function record(value: Prisma.JsonValue | null): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function jsonInput(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function locationStatus(value: LocationStatus) {
  return value === LocationStatus.ComingSoon ? "coming_soon" : value.toLowerCase();
}

function nodeHierarchy(province: string, cluster: string, location: string) {
  return jsonInput({ country: "Zambia", province, cluster, location });
}

function validCoordinates(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const coordinates = value as { lat?: unknown; lng?: unknown };
  if (typeof coordinates.lat !== "number" || typeof coordinates.lng !== "number") return null;
  if (!Number.isFinite(coordinates.lat) || !Number.isFinite(coordinates.lng)) return null;
  if (coordinates.lat < -90 || coordinates.lat > 90 || coordinates.lng < -180 || coordinates.lng > 180) return null;
  return { lat: coordinates.lat, lng: coordinates.lng };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "locations:read");
    if (auth.response) return auth.response;
    // await ensureCbuLaunchLocation();

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const statusFilter = searchParams.get("status") || "all";
    const detailSlug = searchParams.get("slug");
    const format = searchParams.get("format");
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [locations, allShops, allUsers, allOrders, allActivities, topProductsRaw] = await Promise.all([
      prisma.location.findMany({ orderBy: [{ createdAt: "asc" }, { name: "asc" }] }),
      prisma.shop.findMany({ select: { id: true, name: true, locationId: true, status: true, totalViews: true, totalSales: true, totalRevenue: true, rating: true } }),
      prisma.user.findMany({ select: { location: true, lastActiveAt: true, createdAt: true } }),
      prisma.order.findMany({ select: { shopId: true, total: true, status: true, locationId: true, locationSlug: true, createdAt: true } }),
      prisma.locationActivity.findMany({ orderBy: { timestamp: "desc" }, take: 5000 }),
      prisma.product.findMany({ orderBy: [{ views: "desc" }, { soldCount: "desc" }], take: 400, select: { id: true, name: true, category: true, price: true, views: true, soldCount: true, shopId: true } }),
    ]);
    const locationById = new Map(locations.map((location) => [location.id, location]));
    const hierarchyFor = (location: (typeof locations)[number]) => {
      const legacy = record(location.hierarchy);
      const parent = location.parentLocationId ? locationById.get(location.parentLocationId) : undefined;
      const grandparent = parent?.parentLocationId ? locationById.get(parent.parentLocationId) : undefined;
      const province = location.locationType === LocationType.Province
        ? location.name
        : location.locationType === LocationType.Cluster
          ? parent?.name
          : grandparent?.name;
      const cluster = location.locationType === LocationType.Cluster ? location.name : parent?.name;
      return {
        country: "Zambia",
        province: province || legacy.province || location.province || "",
        cluster: cluster || legacy.cluster || location.cluster || "",
        location: location.locationType === LocationType.Area ? location.name : "",
      };
    };
    const shopCounts = await prisma.product.groupBy({ by: ["shopId"], _count: { _all: true } });
    const productCountByShop = new Map(shopCounts.map((row) => [row.shopId, row._count._all]));
    const enriched = locations.map((loc) => {
      const slug = loc.slug.toLowerCase();
      const hierarchy = hierarchyFor(loc);
      const locKeys = new Set([slug, loc.id.toLowerCase(), loc.name.toLowerCase()]);
      const locShops = allShops.filter((shop) => shop.locationId === loc.id);
      const locShopIds = new Set(locShops.map((shop) => shop.id));
      const locProductsCount = locShops.reduce((sum, shop) => sum + (productCountByShop.get(shop.id) || 0), 0);
      const locUsers = allUsers.filter((user) => {
        const userLocation = (user.location || "").toLowerCase();
        return userLocation && (locKeys.has(userLocation) || userLocation.includes(slug));
      });
      const activeUsers = locUsers.filter((user) => user.lastActiveAt && user.lastActiveAt >= sevenDaysAgo).length;
      const locOrders = allOrders.filter((order) => order.locationId === loc.id || order.locationSlug?.toLowerCase() === slug || locShopIds.has(order.shopId));
      const completedOrders = locOrders.filter((order) => order.status === "Completed" || order.status === "Delivered");
      const revenue = completedOrders.reduce((sum, order) => sum + Number(order.total), 0);
      const activities = allActivities.filter((activity) => activity.locationSlug === slug);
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
      for (const activity of activities) {
        visitorCounts.set(activity.visitorKey, (visitorCounts.get(activity.visitorKey) || 0) + 1);
        const activityType = activity.activityType.toLowerCase();
        if (activityType === "locationvisit") {
          if (activity.presenceType === "PhysicalPermitted") physicalVisits += 1;
          else remoteVisits += 1;
        } else if (activityType === "productview") productViews += 1;
        else if (activityType === "shopview") shopViews += 1;
        else if (activityType === "search") searches += 1;
        else if (activityType === "favoriteadd") favoritesAdded += 1;
        else if (activityType === "cartadd") cartsAdded += 1;
        else if (activityType === "checkoutstart") transactionsInitiated += 1;
        else if (activityType === "ordercompleted") transactionsCompleted += 1;
      }
      const uniqueVisitors = visitorCounts.size;
      const returningVisitors = [...visitorCounts.values()].filter((count) => count > 1).length;
      const topShops = [...locShops]
        .sort((a, b) => b.totalViews + b.totalSales * 10 - (a.totalViews + a.totalSales * 10))
        .slice(0, 5)
        .map((shop) => ({
          id: shop.id,
          name: shop.name,
          status: shop.status.toLowerCase(),
          views: shop.totalViews,
          sales: shop.totalSales,
          revenue: Number(shop.totalRevenue),
        }));
      const topProducts = topProductsRaw
        .filter((product) => locShopIds.has(product.shopId))
        .slice(0, 5)
        .map((product) => ({
          id: product.id,
          name: product.name,
          price: Number(product.price),
          views: product.views,
          soldCount: product.soldCount,
        }));
      return {
        id: loc.id,
        name: loc.name,
        slug: loc.slug,
        description: loc.description || "",
        locationType: loc.locationType.toLowerCase(),
        parentLocationId: loc.parentLocationId,
        hierarchy: Object.keys(hierarchy).length ? hierarchy : { province: "", cluster: "" },
        status: locationStatus(loc.status),
        launchedAt: loc.launchedAt || loc.createdAt,
        boundaries: loc.boundaries,
        specialties: loc.specialties,
        hours: loc.hours,
        contact: loc.contact,
        coordinates: loc.latitude === null || loc.longitude === null ? { lat: -15.4167, lng: 28.2833 } : { lat: loc.latitude, lng: loc.longitude },
        registeredUsers: locUsers.length,
        activeUsers: Math.max(activeUsers, uniqueVisitors),
        shopCount: locShops.length,
        productCount: locProductsCount,
        transactionCount: locOrders.length,
        completedTransactions: completedOrders.length,
        revenue: Math.round(revenue * 100) / 100,
        analytics: {
          totalVisits: physicalVisits + remoteVisits,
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

    if (detailSlug) {
      const target = enriched.find((location) => location.slug === detailSlug || location.id === detailSlug);
      if (!target) return NextResponse.json({ error: "Location not found" }, { status: 404 });
      const locActs = allActivities.filter((activity) => activity.locationSlug === target.slug);
      const byDay = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => ({ day, count: 0 }));
      const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
      const categoryCounts = new Map<string, number>();
      const searchCounts = new Map<string, number>();
      const dailyTrendMap = new Map<string, { date: string; physical: number; remote: number; engagements: number }>();
      for (let index = 13; index >= 0; index -= 1) {
        const date = new Date(Date.now() - index * 86_400_000);
        dailyTrendMap.set(date.toISOString().slice(0, 10), {
          date: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), physical: 0, remote: 0, engagements: 0,
        });
      }
      for (const activity of locActs) {
        const date = activity.timestamp;
        byDay[date.getDay()].count += 1;
        byHour[date.getHours()].count += 1;
        if (activity.category) categoryCounts.set(activity.category, (categoryCounts.get(activity.category) || 0) + 1);
        if (activity.searchQuery) {
          const query = activity.searchQuery.toLowerCase();
          searchCounts.set(query, (searchCounts.get(query) || 0) + 1);
        }
        const bucket = dailyTrendMap.get(date.toISOString().slice(0, 10));
        if (bucket) {
          bucket.engagements += 1;
          if (activity.activityType === "LocationVisit") {
            if (activity.presenceType === "PhysicalPermitted") bucket.physical += 1;
            else bucket.remote += 1;
          }
        }
      }
      const targetLocation = locations.find((location) => location.id === target.id);
      const searchHistory = targetLocation
        ? await prisma.searchHistory.findMany({ where: { locationId: targetLocation.id }, orderBy: { timestamp: "desc" }, take: 200, select: { query: true } })
        : [];
      for (const row of searchHistory) {
        const query = row.query.toLowerCase();
        searchCounts.set(query, (searchCounts.get(query) || 0) + 1);
      }
      return NextResponse.json({
        location: target,
        detail: {
          byDay,
          byHour,
          dailyTrend: [...dailyTrendMap.values()],
          topSearches: [...searchCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([query, count]) => ({ query, count })),
          topCategories: [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([category, count]) => ({ category, count })),
        },
      });
    }

    const matches = enriched.filter((location) => {
      if (statusFilter !== "all" && location.status !== statusFilter) return false;
      if (search) {
        const hierarchy = location.hierarchy as Record<string, string>;
        const haystack = `${location.name} ${location.slug} ${hierarchy.province || ""} ${hierarchy.cluster || ""} ${hierarchy.location || ""}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
    const visibleIds = new Set(matches.map((location) => location.id));
    for (const location of matches) {
      let parentId = location.parentLocationId;
      while (parentId) {
        visibleIds.add(parentId);
        parentId = locationById.get(parentId)?.parentLocationId || null;
      }
    }
    const filtered = enriched.filter((location) => visibleIds.has(location.id));
    if (format === "csv") {
      return csvNextResponse(
        `pakalale-locations-report-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Location", "Slug", "Province", "Cluster", "Location", "Status", "Registered Users", "Active Users", "Physical Visits", "Remote Visits", "Unique Visitors", "Returning Visitors", "Shops", "Products", "Transactions", "Revenue (ZMW)"],
        filtered.map((location) => {
          const hierarchy = location.hierarchy as Record<string, string>;
          return [location.name, location.slug, hierarchy.province || "", hierarchy.cluster || "", hierarchy.location || "", location.status, location.registeredUsers, location.activeUsers, location.analytics.physicalVisits, location.analytics.remoteVisits, location.analytics.uniqueVisitors, location.analytics.returningVisitors, location.shopCount, location.productCount, location.transactionCount, location.revenue];
        })
      );
    }

    const marketLocations = enriched.filter((location) => location.locationType === "area");
    return NextResponse.json({
      summary: {
        totalLocations: marketLocations.length,
        activeLocations: marketLocations.filter((location) => location.status === "active").length,
        comingSoonLocations: marketLocations.filter((location) => location.status === "coming_soon").length,
        inactiveLocations: marketLocations.filter((location) => location.status === "inactive").length,
        totalProvinces: enriched.filter((location) => location.locationType === "province").length,
        totalClusters: enriched.filter((location) => location.locationType === "cluster").length,
        totalLocationsByCluster: marketLocations.length,
        totalPhysicalVisits: enriched.reduce((sum, location) => sum + location.analytics.physicalVisits, 0),
        totalRemoteVisits: enriched.reduce((sum, location) => sum + location.analytics.remoteVisits, 0),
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
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const slug = slugify(typeof body.slug === "string" ? body.slug : name);
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const nodeType = body.nodeType;
    if (!name || !slug || !isNodeType(nodeType) || (nodeType === "location" && !description)) {
      return NextResponse.json({ error: "Name, node type, and a location description are required" }, { status: 400 });
    }
    const status = STATUSES[body.status] || LocationStatus.Active;
    const coordinates = validCoordinates(body.coordinates);
    const parentId = nodeType === "province" ? null : typeof body.parentId === "string" ? body.parentId : "";
    if (nodeType !== "province" && (!parentId || !UUID_PATTERN.test(parentId))) {
      return NextResponse.json({ error: "Choose the parent in the hierarchy" }, { status: 400 });
    }
    const parent = parentId
      ? await prisma.location.findUnique({ where: { id: parentId }, include: { parent: { include: { parent: true } } } })
      : null;
    const expectedParentType = nodeType === "cluster" ? LocationType.Province : LocationType.Cluster;
    if (parentId && (!parent || parent.locationType !== expectedParentType)) {
      return NextResponse.json({ error: nodeType === "cluster" ? "Choose a province for this cluster" : "Choose a cluster for this location" }, { status: 400 });
    }
    const province = nodeType === "province" ? name : nodeType === "cluster" ? parent!.name : parent!.parent?.name || "";
    const cluster = nodeType === "cluster" ? name : nodeType === "location" ? parent!.name : "";
    const created = await prisma.location.create({
      data: {
        name,
        slug,
        description,
        locationType: NODE_TYPES[nodeType],
        parentLocationId: parentId,
        province,
        cluster,
        hierarchy: nodeHierarchy(province, cluster, nodeType === "location" ? name : ""),
        status,
        launchedAt: status === LocationStatus.Active ? new Date() : body.launchedAt ? new Date(body.launchedAt) : undefined,
        boundaries: jsonInput({ radiusKm: Number(body.radiusKm) || 3.5, boundsLabel: typeof body.boundsLabel === "string" ? body.boundsLabel : "" }),
        specialties: Array.isArray(body.specialties) ? body.specialties.filter((value: unknown): value is string => typeof value === "string") : [],
        hours: typeof body.hours === "string" ? body.hours : "",
        contact: typeof body.contact === "string" ? body.contact : "",
        ...(coordinates ? { latitude: coordinates.lat, longitude: coordinates.lng } : {}),
      },
    });
    invalidateCache("loc:");
    await logAdminAction({
      admin: auth.admin,
      action: "location.create",
      targetType: "location",
      targetId: created.id,
      targetLabel: created.name,
      details: { slug: created.slug, nodeType, parentLocationId: parentId, status: locationStatus(created.status) },
    });
    return NextResponse.json({ success: true, id: created.id }, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ error: "A location with this slug already exists" }, { status: 409 });
    }
    console.error("Admin locations POST error:", error);
    return NextResponse.json({ error: "Failed to create location" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "locations:write");
    if (auth.response) return auth.response;
    const body = await request.json();
    const locationId = typeof body.locationId === "string" ? body.locationId : "";
    if (!locationId || !UUID_PATTERN.test(locationId)) {
      return NextResponse.json({ error: "locationId is required" }, { status: 400 });
    }
    const current = await prisma.location.findUnique({
      where: { id: locationId },
      include: { parent: { include: { parent: true } } },
    });
    if (!current) return NextResponse.json({ error: "Location not found" }, { status: 404 });
    const nodeType = current.locationType === LocationType.Province
      ? "province"
      : current.locationType === LocationType.Cluster
        ? "cluster"
        : current.locationType === LocationType.Area
          ? "location"
          : null;
    if (!nodeType) return NextResponse.json({ error: "This location uses an unsupported hierarchy type" }, { status: 409 });
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : current.name;
    const parentId = nodeType === "province"
      ? null
      : typeof body.parentId === "string"
        ? body.parentId
        : current.parentLocationId;
    if (nodeType !== "province" && !parentId) {
      return NextResponse.json({ error: "Choose the parent in the hierarchy" }, { status: 400 });
    }
    const parent = parentId
      ? await prisma.location.findUnique({ where: { id: parentId }, include: { parent: { include: { parent: true } } } })
      : null;
    const expectedParentType = nodeType === "cluster" ? LocationType.Province : LocationType.Cluster;
    if (parentId && (!parent || parent.locationType !== expectedParentType || parent.id === current.id)) {
      return NextResponse.json({ error: nodeType === "cluster" ? "Choose a province for this cluster" : "Choose a cluster for this location" }, { status: 400 });
    }
    const province = nodeType === "province" ? name : nodeType === "cluster" ? parent!.name : parent!.parent?.name || "";
    const cluster = nodeType === "cluster" ? name : nodeType === "location" ? parent!.name : "";
    const data: Prisma.LocationUncheckedUpdateInput = {
      name,
      parentLocationId: parentId,
      province,
      cluster,
      hierarchy: nodeHierarchy(province, cluster, nodeType === "location" ? name : ""),
    };
    if (typeof body.description === "string") data.description = body.description.trim();
    if (typeof body.radiusKm === "number" || typeof body.boundsLabel === "string") {
      const prior = current.boundaries && typeof current.boundaries === "object" && !Array.isArray(current.boundaries) ? current.boundaries as Record<string, unknown> : {};
      data.boundaries = jsonInput({
        ...prior,
        radiusKm: body.radiusKm !== undefined ? Number(body.radiusKm) : prior.radiusKm,
        boundsLabel: body.boundsLabel ?? prior.boundsLabel,
      });
    }
    if (body.coordinates !== undefined) {
      const coordinates = validCoordinates(body.coordinates);
      if (!coordinates) return NextResponse.json({ error: "Enter valid latitude and longitude coordinates" }, { status: 400 });
      data.latitude = coordinates.lat;
      data.longitude = coordinates.lng;
    }
    if (body.status && STATUSES[body.status]) {
      data.status = STATUSES[body.status];
      if (data.status === LocationStatus.Active && !current.launchedAt) data.launchedAt = new Date();
    }
    if (typeof body.hours === "string") data.hours = body.hours;
    if (typeof body.contact === "string") data.contact = body.contact;
    if (Array.isArray(body.specialties)) data.specialties = body.specialties.filter((value: unknown): value is string => typeof value === "string");
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.location.update({ where: { id: current.id }, data });
      if (nodeType !== "location") {
        const childType = nodeType === "province" ? LocationType.Cluster : LocationType.Area;
        const children = await tx.location.findMany({
          where: { parentLocationId: current.id, locationType: childType },
        });
        for (const child of children) {
          const childProvince = nodeType === "province" ? name : province;
          const childCluster = nodeType === "cluster" ? name : child.name;
          await tx.location.update({
            where: { id: child.id },
            data: {
              province: childProvince,
              cluster: childCluster,
              hierarchy: nodeHierarchy(childProvince, childCluster, childType === LocationType.Area ? child.name : ""),
            },
          });
          if (nodeType === "province") {
            const areas = await tx.location.findMany({ where: { parentLocationId: child.id, locationType: LocationType.Area } });
            for (const area of areas) {
              await tx.location.update({
                where: { id: area.id },
                data: {
                  province: name,
                  cluster: child.name,
                  hierarchy: nodeHierarchy(name, child.name, area.name),
                },
              });
            }
          }
        }
      }
      return saved;
    });
    invalidateCache("loc:");
    await logAdminAction({
      admin: auth.admin,
      action: "location.update",
      targetType: "location",
      targetId: updated.id,
      targetLabel: updated.name,
      details: { status: locationStatus(updated.status) },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Admin locations PUT error:", error);
    return NextResponse.json({ error: "Failed to update location" }, { status: 500 });
  }
}