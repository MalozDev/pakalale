import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/adminAuth";
import Shop from "@/models/Shop";
import Order from "@/models/Order";
import User from "@/models/User";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "notifications:read");
    if (auth.response) return auth.response;

    await connectToDatabase();

    const pendingShopQuery = { status: "pending", infoRequestedAt: { $exists: false } } as const;
    const infoRequestedQuery = { status: "pending", infoRequestedAt: { $exists: true } } as const;
    const failedOrderQuery = { paymentStatus: "failed" } as const;
    const heldOrderQuery = { "escrow.status": "held", paymentStatus: { $ne: "failed" } } as const;
    const suspendedUserQuery = { status: "suspended" } as const;

    const [
      pendingShopCount,
      infoRequestedCount,
      failedOrderCount,
      heldOrderCount,
      suspendedUserCount,
      pendingShops,
      infoRequestedShops,
      recentFailedOrders,
      recentHeldOrders,
      recentSuspendedUsers,
    ] = await Promise.all([
      Shop.countDocuments(pendingShopQuery),
      Shop.countDocuments(infoRequestedQuery),
      Order.countDocuments(failedOrderQuery),
      Order.countDocuments(heldOrderQuery),
      User.countDocuments(suspendedUserQuery),
      Shop.find(pendingShopQuery)
        .sort({ createdAt: -1 })
        .limit(50)
        .select("name locationId createdAt verificationDocuments")
        .lean(),
      Shop.find(infoRequestedQuery)
        .sort({ infoRequestedAt: -1 })
        .limit(50)
        .select("name locationId infoRequestedAt")
        .lean(),
      Order.find(failedOrderQuery)
        .sort({ updatedAt: -1 })
        .limit(50)
        .select("total status paymentStatus escrow updatedAt")
        .lean(),
      Order.find(heldOrderQuery)
        .sort({ createdAt: -1 })
        .limit(50)
        .select("total escrow createdAt")
        .lean(),
      User.find(suspendedUserQuery)
        .sort({ suspendedAt: -1 })
        .limit(50)
        .select("firstName lastName email suspendedAt")
        .lean(),
    ]);

    const alerts: Array<{
      id: string;
      kind:
        | "shop_verification"
        | "new_shop"
        | "shop_info_requested"
        | "failed_tx"
        | "held_tx"
        | "suspended_user";
      title: string;
      message: string;
      href: string;
      severity: "warning" | "error" | "info";
      timestamp: Date;
    }> = [];

    for (const s of pendingShops) {
      const hasDocs = Boolean(
        s.verificationDocuments?.businessLicense ||
          s.verificationDocuments?.taxCertificate ||
          s.verificationDocuments?.nationalId ||
          s.verificationDocuments?.other?.length
      );
      alerts.push({
        id: `shop-${s._id.toString()}`,
        kind: hasDocs ? "shop_verification" : "new_shop",
        title: hasDocs ? "Shop Verification Request" : "New Shop Registered",
        message: `${s.name} (${s.locationId || "No location"}) ${hasDocs ? "submitted verification documents" : "is awaiting documents"}`,
        href: "/admin/shops?status=pending",
        severity: hasDocs ? "warning" : "info",
        timestamp: s.createdAt,
      });
    }

    for (const s of infoRequestedShops) {
      alerts.push({
        id: `shop-info-${s._id.toString()}`,
        kind: "shop_info_requested",
        title: "Awaiting Shop Response",
        message: `${s.name} (${s.locationId || "No location"}) has been asked to provide more information`,
        href: "/admin/shops?status=pending",
        severity: "info",
        timestamp: s.infoRequestedAt || new Date(),
      });
    }

    for (const o of recentFailedOrders) {
      alerts.push({
        id: `tx-fail-${o._id.toString()}`,
        kind: "failed_tx",
        title: "Failed Transaction",
        message: `Order ${o.escrow?.reference || o._id.toString().slice(-6).toUpperCase()} (K${o.total}) needs review`,
        href: "/admin/transactions",
        severity: "error",
        timestamp: o.updatedAt,
      });
    }

    for (const o of recentHeldOrders) {
      alerts.push({
        id: `tx-held-${o._id.toString()}`,
        kind: "held_tx",
        title: "Escrow Held",
        message: `K${o.total} held in escrow awaiting delivery confirmation`,
        href: "/admin/transactions",
        severity: "info",
        timestamp: o.createdAt,
      });
    }

    for (const u of recentSuspendedUsers) {
      alerts.push({
        id: `user-susp-${u._id.toString()}`,
        kind: "suspended_user",
        title: "Suspended Account",
        message: `${u.firstName} ${u.lastName} (${u.email}) is suspended`,
        href: "/admin/users",
        severity: "warning",
        timestamp: u.suspendedAt || new Date(),
      });
    }

    alerts.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return NextResponse.json({
      count:
        pendingShopCount +
        infoRequestedCount +
        failedOrderCount +
        heldOrderCount +
        suspendedUserCount,
      pendingVerifications: pendingShopCount,
      infoRequestedCount,
      failedTransactions: failedOrderCount,
      heldTransactions: heldOrderCount,
      suspendedUsers: suspendedUserCount,
      alerts,
    });
  } catch (error) {
    console.error("Admin notifications error:", error);
    return NextResponse.json({ error: "Failed to load notifications" }, { status: 500 });
  }
}
