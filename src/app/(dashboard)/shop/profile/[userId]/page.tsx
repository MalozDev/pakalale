"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  MapPin, Store, Calendar, Loader2, ShoppingBag, Star,
  MessageCircle, Heart, Package, Image as ImageIcon,
  MoreHorizontal, Pencil, Trash2
} from "lucide-react";
import toast from "react-hot-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import VerifiedBadge from "@/components/VerifiedBadge";
import ImageViewerModal from "@/components/ImageViewerModal";
import ImageWithFallback from "@/components/ImageWithFallback";
import MediaCollage from "@/components/MediaCollage";
import EditPostDialog from "@/components/post/EditPostDialog";
import { useAuthStore } from "@/store/authStore";
import { createChat, deleteFeedPost } from "@/hooks/useApi";
import { formatTimeAgo } from "@/lib/formatTime";
import { DEFAULT_SHOP_COVER } from "@/lib/placeholders";

interface UserProfile {
  id: string;
  firstName: string;
  lastName: string;
  avatar?: string;
  role: string;
  isVerified: boolean;
  location?: string;
  phone?: string;
  bio?: string;
  createdAt: string;
}

interface UserShop {
  id: string;
  name: string;
  description?: string;
  profileImage?: string;
  coverImage?: string;
  specialties: string[];
  rating?: number;
  totalReviews: number;
  locationId?: string;
  status: string;
}

