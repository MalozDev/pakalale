"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { CheckCircle2, Loader2, MessageSquare, Package, Phone, Star, Store, Truck, Wallet } from "lucide-react";
import Header from "@/components/Header";
import DeliveryTracker from "@/components/orders/DeliveryTracker";
import OrderLifecycle from "@/components/orders/OrderLifecycle";
import OrderPaymentBadge from "@/components/orders/OrderPaymentBadge";
import PickupJourney from "@/components/orders/PickupJourney";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatKwacha } from "@/lib/product";
import { DELIVERY_INTEGRATION_ENABLED } from "@/lib/delivery/config";
import {
  canCancelOrder,
  canTrackCourier,
  customerCanConfirmCompletion,
  normalizeOrderStatus,
  orderStatusHeaderClass,
  orderStatusLabel,
  orderStatusPillClass,
} from "@/lib/orderStatus";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/authStore";

const STARS = [1, 2, 3, 4, 5];

interface OrderReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
}

interface ReviewDraft {
  rating: number | null;
  comment: string;
}

interface OrderLine {
  quantity: number;
  price: number;
  productId: string | { id?: string; name?: string; images?: string[] };
}

interface CustomerOrder {
  id: string;
  status: string;
  review?: OrderReview | null;
  cancellationReason?: string | null;
  items: OrderLine[];
  subtotal?: number;
  deliveryFee?: number;
  total: number;
  paymentMethod?: string;
  deliveryMethod?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  createdAt: string;
  shopId:
    | string
    | {
        id?: string;
        name?: string;
        ownerId?: string;
        profileImage?: string;
        locationId?: string;
        physicalAddress?: string | null;
        coordinates?: { lat?: number; lng?: number };
        contact?: { phone?: string };
      };
  deliveryAgent?: {
    name?: string;
    phone?: string;
    vehicle?: string;
    plate?: string;
    location?: { lat: number; lng: number; updatedAt?: string };
  };
  delivery?: {
    provider?: string;
    stage?: string;
    etaMinutes?: number;
    trackingUrl?: string;
    mock?: boolean;
    externalId?: string;
    distanceKm?: number;
    pickup?: { lat: number; lng: number };
    dropoff?: { lat: number; lng: number };
    bookedAt?: string;
    dispatchedAt?: string;
  };
  escrow?: {
    status: "held" | "released" | "refunded" | "cash" | "none";
    amount: number;
    goodsAmount?: number;
    deliveryFee?: number;
    shopPayout?: number;
    courierPayout?: number;
  };
  customerLocation?: { lat: number; lng: number; updatedAt?: string };
  customerDistanceKm?: number;
  customerSpeedKmh?: number | null;
  customerEtaMinutes?: number | null;
}

const deliveryLabel: Record<string, string> = {
  yango: "Yango delivery",
  indrive: "inDrive delivery",
  pickup: "Pickup from shop",
};

function shopFields(shop: CustomerOrder["shopId"]) {
  return typeof shop === "string"
    ? { id: shop, name: "Shop", ownerId: "", profileImage: "", locationId: "", physicalAddress: null, coordinates: undefined, phone: "" }
    : {
        id: shop.id || "",
        name: shop.name || "Shop",
        ownerId: shop.ownerId || "",
        profileImage: shop.profileImage || "",
        locationId: shop.locationId || "",
        physicalAddress: shop.physicalAddress ?? null,
        coordinates: shop.coordinates,
        phone: shop.contact?.phone || "",
      };
}

function productName(line: OrderLine) {
  return typeof line.productId === "string" ? "Product" : line.productId.name || "Product";
}

// A review belongs to the whole order. When every item is the same product the
// rating also counts towards that product, otherwise it stays a shop review.
function orderProductId(order: CustomerOrder): string | undefined {
  const ids = new Set<string>();
  for (const line of order.items) {
    const id = typeof line.productId === "string" ? line.productId : line.productId?.id;
    if (id) ids.add(id);
  }
  return ids.size === 1 ? Array.from(ids)[0] : undefined;
}

function isOrderReview(value: unknown): value is OrderReview {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "rating" in value &&
    typeof value.rating === "number" &&
    "comment" in value &&
    typeof value.comment === "string" &&
    "createdAt" in value &&
    typeof value.createdAt === "string"
  );
}

