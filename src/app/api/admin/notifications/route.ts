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

    const [pendingShops, infoRequestedShops, recentFailedOrders, recentHeldOrders, recentSuspendedUsers] =
      await Promise.all([
        Shop.find({ status: "pending" })
          .sort({ createdAt: -1 })
          .limit(8)
          .select("name locationId createdAt verificationDocuments")
          .lean(),
        Shop.find({ infoRequestedAt: { $exists: true } })
          .sort({ infoRequestedAt: -1 })
          .limit(5)
          .select("name infoRequestedAt")
          .lean(),
        Order.find({ $or: [{ paymentStatus: "failed" }, { status: "cancelled" }] })
          .sort({ updatedAt: -1 })
          .limit(6)
          .select("total status paymentStatus escrow updatedAt")
          .lean(),
        Order.find({ "escrow.status": "held" })
          .sort({ createdAt: -1 })
          .limit(5)
          .select("total escrow createdAt")
          .lean(),
        User.find({ status: "suspended" })
          .sort({ suspendedAt: -1 })
          .limit(4)
          .select("firstName lastName email suspendedAt")
          .lean(),
      ]);

    const alerts: Array<{
      id: string;
      kind: "shop_verification" | "new_shop" | "failed_tx" | "held_tx" | "suspended_user";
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

    for (const o of recentFailedOrders) {
      alerts.push({
        id: `tx-fail-${o._id.toString()}`,
        kind: "failed_tx",
        title: o.paymentStatus === "failed" ? "Failed Transaction" : "Cancelled Order",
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
      count: pendingShops.length + recentFailedOrders.length,
      pendingVerifications: pendingShops.length,
      infoRequestedCount: infoRequestedShops.length,
      failedTransactions: recentFailedOrders.length,
      alerts: alerts.slice(0, 20),
    });
  } catch (error) {
    console.error("Admin notifications error:", error);
    return NextResponse.json({ error: "Failed to load notifications" }, { status: 500 });
  }
}