interface ShopReview {
  id: string;
  customerId: string;
  customerName: string;
  customerAvatar?: string;
  productId?: string | null;
  productName?: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

interface UserPost {
  id: string;
  content: string;
  images?: string[];
  likes: number;
  likedBy?: string[];
  comments: Array<{ authorId?: string; authorName?: string; content: string; createdAt: string }>;
  commentsCount: number;
  shares: number;
  isPromotion: boolean;
  postType: string;
  product?: { name: string; price: number; originalPrice?: number; discount?: number; shopId: string };
  createdAt: string;
}

export default function ShopProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const router = useRouter();
  const { user: currentUser } = useAuthStore();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [shop, setShop] = useState<UserShop | null>(null);
  const [posts, setPosts] = useState<UserPost[]>([]);
  const [reviews, setReviews] = useState<ShopReview[]>([]);
  const [reviewCount, setReviewCount] = useState<number | null>(null);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerImages, setViewerImages] = useState<string[]>([]);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [editingPost, setEditingPost] = useState<UserPost | null>(null);

  const canManagePosts = Boolean(currentUser?.id && (currentUser.id === userId || currentUser.role === "admin"));

  const handleDeleteProfilePost = async (postId: string) => {
    if (!window.confirm("Delete this post? This action cannot be undone.")) return;
    try {
      await deleteFeedPost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      toast.success("Post deleted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't delete post");
    }
  };

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    Promise.all([
      fetch(`/api/user/profile?userId=${userId}`).then((r) => r.json()),
      fetch(`/api/shops?ownerId=${userId}`).then((r) => r.json()),
      // Newest first, and never served from a stale cache: a post published
      // from the shop feed must be on the profile straight away.
      fetch(`/api/feed?authorId=${userId}&mode=chronological&limit=20`, { cache: "no-store" }).then((r) => r.json()),
    ]).then(([profileData, shopsData, postsData]) => {
      setProfile(profileData.user || null);
      if (shopsData.shops?.length) setShop(shopsData.shops[0]);
      setPosts(postsData.posts || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [userId]);

  // Reviews are public: whoever is looking at the shop can read what customers
  // said, not just the owner.
  useEffect(() => {
    const shopId = shop?.id;
    if (!shopId) return;
    let active = true;
    fetch(`/api/reviews?shopId=${shopId}&limit=20`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        setReviewCount(typeof data.total === "number" ? data.total : null);
        setAverageRating(typeof data.avgRating === "number" ? data.avgRating : null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shop?.id]);

  const handleContact = async () => {
    if (!currentUser?.id || !userId) return;
    try {
      const chatsRes = await fetch(`/api/chat?userId=${currentUser.id}`);
      const chatsData = await chatsRes.json();
      const existing = (chatsData.chats || []).find(
        (c: { participants: { id: string }[] }) => c.participants.some((p: { id: string }) => p.id === userId)
      );
      if (existing) {
        router.push(`/shop/chat?chatId=${existing.id}`);
      } else {
        const res = await createChat({ type: "general", participants: [currentUser.id, userId] });
        router.push(res?.chat?.id ? `/shop/chat?chatId=${res.chat.id}` : "/shop/chat");
      }
    } catch (e) {
      console.error("Failed to start chat:", e);
    }
  };

  const openViewer = (images: string[], index: number) => {
    setViewerImages(images);
    setViewerIndex(index);
    setViewerOpen(true);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="h-14" />
        <div className="px-4 py-5 space-y-4 max-w-3xl mx-auto">
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="bg-gradient-to-r from-primary/10 to-amber-golden/10 p-6">
              <div className="flex items-center gap-4">
                <Skeleton className="h-20 w-20 rounded-full" />
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-sm text-muted-foreground">Profile not found</p>
      </div>
    );
  }

  const isShopOwner = profile.role === "shop_owner";
  const isCurrentUser = currentUser?.id === userId;

  return (
    <div className="min-h-screen bg-background">
      <div className="h-14" />
      <div className="px-4 py-5 space-y-4 max-w-3xl mx-auto">
        <Card className="bg-card border-border overflow-hidden">
          <div className="bg-gradient-to-r from-primary/10 via-primary/5 to-amber-golden/10 p-6">
            <div className="flex items-center gap-4">
              <button onClick={() => profile.avatar && openViewer([profile.avatar], 0)} className="shrink-0 cursor-pointer">
                <Avatar className="h-20 w-20 border-2 border-background">
                  <AvatarImage src={profile.avatar} alt={profile.firstName} />
                  <AvatarFallback className="bg-gradient-to-br from-primary to-amber-golden text-primary-foreground text-xl">
                    {profile.firstName?.[0]}{profile.lastName?.[0]}
                  </AvatarFallback>
                </Avatar>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold truncate">{profile.firstName} {profile.lastName}</h1>
                  {profile.isVerified && <VerifiedBadge size="md" />}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="secondary" className="text-[10px] capitalize">{isShopOwner ? "Shop Owner" : "Customer"}</Badge>
                  {profile.location && <span className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" />{profile.location}</span>}
                </div>
                <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  Joined {new Date(profile.createdAt).toLocaleDateString("en-ZM", { month: "short", year: "numeric" })}
                </p>
              </div>
            </div>
          </div>
          <div className="p-4 space-y-3">
            {profile.bio && <p className="text-sm text-muted-foreground leading-relaxed">{profile.bio}</p>}
            <div className="flex gap-4 text-center">
              <div className="flex-1"><p className="text-lg font-bold">{posts.length}</p><p className="text-[10px] text-muted-foreground">Posts</p></div>
              {shop && (
                <>
                  <div className="flex-1"><p className="text-lg font-bold">{averageRating ?? shop.rating ?? "—"}</p><p className="text-[10px] text-muted-foreground">Rating</p></div>
                  <div className="flex-1"><p className="text-lg font-bold">{reviewCount ?? shop.totalReviews}</p><p className="text-[10px] text-muted-foreground">Reviews</p></div>
                </>
              )}
            </div>
            {!isCurrentUser && (
              <div className="flex gap-2">
                <Button onClick={handleContact} className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90" size="sm">
                  <MessageCircle className="h-4 w-4 mr-1.5" /> Message
                </Button>
              </div>
            )}
          </div>
        </Card>

        {isShopOwner && shop && (
          <Card className="bg-card border-border cursor-pointer hover:border-primary/20 transition-colors"
            onClick={() => router.push(`/shop/feed`)}>
            <ImageWithFallback src={shop.coverImage} fallbackSrc={DEFAULT_SHOP_COVER} alt={`${shop.name} cover`} className="h-24 w-full object-cover" />
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                  <ImageWithFallback src={shop.profileImage} fallbackSrc={DEFAULT_SHOP_COVER} alt={shop.name} className="h-full w-full object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-semibold text-sm truncate">{shop.name}</h3>
                    {shop.status === "verified" && <VerifiedBadge size="sm" />}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {shop.specialties.slice(0, 3).map((s) => <Badge key={s} variant="secondary" className="text-[8px] h-3.5">{s}</Badge>)}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {shop && (
          <Card id="reviews" className="bg-card border-border scroll-mt-16">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold flex items-center gap-1.5"><Star className="h-4 w-4 text-brand" />Reviews</h3>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" aria-hidden="true" />
                  {averageRating ?? shop.rating ?? "—"} · {reviewCount ?? shop.totalReviews}
                </span>
              </div>
              {reviews.length === 0 ? (
                <p className="text-xs text-muted-foreground">No reviews yet. Completed orders can be rated by the customer.</p>
              ) : (
                <ul className="space-y-3">
                  {reviews.map((review) => (
                    <li key={review.id} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-6 w-6">
                          <AvatarImage src={review.customerAvatar} alt={review.customerName} />
                          <AvatarFallback className="bg-primary/10 text-[10px] text-brand">
                            {review.customerName?.[0] || "C"}
                          </AvatarFallback>
                        </Avatar>
                        <Link
                          href={`/shop/profile/${review.customerId}`}
                          className="truncate text-xs font-medium hover:text-brand hover:underline"
                        >
                          {review.customerName}
                        </Link>
                        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{formatTimeAgo(review.createdAt)}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-0.5" aria-label={`${review.rating} out of 5 stars`}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            aria-hidden="true"
                            className={`h-3 w-3 ${star <= review.rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/50"}`}
                          />
                        ))}
                      </div>
                      {review.productId && review.productName ? (
                        isCurrentUser ? (
                          <Link
                            href={`/shop/products?product=${review.productId}`}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline"
                          >
                            <Package className="h-3 w-3" aria-hidden="true" />
                            {review.productName}
                          </Link>
                        ) : (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                            <Package className="h-3 w-3" aria-hidden="true" />
                            {review.productName}
                          </p>
                        )
                      ) : (
                        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                          <Package className="h-3 w-3" aria-hidden="true" />
                          Whole order
                        </p>
                      )}
                      {review.comment && (
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">{review.comment}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        <div>
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-1.5"><Package className="h-4 w-4 text-brand" /> Posts ({posts.length})</h3>
          {posts.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground"><Package className="h-8 w-8 mx-auto mb-2 opacity-50" /><p className="text-sm">No posts yet</p></div>
          ) : (
            <div className="space-y-4">
              {posts.map((post) => (
                <Card key={post.id} className="bg-card border-border overflow-hidden">
                  <div className="p-3 sm:p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words flex-1">{post.content}</p>
                      {canManagePosts && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            aria-label="Post options"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-36">
                            <DropdownMenuItem onClick={() => setEditingPost(post)}>
                              <Pencil className="mr-2 h-3.5 w-3.5" />
                              Edit post
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => handleDeleteProfilePost(post.id)}>
                              <Trash2 className="mr-2 h-3.5 w-3.5" />
                              Delete post
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                    {post.images && post.images.length > 0 && (
                      <MediaCollage
                        items={post.images}
                        alt="Profile post"
                        className="mt-3"
                        maxHeightVh={60}
                        onSelect={(index) => openViewer(post.images!, index)}
                      />
                    )}
                  </div>
                  <div className="px-4 py-1.5 border-t border-border">
                    <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                      {post.likes > 0 && <span className="flex items-center gap-1"><Heart className="h-3 w-3 text-blue-400" /> {post.likes}</span>}
                      {post.commentsCount > 0 && <span>{post.commentsCount} comments</span>}
                      <span className="ml-auto">{formatTimeAgo(post.createdAt)}</span>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      <ImageViewerModal isOpen={viewerOpen} onClose={() => setViewerOpen(false)} images={viewerImages} initialIndex={viewerIndex} alt="Post image" />
      {editingPost && (
        <EditPostDialog
          open={Boolean(editingPost)}
          onOpenChange={(open) => { if (!open) setEditingPost(null); }}
          post={editingPost}
          onSaved={(updated) =>
            setPosts((prev) =>
              prev.map((p) => (p.id === editingPost.id ? { ...p, ...updated } : p))
            )
          }
        />
      )}
    </div>
  );
}