export default function CustomerOrdersPage() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("active");
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraft>>({});
  const [dismissedReviews, setDismissedReviews] = useState<Record<string, boolean>>({});
  const [submittingReview, setSubmittingReview] = useState<string | null>(null);
  // Asks for the rating the moment a sale is closed, so it is not left to the
  // customer noticing the review block further down the order card.
  const [reviewPromptOrder, setReviewPromptOrder] = useState<CustomerOrder | null>(null);

  const loadOrders = useCallback(async () => {
    setError("");
    const response = await fetch("/api/orders", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load orders");
    setOrders(data.orders || []);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/orders", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load orders");
        if (active) setOrders(data.orders || []);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load orders");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleOrderStatusChanged = () => {
      void loadOrders().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not refresh orders");
      });
    };
    const handlePickupLocationUpdated = () => {
      void loadOrders().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not refresh pickup location");
      });
    };
    window.addEventListener("order-status-changed", handleOrderStatusChanged);
    window.addEventListener("pickup-location-updated", handlePickupLocationUpdated);
    return () => {
      window.removeEventListener("order-status-changed", handleOrderStatusChanged);
      window.removeEventListener("pickup-location-updated", handlePickupLocationUpdated);
    };
  }, [loadOrders]);

  const filteredOrders = orders.filter((order) => {
    const status = normalizeOrderStatus(order.status);
    if (statusFilter === "active") return ![ "completed", "cancelled" ].includes(status);
    return status === statusFilter;
  });

  const statusCounts = orders.reduce<Record<string, number>>((counts, order) => {
    const status = normalizeOrderStatus(order.status);
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});

  const filterOptions = [
    {
      value: "active",
      label: "Active",
      count: orders.filter((order) => ![ "completed", "cancelled" ].includes(normalizeOrderStatus(order.status))).length,
    },
    {
      value: "approved",
      label: "Approved",
      count: statusCounts["approved"] || 0,
    },
    {
      value: "agent_assigned",
      label: "Courier assigned",
      count: statusCounts["agent_assigned"] || 0,
    },
    {
      value: "delivery_in_progress",
      label: "Dispatched",
      count: statusCounts["delivery_in_progress"] || 0,
    },
    {
      value: "delivered",
      label: "Delivered",
      count: statusCounts["delivered"] || 0,
    },
    {
      value: "completed",
      label: "Completed",
      count: statusCounts["completed"] || 0,
    },
    {
      value: "cancelled",
      label: "Cancelled",
      count: statusCounts["cancelled"] || 0,
    },
  ];

  const messageShop = async (order: CustomerOrder) => {
    const shop = shopFields(order.shopId);
    if (!user?.id || !shop.ownerId) return;
    setBusyOrder(order.id);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "general", participants: [user.id, shop.ownerId] }),
      });
      const data = await response.json();
      if (!response.ok || !data.chat?.id) throw new Error(data.error || "Could not open shop chat");
      router.push(`/customer/chat?chatId=${data.chat.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open shop chat");
    } finally {
      setBusyOrder(null);
    }
  };

  const updateStatus = async (
    order: CustomerOrder,
    status: "completed" | "cancelled",
    cancellationReason?: string
  ) => {
    setBusyOrder(order.id);
    try {
      const response = await fetch("/api/orders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, status, cancellationReason }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update this order");
      await loadOrders();
      if (status === "cancelled") {
        toast.success(
          data.refunded
            ? "Order cancelled. Your escrow payment has been refunded."
            : "Order cancelled. The shop has been notified.",
          { id: "customer-order-update" }
        );
      } else {
        toast.success(
          order.deliveryMethod === "pickup"
            ? "Sale closed. Thanks for confirming!"
            : "Parcel confirmed. The shop and courier have been paid.",
          { id: "customer-order-update" }
        );
        if (!order.review) setReviewPromptOrder({ ...order, status: "completed" });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this order");
    } finally {
      setBusyOrder(null);
    }
  };

  const submitReview = async (
    order: CustomerOrder,
    rating: number,
    comment: string
  ): Promise<boolean> => {
    if (!user?.id) return false;
    setError("");
    setSubmittingReview(order.id);
    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          productId: orderProductId(order),
          rating,
          comment: comment.trim() || undefined,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof data === "object" &&
          data !== null &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : "Could not submit review";
        throw new Error(message);
      }
      const review =
        typeof data === "object" && data !== null && "review" in data ? data.review : null;
      if (!isOrderReview(review)) throw new Error("The review could not be saved");
      setOrders((prev) =>
        prev.map((current) => (current.id === order.id ? { ...current, review } : current))
      );
      setReviewDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setDismissedReviews((prev) => ({ ...prev, [order.id]: false }));
      toast.success(
        response.status === 200
          ? "This order was already rated. Its saved rating is shown."
          : "Review submitted. Thanks for your feedback!",
        { id: "customer-review" }
      );
      return true;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not submit review", {
        id: "customer-review",
      });
      return false;
    } finally {
      setSubmittingReview(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header activeTab="orders" />
      <main className="mx-auto max-w-4xl space-y-4 p-3 pb-24 sm:p-5">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold">
            <Package className="h-5 w-5 text-brand" /> My Orders
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Track order progress, coordinate pickup, and confirm collection
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Filter orders</p>
          <div
            role="group"
            aria-label="Filter orders by status"
            className="-mx-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
          >
            <div className="flex w-max gap-2">
              {filterOptions.map((option) => {
                const active = statusFilter === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setStatusFilter(option.value)}
                    aria-pressed={active}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      active ? "border-brand bg-brand/10 text-brand" : "border-border bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {option.label}
                    <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none", active ? "bg-brand text-primary-foreground" : "bg-muted text-foreground")}>
                      {option.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : orders.length === 0 ? (
          <section className="rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
            <Package className="mx-auto h-10 w-10 text-muted-foreground" />
            <h2 className="mt-3 font-semibold">No orders yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">Your placed orders will appear here.</p>
            <Button className="mt-4" onClick={() => router.push("/customer/locations")}>Browse shops</Button>
          </section>
        ) : filteredOrders.length === 0 ? (
          <section className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
            No orders match this filter.
          </section>
        ) : (
          filteredOrders.map((order) => {
            const shop = shopFields(order.shopId);
            const status = normalizeOrderStatus(order.status);
            const isPickup = order.deliveryMethod === "pickup";
            const canConfirm = customerCanConfirmCompletion(order.status);
            const canCancel = canCancelOrder(order.status);
            const trackerVisible = DELIVERY_INTEGRATION_ENABLED && !isPickup && canTrackCourier(order.status) && Boolean(order.delivery?.externalId);
            return (
              <article key={order.id} className="overflow-hidden rounded-xl border border-border bg-card">
                <div className={`flex flex-wrap items-start justify-between gap-3 border-b p-4 ${orderStatusHeaderClass(order.status)}`}>
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase opacity-70">Order ID</p>
                    <h2 className="break-all font-bold">#{order.id}</h2>
                    <p className="mt-1 text-xs opacity-70">{new Date(order.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {trackerVisible && (
                      <DeliveryTracker
                        orderId={order.id}
                        status={order.status}
                        delivery={order.delivery}
                        agent={order.deliveryAgent}
                        dropoffAddress={order.deliveryAddress}
                        compact
                      />
                    )}
                    <span className={`inline-flex items-center rounded-full px-3 py-1.5 text-xs font-semibold ${orderStatusPillClass(order.status)}`}>
                      {orderStatusLabel(order.status, order.deliveryMethod, order.delivery?.stage)}
                    </span>
                  </div>
                </div>

                <div className="space-y-3 p-4">
                  <OrderLifecycle status={order.status} deliveryMethod={order.deliveryMethod} className="pb-1" />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {shop.profileImage ? (
                        <Image
                          src={shop.profileImage}
                          alt=""
                          width={36}
                          height={36}
                          className="h-9 w-9 rounded-full object-cover"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/10 text-brand">
                          <Store className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Shop</p>
                        <p className="truncate text-sm font-semibold">{shop.name}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!shop.ownerId || busyOrder === order.id}
                        onClick={() => messageShop(order)}
                      >
                        {busyOrder === order.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <MessageSquare className="mr-1.5 h-4 w-4" />
                        )}
                        Message
                      </Button>
                      {shop.phone ? (
                        <a href={`tel:${shop.phone}`} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground">
                          <Phone className="h-4 w-4" /> Call
                        </a>
                      ) : (
                        <Button type="button" size="sm" variant="outline" disabled>
                          <Phone className="mr-1.5 h-4 w-4" /> Call
                        </Button>
                      )}
                    </div>
                  </div>

                  <ul className="divide-y divide-border border-y border-border">
                    {order.items.map((line, index) => (
                      <li
                        key={`${order.id}-${index}`}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <span className="min-w-0 truncate">
                          {productName(line)} <span className="text-muted-foreground">× {line.quantity}</span>
                        </span>
                        <span className="shrink-0 font-medium">
                          {formatKwacha(line.price * line.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center gap-2">
                    <OrderPaymentBadge escrow={order.escrow} paymentMethod={order.paymentMethod} />
                    {!isPickup && order.delivery?.mock && (
                      <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">
                        Sandbox courier
                      </span>
                    )}
                  </div>

                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <Truck className="h-4 w-4 text-brand" />
                      {deliveryLabel[order.deliveryMethod || ""] || "Delivery details to be arranged"}
                    </p>
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <Wallet className="h-4 w-4 text-brand" />
                      {order.paymentMethod === "airtel_money" ? "Airtel Money · escrow" : "Cash at pickup"}
                    </p>
                  </div>
                  {order.customerPhone && (
                    <p className="text-xs text-muted-foreground">Contact: {order.customerPhone}</p>
                  )}
                  {order.deliveryAddress && (
                    <p className="text-xs text-muted-foreground">
                      Delivery address: {order.deliveryAddress}
                    </p>
                  )}

                  {status === "cancelled" && (
                    <p className="rounded-lg border border-destructive/25 bg-destructive/5 p-2.5 text-xs text-muted-foreground">
                      <span className="font-semibold text-destructive">Cancelled. </span>
                      {order.cancellationReason ? `Reason: ${order.cancellationReason}` : "No reason was recorded."}
                    </p>
                  )}

                  {isPickup && ["approved", "en_route", "arrived"].includes(status) && (
                    <PickupJourney
                      orderId={order.id}
                      role="customer"
                      status={status}
                      shop={shop}
                      customerLocation={order.customerLocation}
                      customerDistanceKm={order.customerDistanceKm}
                      customerSpeedKmh={order.customerSpeedKmh}
                      customerEtaMinutes={order.customerEtaMinutes}
                      onShared={loadOrders}
                    />
                  )}

                  <div className="space-y-1 border-t border-border pt-3 text-sm">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Items</span>
                      <span>{formatKwacha(order.subtotal ?? order.total)}</span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Delivery</span>
                      <span>{order.deliveryFee ? formatKwacha(order.deliveryFee) : "Free"}</span>
                    </div>
                    <div className="flex justify-between border-t border-border pt-2 font-bold">
                      <span>Total</span>
                      <span className="text-brand">{formatKwacha(order.total)}</span>
                    </div>
                  </div>

                  {canConfirm && (
                    <div className="space-y-1.5">
                      <Button
                        type="button"
                        className="w-full"
                        disabled={busyOrder === order.id}
                        onClick={() => updateStatus(order, "completed")}
                      >
                        {busyOrder === order.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                        )}
                        {isPickup ? "Confirm I collected it" : "Confirm I received it"}
                      </Button>
                      <p className="text-center text-[11px] text-muted-foreground">
                        {isPickup
                          ? "This closes the sale. You paid the shop in cash."
                          : "Confirming releases the escrow payment to the shop and Yango."}
                      </p>
                    </div>
                  )}

                  {canCancel && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={busyOrder === order.id}
                      onClick={() => {
                        const reason = window.prompt("Why are you cancelling this order?");
                        if (reason === null) return;
                        if (!reason.trim()) {
                          toast.error("Enter a cancellation reason to continue.");
                          return;
                        }
                        void updateStatus(order, "cancelled", reason.trim());
                      }}
                    >
                      {isPickup ? "Cancel order" : "Cancel order · refund escrow"}
                    </Button>
                  )}

                  {status === "completed" && order.review && (
                    <div className="mt-1 space-y-2 border-t border-border pt-3">
                      <p className="text-xs font-medium">Your rating</p>
                      <div
                        className="flex gap-1"
                        aria-label={`${order.review?.rating ?? 0} out of 5 stars`}
                      >
                        {STARS.map((star) => (
                          <Star
                            key={star}
                            aria-hidden="true"
                            className={`h-4 w-4 ${star <= (order.review?.rating ?? 0) ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/50"}`}
                          />
                        ))}
                      </div>
                      {order.review.comment && (
                        <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {order.review.comment}
                        </p>
                      )}
                    </div>
                  )}

                  {status === "completed" &&
                    !order.review &&
                    !dismissedReviews[order.id] && (
                      <div className="mt-1 border-t border-border pt-3">
                        <p className="mb-1 text-xs font-medium">How was your order?</p>
                        <p className="mb-2 text-[11px] text-muted-foreground">
                          Choose a star, then submit your rating. Ratings can’t be changed.
                        </p>
                        <div className="mb-2 flex gap-1" aria-label="Rate your order">
                          {STARS.map((star) => (
                            <button
                              key={star}
                              type="button"
                              aria-label={`${star} star${star === 1 ? "" : "s"}`}
                              aria-pressed={reviewDrafts[order.id]?.rating === star}
                              disabled={submittingReview === order.id}
                              className="rounded p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                              onClick={() =>
                                setReviewDrafts((prev) => ({
                                  ...prev,
                                  [order.id]: {
                                    rating: star,
                                    comment: prev[order.id]?.comment || "",
                                  },
                                }))
                              }
                            >
                              <Star
                                aria-hidden="true"
                                className={`h-5 w-5 ${star <= (reviewDrafts[order.id]?.rating || 0) ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/50"}`}
                              />{" "}
                            </button>
                          ))}
                        </div>
                        <Textarea
                          value={reviewDrafts[order.id]?.comment || ""}
                          onChange={(e) =>
                            setReviewDrafts((prev) => ({
                              ...prev,
                              [order.id]: {
                                rating: prev[order.id]?.rating ?? null,
                                comment: e.target.value,
                              },
                            }))
                          }
                          placeholder="Write a short review (optional)..."
                          maxLength={1000}
                          disabled={submittingReview === order.id}
                          className="mb-2 h-16 resize-none text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          className="mr-2 text-xs"
                          disabled={submittingReview === order.id || !reviewDrafts[order.id]?.rating}
                          onClick={() => {
                            const draft = reviewDrafts[order.id];
                            if (draft?.rating) submitReview(order, draft.rating, draft.comment);
                          }}
                        >
                          {submittingReview === order.id ? (
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="mr-1 h-3 w-3" />
                          )}
                          Submit review
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="mt-1 text-xs"
                          disabled={submittingReview === order.id}
                          onClick={() => {
                            setReviewDrafts((prev) => {
                              const next = { ...prev };
                              delete next[order.id];
                              return next;
                            });
                            setDismissedReviews((prev) => ({ ...prev, [order.id]: true }));
                          }}
                        >
                          Skip
                        </Button>
                      </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </main>

      {/* Straight after the sale closes, ask for the rating instead of leaving it
          to the customer to find the review block down the order card. */}
      <Dialog
        open={Boolean(reviewPromptOrder)}
        onOpenChange={(open) => {
          if (!open) setReviewPromptOrder(null);
        }}
      >
        {reviewPromptOrder && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>How was your order?</DialogTitle>
              <DialogDescription>
                Rate {shopFields(reviewPromptOrder.shopId).name} so other customers know what to
                expect. You can only rate an order once.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="flex justify-center gap-1.5" aria-label="Rate your order">
                {STARS.map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`${star} star${star === 1 ? "" : "s"}`}
                    aria-pressed={reviewDrafts[reviewPromptOrder.id]?.rating === star}
                    disabled={submittingReview === reviewPromptOrder.id}
                    className="rounded p-1 transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    onClick={() =>
                      setReviewDrafts((prev) => ({
                        ...prev,
                        [reviewPromptOrder.id]: {
                          rating: star,
                          comment: prev[reviewPromptOrder.id]?.comment || "",
                        },
                      }))
                    }
                  >
                    <Star
                      aria-hidden="true"
                      className={`h-9 w-9 ${
                        star <= (reviewDrafts[reviewPromptOrder.id]?.rating || 0)
                          ? "fill-yellow-400 text-yellow-400"
                          : "text-muted-foreground/50"
                      }`}
                    />
                  </button>
                ))}
              </div>

              <Textarea
                value={reviewDrafts[reviewPromptOrder.id]?.comment || ""}
                onChange={(event) =>
                  setReviewDrafts((prev) => ({
                    ...prev,
                    [reviewPromptOrder.id]: {
                      rating: prev[reviewPromptOrder.id]?.rating ?? null,
                      comment: event.target.value,
                    },
                  }))
                }
                placeholder="Say a little more (optional)..."
                maxLength={1000}
                disabled={submittingReview === reviewPromptOrder.id}
                className="h-20 resize-none text-sm"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={submittingReview === reviewPromptOrder.id}
                onClick={() => setReviewPromptOrder(null)}
              >
                Skip
              </Button>
              <Button
                type="button"
                disabled={
                  submittingReview === reviewPromptOrder.id ||
                  !reviewDrafts[reviewPromptOrder.id]?.rating
                }
                onClick={async () => {
                  const draft = reviewDrafts[reviewPromptOrder.id];
                  if (!draft?.rating) return;
                  const saved = await submitReview(
                    reviewPromptOrder,
                    draft.rating,
                    draft.comment
                  );
                  if (saved) setReviewPromptOrder(null);
                }}
              >
                {submittingReview === reviewPromptOrder.id ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1 h-4 w-4" />
                )}
                Submit review
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}