import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Review from "@/models/Review";
import Shop from "@/models/Shop";
import Product from "@/models/Product";
import Order from "@/models/Order";
import { getSessionUser } from "@/lib/session";
import { normalizeOrderStatus } from "@/lib/orderStatus";
import { invalidateCache } from "@/lib/cache";
import { createNotification } from "@/lib/notifications";

function toStr(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (val instanceof mongoose.Types.ObjectId) return val.toString();
  if (typeof val === "object" && val !== null && "_id" in val) {
    return String((val as { _id: unknown })._id);
  }
  return String(val);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

// GET: Fetch reviews for a shop or product
export async function GET(request: NextRequest) {
  try {
    await connectToDatabase();
    const { searchParams } = new URL(request.url);

    const shopId = searchParams.get("shopId");
    const productId = searchParams.get("productId");
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "20");
    const skip = (page - 1) * limit;

    const query: Record<string, unknown> = {};
    if (shopId) query.shopId = shopId;
    if (productId) query.productId = productId;

    const [reviews, total] = await Promise.all([
      Review.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(query),
    ]);

    // Fetch customer names
    const customerIds = [...new Set(reviews.map((r) => toStr(r.customerId)).filter(Boolean))];
    const User = (await import("@/models/User")).default;
    const customers = customerIds.length > 0
      ? await User.find({ _id: { $in: customerIds } })
          .select("firstName lastName avatar")
          .lean()
      : [];
    const customerMap = new Map<string, { firstName: string; lastName: string; avatar?: string }>();
    customers.forEach((c) => customerMap.set(toStr(c._id), c as { firstName: string; lastName: string; avatar?: string }));

    // Calculate average rating
    const allReviews = shopId
      ? await Review.find({ shopId }).select("rating").lean()
      : [];
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    return NextResponse.json({
      reviews: reviews.map((r) => {
        const customer = customerMap.get(toStr(r.customerId));
        return {
          id: r._id.toString(),
          customerId: toStr(r.customerId),
          customerName: customer ? `${customer.firstName} ${customer.lastName}` : "Customer",
          customerAvatar: customer?.avatar,
          shopId: toStr(r.shopId),
          productId: r.productId ? toStr(r.productId) : null,
          orderId: toStr(r.orderId),
          rating: r.rating,
          comment: r.comment,
          createdAt: r.createdAt,
        };
      }),
      total,
      avgRating: Math.round(avgRating * 10) / 10,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("Reviews GET error:", error);
    return NextResponse.json({ error: "Failed to fetch reviews" }, { status: 500 });
  }
}

// POST: Submit a review after order completion
export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Please sign in" }, { status: 401 });
    }
    if (session.role !== "customer") {
      return NextResponse.json({ error: "Only customers can review orders" }, { status: 403 });
    }

    await connectToDatabase();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { orderId, productId, rating, comment } = body as Record<string, unknown>;

    if (
      typeof orderId !== "string" ||
      !mongoose.isValidObjectId(orderId) ||
      typeof rating !== "number" ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return NextResponse.json(
        { error: "A valid orderId and a rating from 1 to 5 are required" },
        { status: 400 }
      );
    }

    if (productId !== undefined && (typeof productId !== "string" || !mongoose.isValidObjectId(productId))) {
      return NextResponse.json({ error: "Invalid product" }, { status: 400 });
    }
    if (comment !== undefined && (typeof comment !== "string" || comment.length > 1000)) {
      return NextResponse.json({ error: "Review comments must be 1,000 characters or fewer" }, { status: 400 });
    }

    const order = await Order.findOne({ _id: orderId, customerId: session.id })
      .select("shopId status items.productId")
      .lean();
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (normalizeOrderStatus(order.status) !== "completed") {
      return NextResponse.json(
        { error: "You can review an order once it is completed" },
        { status: 400 }
      );
    }

    const productIdObject = productId ? new mongoose.Types.ObjectId(productId) : undefined;
    if (
      productIdObject &&
      !order.items.some((item) => toStr(item.productId) === productIdObject.toString())
    ) {
      return NextResponse.json({ error: "That product was not part of this order" }, { status: 400 });
    }

    let review;
    try {
      review = await Review.create({
        customerId: new mongoose.Types.ObjectId(session.id),
        shopId: order.shopId,
        productId: productIdObject,
        orderId: order._id,
        rating,
        comment: comment?.trim() || "",
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existingReview = await Review.findOne({ orderId: order._id })
          .select("rating comment createdAt")
          .lean();
        if (existingReview) {
          return NextResponse.json(
            {
              review: {
                id: existingReview._id.toString(),
                rating: existingReview.rating,
                comment: existingReview.comment || "",
                createdAt: existingReview.createdAt,
              },
            },
            { status: 200 }
          );
        }
      }
      throw error;
    }

    // Update shop's totalReviews and recalculate average rating
    const allShopReviews = await Review.find({
      shopId: order.shopId,
    })
      .select("rating")
      .lean();

    const avgRating =
      allShopReviews.length > 0
        ? allShopReviews.reduce((sum, r) => sum + r.rating, 0) / allShopReviews.length
        : 0;

    await Shop.findByIdAndUpdate(order.shopId, {
      totalReviews: allShopReviews.length,
      rating: Math.round(avgRating * 10) / 10,
    });

    if (productIdObject) {
      const productReviews = await Review.find({ productId: productIdObject })
        .select("rating")
        .lean();
      const productAvg =
        productReviews.length > 0
          ? productReviews.reduce((sum, r) => sum + r.rating, 0) / productReviews.length
          : 5;
      await Product.findByIdAndUpdate(productIdObject, {
        rating: Math.round(productAvg * 10) / 10,
        reviews: productReviews.length,
      });
    }

    // Notify shop owner about the review
    const shop = await Shop.findById(order.shopId).select("ownerId name").lean();
    if (shop) {
      await createNotification({
        userId: toStr(shop.ownerId),
        type: "review",
        title: "New review on your shop ⭐",
        message: `${rating}/5 stars${review.comment ? ': "' + review.comment.slice(0, 60) + '"' : ""}`,
        actionUrl: "/shop/feed",
      });
    }

    invalidateCache("shops:");
    invalidateCache("products:");

    return NextResponse.json(
      {
        review: {
          id: review._id.toString(),
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Reviews POST error:", error);
    return NextResponse.json({ error: "Failed to submit review" }, { status: 500 });
  }
}