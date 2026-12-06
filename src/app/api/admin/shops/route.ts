import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import { csvNextResponse } from "@/lib/csvExport";
import { createNotification } from "@/lib/notifications";
import User from "@/models/User";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import { invalidateCache } from "@/lib/cache";

function toStr(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null && "_id" in val) {
    return String((val as { _id: unknown })._id);
  }
  return String(val);
}

// GET — list shops with filters & verification summary
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "shops:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);

    const status = searchParams.get("status"); // "pending" | "verified" | "rejected" | "suspended" | "all" | null
    const search = (searchParams.get("search") || "").trim();
    const format = searchParams.get("format");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const query: Record<string, unknown> = {};
    if (status && status !== "all") query.status = status;

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchingOwners = await User.find({
        $or: [
          { firstName: { $regex: escaped, $options: "i" } },
          { lastName: { $regex: escaped, $options: "i" } },
          { email: { $regex: escaped, $options: "i" } },
        ],
      })
        .select("_id")
        .lean();
      const matchingOwnerIds = matchingOwners.map((o) => o._id);

      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { locationId: { $regex: escaped, $options: "i" } },
        { "contact.email": { $regex: escaped, $options: "i" } },
        { "contact.phone": { $regex: escaped, $options: "i" } },
        ...(matchingOwnerIds.length ? [{ ownerId: { $in: matchingOwnerIds } }] : []),
      ];
    }

    const shopsQuery = Shop.find(query).sort({ createdAt: -1 });
    if (format !== "csv") {
      shopsQuery.skip((page - 1) * limit).limit(limit);
    }
    shopsQuery.select(
      "name description ownerId locationId physicalAddress businessRegistrationNumber status contact coverImage profileImage specialties rating totalReviews totalSales totalRevenue verificationDocuments verificationNotes infoRequestMessage infoRequestedAt rejectedReason suspendedReason suspendedAt verifiedAt verificationHistory createdAt updatedAt"
    );

    const [statusCounts, total, shops] = await Promise.all([
      Shop.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Shop.countDocuments(query),
      shopsQuery.lean(),
    ]);

    const statusCountMap = new Map(
      statusCounts.map((entry) => [String(entry._id), entry.count])
    );
    const totalAll = statusCounts.reduce((sum, entry) => sum + entry.count, 0);
    const verifiedCount = statusCountMap.get("verified") || 0;
    const pendingCount = statusCountMap.get("pending") || 0;
    const rejectedCount = statusCountMap.get("rejected") || 0;
    const suspendedCount = statusCountMap.get("suspended") || 0;

    // Batch fetch owners
    const ownerIds = [...new Set(shops.map((s) => toStr(s.ownerId)).filter(Boolean))];
    const shopIds = shops.map((s) => s._id);
    const [owners, productCounts] = await Promise.all([
      ownerIds.length > 0
        ? User.find({ _id: { $in: ownerIds } })
            .select("firstName lastName email avatar phone")
            .lean()
        : Promise.resolve([]),
      shopIds.length > 0
        ? Product.aggregate([
            { $match: { shopId: { $in: shopIds } } },
            { $group: { _id: "$shopId", count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
    ]);
    const ownerMap = new Map<string, Record<string, unknown>>();
    owners.forEach((o) => ownerMap.set(toStr(o._id), o as unknown as Record<string, unknown>));

    // Batch count products
    const countMap = new Map<string, number>();
    productCounts.forEach((pc) => countMap.set(toStr(pc._id), pc.count));

    const mapped = shops.map((shop) => {
      const owner = ownerMap.get(toStr(shop.ownerId));
      return {
        id: shop._id.toString(),
        name: shop.name,
        description: shop.description,
        ownerId: toStr(shop.ownerId),
        ownerName: owner ? `${owner.firstName} ${owner.lastName}`.trim() : "Unknown",
        ownerEmail: (owner?.email as string) || shop.contact?.email || "",
        ownerPhone: (owner?.phone as string) || shop.contact?.phone || "",
        contact: shop.contact || { phone: "", email: "" },
        locationId: shop.locationId || "",
        physicalAddress: shop.physicalAddress || "",
        businessRegistrationNumber: shop.businessRegistrationNumber || "",
        status: shop.status,
        profileImage: shop.profileImage || "",
        coverImage: shop.coverImage || "",
        specialties: shop.specialties || [],
        rating: shop.rating || 0,
        totalReviews: shop.totalReviews || 0,
        totalSales: shop.totalSales || 0,
        totalRevenue: shop.totalRevenue || 0,
        productCount: countMap.get(shop._id.toString()) || 0,
        verificationDocuments: shop.verificationDocuments,
        verificationNotes: shop.verificationNotes,
        infoRequestMessage: shop.infoRequestMessage,
        infoRequestedAt: shop.infoRequestedAt,
        rejectedReason: shop.rejectedReason,
        suspendedReason: shop.suspendedReason,
        suspendedAt: shop.suspendedAt,
        verifiedAt: shop.verifiedAt,
        verificationHistory: shop.verificationHistory || [],
        createdAt: shop.createdAt,
        updatedAt: shop.updatedAt,
      };
    });

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-shops-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Shop ID",
          "Name",
          "Owner",
          "Owner Email",
          "Phone",
          "Location",
          "Physical Address",
          "Reg Number",
          "Status",
          "Products",
          "Sales",
          "Revenue (ZMW)",
          "Submitted At",
        ],
        mapped.map((s) => [
          s.id,
          s.name,
          s.ownerName,
          s.ownerEmail,
          s.ownerPhone,
          s.locationId,
          s.physicalAddress,
          s.businessRegistrationNumber,
          s.status,
          s.productCount,
          s.totalSales,
          s.totalRevenue,
          new Date(s.createdAt).toISOString(),
        ])
      );
    }

    return NextResponse.json({
      summary: {
        totalShops: totalAll,
        verifiedShops: verifiedCount,
        pendingShops: pendingCount,
        rejectedShops: rejectedCount,
        suspendedShops: suspendedCount,
      },
      shops: mapped,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("Admin shops GET error:", error);
    return NextResponse.json({ error: "Failed to fetch shops" }, { status: 500 });
  }
}

// PUT — verify, reject, request info, suspend, reinstate, or update documents
export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "shops:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const { shopId, action, reason, notes } = body;

    if (!shopId || !action) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return NextResponse.json({ error: "Shop not found" }, { status: 404 });
    }

    const adminName = `${auth.admin.firstName} ${auth.admin.lastName}`.trim() || auth.admin.email;
    const historyEntry = (
      histAction: "verified" | "rejected" | "info_requested" | "suspended" | "reinstated",
      note?: string
    ) => ({
      action: histAction,
      note,
      adminId: new mongoose.Types.ObjectId(auth.admin.id),
      adminName,
      timestamp: new Date(),
    });

    if (action === "verify") {
      shop.status = "verified";
      shop.verifiedAt = new Date();
      shop.rejectedReason = undefined;
      shop.suspendedReason = undefined;
      shop.suspendedAt = undefined;
      if (notes) shop.verificationNotes = notes;
      shop.verificationHistory = [...(shop.verificationHistory || []), historyEntry("verified", notes)];
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      await createNotification({
        userId: shop.ownerId.toString(),
        type: "shop",
        title: "Shop Verified",
        message: `Congratulations! ${shop.name} has been verified and is now live on Pakalale Marketplace.`,
        actionUrl: "/shop/settings",
        relatedId: shop._id.toString(),
      }).catch(() => {});

      await logAdminAction({
        admin: auth.admin,
        action: "shop.verify",
        targetType: "shop",
        targetId: shopId,
        targetLabel: shop.name,
        details: { notes },
      });

      return NextResponse.json({ success: true, status: "verified" });
    }

    if (action === "reject") {
      const rejectReason = reason || "Documents did not meet requirements";
      shop.status = "rejected";
      shop.rejectedReason = rejectReason;
      if (notes) shop.verificationNotes = notes;
      shop.verificationHistory = [
        ...(shop.verificationHistory || []),
        historyEntry("rejected", rejectReason),
      ];
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      await createNotification({
        userId: shop.ownerId.toString(),
        type: "shop",
        title: "Shop Verification Update",
        message: `Your verification application for ${shop.name} was rejected: ${rejectReason}`,
        actionUrl: "/shop/settings",
        relatedId: shop._id.toString(),
      }).catch(() => {});

      await logAdminAction({
        admin: auth.admin,
        action: "shop.reject",
        targetType: "shop",
        targetId: shopId,
        targetLabel: shop.name,
        details: { reason: rejectReason },
      });

      return NextResponse.json({ success: true, status: "rejected" });
    }

    if (action === "requestInfo") {
      const message = reason || notes || "Please upload clearer business registration and ID documents.";
      shop.infoRequestMessage = message;
      shop.infoRequestedAt = new Date();
      shop.verificationNotes = message;
      shop.verificationHistory = [
        ...(shop.verificationHistory || []),
        historyEntry("info_requested", message),
      ];
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      await createNotification({
        userId: shop.ownerId.toString(),
        type: "shop",
        title: "Additional Verification Info Requested",
        message: `Admin requested more information for ${shop.name}: ${message}`,
        actionUrl: "/shop/settings",
        relatedId: shop._id.toString(),
      }).catch(() => {});

      await logAdminAction({
        admin: auth.admin,
        action: "shop.request_info",
        targetType: "shop",
        targetId: shopId,
        targetLabel: shop.name,
        details: { message },
      });

      return NextResponse.json({ success: true });
    }

    if (action === "suspend") {
      const suspendReason = reason || "Suspended by platform administration";
      shop.status = "suspended";
      shop.suspendedAt = new Date();
      shop.suspendedReason = suspendReason;
      shop.verificationHistory = [
        ...(shop.verificationHistory || []),
        historyEntry("suspended", suspendReason),
      ];
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      await createNotification({
        userId: shop.ownerId.toString(),
        type: "shop",
        title: "Shop Suspended",
        message: `${shop.name} has been suspended: ${suspendReason}`,
        actionUrl: "/shop/settings",
        relatedId: shop._id.toString(),
      }).catch(() => {});

      await logAdminAction({
        admin: auth.admin,
        action: "shop.suspend",
        targetType: "shop",
        targetId: shopId,
        targetLabel: shop.name,
        details: { reason: suspendReason },
      });

      return NextResponse.json({ success: true, status: "suspended" });
    }

    if (action === "reinstate") {
      shop.status = "verified";
      shop.suspendedAt = undefined;
      shop.suspendedReason = undefined;
      if (!shop.verifiedAt) shop.verifiedAt = new Date();
      shop.verificationHistory = [
        ...(shop.verificationHistory || []),
        historyEntry("reinstated", notes || "Shop reinstated by administrator"),
      ];
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      await createNotification({
        userId: shop.ownerId.toString(),
        type: "shop",
        title: "Shop Reinstated",
        message: `${shop.name} has been reinstated and is active on Pakalale Marketplace.`,
        actionUrl: "/shop/settings",
        relatedId: shop._id.toString(),
      }).catch(() => {});

      await logAdminAction({
        admin: auth.admin,
        action: "shop.reinstate",
        targetType: "shop",
        targetId: shopId,
        targetLabel: shop.name,
        details: { notes },
      });

      return NextResponse.json({ success: true, status: "verified" });
    }

    if (action === "updateDocuments") {
      shop.verificationDocuments = body.documents || shop.verificationDocuments;
      shop.verificationNotes = notes || shop.verificationNotes;
      await shop.save();

      invalidateCache("shops:");
      invalidateCache(`shop:${shopId}`);

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Admin shops PUT error:", error);
    return NextResponse.json({ error: "Failed to update shop" }, { status: 500 });
  }
}
