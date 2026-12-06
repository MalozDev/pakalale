import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { logAdminAction, requireAdmin } from "@/lib/adminAuth";
import {
  classifyOrderTransaction,
  getPendingTransactionStage,
  getPlatformRates,
} from "@/lib/adminTransactions";
import { csvNextResponse } from "@/lib/csvExport";
import { refundOrderPayment, settleOrderPayment } from "@/lib/escrow";
import { emitOrderStatusChanged } from "@/lib/orderRealtime";
import { normalizeOrderStatus } from "@/lib/orderStatus";
import Order from "@/models/Order";
import Shop from "@/models/Shop";
import User from "@/models/User";
import Product from "@/models/Product";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "transactions:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const statusFilter = searchParams.get("status") || "all";
    const paymentFilter = searchParams.get("paymentMethod") || "all";
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");
    const format = searchParams.get("format");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const rates = await getPlatformRates();

    const dateQuery: Record<string, unknown> = {};
    if (dateFrom || dateTo) {
      const createdAt: Record<string, Date> = {};
      if (dateFrom) createdAt.$gte = new Date(dateFrom);
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      dateQuery.createdAt = createdAt;
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 6);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const periodStart = weekStart < monthStart ? weekStart : monthStart;

    const [orders, periodTotals] = await Promise.all([
      Order.find(dateQuery).sort({ createdAt: -1 }).lean(),
      Order.aggregate([
        { $match: { createdAt: { $gte: periodStart, $lte: now } } },
        {
          $group: {
            _id: null,
            todayCount: {
              $sum: { $cond: [{ $gte: ["$createdAt", todayStart] }, 1, 0] },
            },
            todayAmount: {
              $sum: {
                $cond: [{ $gte: ["$createdAt", todayStart] }, { $ifNull: ["$total", 0] }, 0],
              },
            },
            last7DaysCount: {
              $sum: { $cond: [{ $gte: ["$createdAt", weekStart] }, 1, 0] },
            },
            last7DaysAmount: {
              $sum: {
                $cond: [{ $gte: ["$createdAt", weekStart] }, { $ifNull: ["$total", 0] }, 0],
              },
            },
            thisMonthCount: {
              $sum: { $cond: [{ $gte: ["$createdAt", monthStart] }, 1, 0] },
            },
            thisMonthAmount: {
              $sum: {
                $cond: [{ $gte: ["$createdAt", monthStart] }, { $ifNull: ["$total", 0] }, 0],
              },
            },
          },
        },
      ]),
    ]);

    const customerIds = [...new Set(orders.map((o) => o.customerId?.toString()).filter(Boolean))];
    const shopIds = [...new Set(orders.map((o) => o.shopId?.toString()).filter(Boolean))];
    const productIds = [
      ...new Set(orders.flatMap((o) => (o.items || []).map((i) => i.productId?.toString())).filter(Boolean)),
    ];

    const [customers, shops, products] = await Promise.all([
      customerIds.length
        ? User.find({ _id: { $in: customerIds } }).select("firstName lastName email phone").lean()
        : [],
      shopIds.length
        ? Shop.find({ _id: { $in: shopIds } }).select("name locationId contact").lean()
        : [],
      productIds.length
        ? Product.find({ _id: { $in: productIds } }).select("name category price").lean()
        : [],
    ]);

    const customerMap = new Map(customers.map((c) => [c._id.toString(), c]));
    const shopMap = new Map(shops.map((s) => [s._id.toString(), s]));
    const productMap = new Map(products.map((p) => [p._id.toString(), p]));

    let totalValue = 0;
    let successfulCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let refundedCount = 0;

    const enriched = orders.map((order) => {
      const c = classifyOrderTransaction(order, rates.commissionRate);
      if (c.txStatus === "successful") {
        successfulCount += 1;
        totalValue += c.totalAmount;
      } else if (c.txStatus === "pending") {
        pendingCount += 1;
        totalValue += c.totalAmount;
      } else if (c.txStatus === "failed") {
        failedCount += 1;
      } else if (c.txStatus === "refunded") {
        refundedCount += 1;
      }

      const customer = customerMap.get(order.customerId?.toString() || "");
      const shop = shopMap.get(order.shopId?.toString() || "");
      const items = (order.items || []).map((item) => {
        const prod = productMap.get(item.productId?.toString() || "");
        return {
          productId: item.productId?.toString() || "",
          productName: prod?.name || "Product",
          category: prod?.category || "",
          quantity: item.quantity,
          price: item.price,
        };
      });

      const idStr = order._id.toString();
      const reference = order.escrow?.reference || `TXN-${idStr.slice(-8).toUpperCase()}`;
      const pendingStage =
        c.txStatus === "pending" ? getPendingTransactionStage(order) : null;
      const pendingPartyName = pendingStage
        ? pendingStage.party === "shop"
          ? shop?.name || "Name unavailable"
          : pendingStage.party === "customer"
            ? customer
              ? `${customer.firstName} ${customer.lastName}`.trim() || "Name unavailable"
              : "Name unavailable"
            : order.deliveryAgent?.name || "Name unavailable"
        : undefined;
      const failureParty =
        c.txStatus !== "failed"
          ? undefined
          : order.cancellation?.side ||
            (order.paymentStatus === "failed" ? "payment" : "unknown");
      const failurePartyName =
        failureParty === "shop"
          ? shop?.name || "Name unavailable"
          : failureParty === "customer"
            ? customer
              ? `${customer.firstName} ${customer.lastName}`.trim() || "Name unavailable"
              : "Name unavailable"
            : undefined;
      const failureReason =
        c.txStatus !== "failed"
          ? undefined
          : order.cancellation?.reason ||
            (order.paymentStatus === "failed"
              ? order.adminNotes ||
                "Payment was marked failed, but no provider failure detail was recorded."
              : "This order was cancelled before a reason was recorded.");

      return {
        id: idStr,
        reference,
        buyerId: order.customerId?.toString() || "",
        buyerName: customer ? `${customer.firstName} ${customer.lastName}`.trim() : "Customer",
        buyerEmail: customer?.email || "",
        buyerPhone: order.customerPhone || customer?.phone || "",
        shopId: order.shopId?.toString() || "",
        shopName: shop?.name || "Shop",
        shopLocation: shop?.locationId || "",
        items,
        itemSummary: items.map((i) => `${i.productName} x${i.quantity}`).join(", "),
        subtotal: c.goodsAmount,
        deliveryFee: c.deliveryFee,
        amount: c.totalAmount,
        commission: c.commission,
        shopPayout: c.shopPayout,
        paymentMethod: c.paymentMethod,
        status: c.txStatus,
        pendingStage: pendingStage?.stage,
        pendingParty: pendingStage?.party,
        pendingPartyName,
        pendingReason: pendingStage?.reason,
        failureParty,
        failurePartyName,
        failureReason,
        orderStatus: order.status,
        escrowStatus: order.escrow?.status || "none",
        heldAt: order.escrow?.heldAt,
        releasedAt: order.escrow?.releasedAt,
        refundedAt: order.escrow?.refundedAt,
        deliveryMethod: order.deliveryMethod || "pickup",
        deliveryAddress: order.deliveryAddress || "",
        adminNotes: order.adminNotes || "",
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      };
    });

    const filtered = enriched.filter((tx) => {
      if (statusFilter !== "all" && tx.status !== statusFilter) return false;
      if (paymentFilter !== "all" && tx.paymentMethod !== paymentFilter) return false;
      if (search) {
        const hay = `${tx.id} ${tx.reference} ${tx.buyerName} ${tx.buyerEmail} ${tx.shopName} ${tx.itemSummary}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (format === "csv") {
      return csvNextResponse(
        `pakalale-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Reference",
          "Order ID",
          "Buyer",
          "Buyer Email",
          "Shop",
          "Items",
          "Amount (ZMW)",
          "Commission (ZMW)",
          "Payment Method",
          "Tx Status",
          "Pending Stage",
          "Responsible Side",
          "Pending Reason",
          "Failure Side",
          "Failure Reason",
          "Order Status",
          "Escrow Status",
          "Date",
        ],
        filtered.map((tx) => [
          tx.reference,
          tx.id,
          tx.buyerName,
          tx.buyerEmail,
          tx.shopName,
          tx.itemSummary,
          tx.amount,
          tx.commission,
          tx.paymentMethod,
          tx.status,
          tx.pendingStage || "",
          tx.pendingParty
            ? `${tx.pendingParty}: ${tx.pendingPartyName || ""}`
            : "",
          tx.pendingReason || "",
          tx.failureParty || "",
          tx.failureReason || "",
          tx.orderStatus,
          tx.escrowStatus,
          new Date(tx.createdAt).toISOString(),
        ])
      );
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const paged = filtered.slice((page - 1) * limit, page * limit);

    return NextResponse.json({
      summary: {
        totalValue: Math.round(totalValue * 100) / 100,
        totalCount: orders.length,
        successfulCount,
        pendingCount,
        failedCount,
        refundedCount,
        periods: {
          today: {
            count: periodTotals[0]?.todayCount || 0,
            amount: Math.round((periodTotals[0]?.todayAmount || 0) * 100) / 100,
          },
          last7Days: {
            count: periodTotals[0]?.last7DaysCount || 0,
            amount: Math.round((periodTotals[0]?.last7DaysAmount || 0) * 100) / 100,
          },
          thisMonth: {
            count: periodTotals[0]?.thisMonthCount || 0,
            amount: Math.round((periodTotals[0]?.thisMonthAmount || 0) * 100) / 100,
          },
        },
      },
      transactions: paged,
      total,
      page,
      totalPages,
    });
  } catch (error) {
    console.error("Admin transactions GET error:", error);
    return NextResponse.json({ error: "Failed to fetch transactions" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "transactions:write");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const { orderId, action, note } = body;

    if (!orderId || !action) {
      return NextResponse.json({ error: "orderId and action are required" }, { status: 400 });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }
    const previousStatus = normalizeOrderStatus(order.status);

    if (action === "refund") {
      await refundOrderPayment(order._id);
      order.paymentStatus = "refunded";
      order.status = "cancelled";
      if (!order.escrow) {
        order.escrow = {
          status: "refunded",
          amount: order.total,
          goodsAmount: order.subtotal || order.total,
          deliveryFee: order.deliveryFee || 0,
          refundedAt: new Date(),
        };
      } else {
        order.escrow.status = "refunded";
        order.escrow.refundedAt = new Date();
      }
      if (note) order.adminNotes = note;
      await order.save();

      await logAdminAction({
        admin: auth.admin,
        action: "order.refund",
        targetType: "order",
        targetId: order._id.toString(),
        targetLabel: order.escrow?.reference || order._id.toString(),
        details: { note, amount: order.total },
      });

      const shop = await Shop.findById(order.shopId).select("ownerId").lean();
      emitOrderStatusChanged({
        orderId: order._id.toString(),
        customerId: order.customerId.toString(),
        shopOwnerId: shop?.ownerId?.toString(),
        status: order.status,
        previousStatus,
        deliveryMethod: order.deliveryMethod,
        actorId: auth.admin.id,
      });

      return NextResponse.json({ success: true });
    }

    if (action === "release_escrow") {
      await settleOrderPayment(order._id);
      order.paymentStatus = "paid";
      if (order.status !== "completed") order.status = "completed";
      if (note) order.adminNotes = note;
      await order.save();

      await logAdminAction({
        admin: auth.admin,
        action: "order.release_escrow",
        targetType: "order",
        targetId: order._id.toString(),
        targetLabel: order.escrow?.reference || order._id.toString(),
        details: { note, amount: order.total },
      });

      const shop = await Shop.findById(order.shopId).select("ownerId").lean();
      emitOrderStatusChanged({
        orderId: order._id.toString(),
        customerId: order.customerId.toString(),
        shopOwnerId: shop?.ownerId?.toString(),
        status: order.status,
        previousStatus,
        deliveryMethod: order.deliveryMethod,
        actorId: auth.admin.id,
      });

      return NextResponse.json({ success: true });
    }

    if (action === "add_note") {
      order.adminNotes = typeof note === "string" ? note : "";
      await order.save();

      await logAdminAction({
        admin: auth.admin,
        action: "order.add_note",
        targetType: "order",
        targetId: order._id.toString(),
        targetLabel: order.escrow?.reference || order._id.toString(),
        details: { note },
      });

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Admin transactions PUT error:", error);
    return NextResponse.json({ error: "Failed to update transaction" }, { status: 500 });
  }
}
