import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

interface Person { id: string; name: string; avatar?: string; role: string; isShopVerified?: boolean }
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function buildPeople(ids: string[]): Promise<Map<string, Person>> {
  const uniqueIds = [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))];
  const people = new Map<string, Person>();
  if (!uniqueIds.length) return people;
  const users = await prisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, firstName: true, lastName: true, avatarUrl: true, role: true, shops: { take: 1, select: { name: true, profileImageUrl: true, status: true } } },
  });
  users.forEach((user) => {
    const shop = user.shops[0];
    const fullName = `${user.firstName} ${user.lastName}`.trim();
    people.set(user.id, {
      id: user.id,
      name: user.role === "ShopOwner" ? shop?.name || fullName || "Pakalale user" : fullName || "Pakalale user",
      avatar: shop?.profileImageUrl || user.avatarUrl || undefined,
      role: user.role === "ShopOwner" ? "shop_owner" : user.role.toLowerCase(),
      isShopVerified: shop?.status === "Verified",
    });
  });
  return people;
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ postId: string }> }) {
  try {
    const { postId } = await params;
    if (!UUID_PATTERN.test(postId)) return NextResponse.json({ error: "Post not found" }, { status: 404 });
    const post = await prisma.feedPost.findUnique({
      where: { id: postId },
      include: {
        location: { select: { slug: true } },
        relatedProduct: { select: { id: true, name: true, price: true, originalPrice: true, discount: true, imagesUrl: true, shopId: true } },
        likes: { select: { userId: true } },
        sharedBy: { select: { userId: true } },
        comments: {
          orderBy: { createdAt: "asc" },
          include: {
            likes: { select: { userId: true } },
            dislikes: { select: { userId: true } },
          },
        },
      },
    });
    if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
    const likedBy = post.likes.map((reaction) => reaction.userId);
    const sharedBy = post.sharedBy.map((share) => share.userId);
    const commenterIds = post.comments.map((comment) => comment.authorId);
    const people = await buildPeople([post.authorId, ...likedBy, ...sharedBy, ...commenterIds]);
    const author = people.get(post.authorId);
    const snapshot = post.productSnapshot && typeof post.productSnapshot === "object" && !Array.isArray(post.productSnapshot)
      ? post.productSnapshot as Record<string, unknown>
      : null;
    const product = post.relatedProduct ? {
      name: post.relatedProduct.name,
      price: Number(post.relatedProduct.price),
      originalPrice: post.relatedProduct.originalPrice === null ? undefined : Number(post.relatedProduct.originalPrice),
      discount: post.relatedProduct.discount === null ? undefined : Number(post.relatedProduct.discount),
      image: post.relatedProduct.imagesUrl[0],
      shopId: post.relatedProduct.shopId,
    } : snapshot || undefined;
    return NextResponse.json({
      post: {
        id: post.id,
        content: post.content,
        images: post.imagesUrl,
        authorId: post.authorId,
        author: author ? { id: author.id, name: author.name, avatar: author.avatar, role: author.role, isShopVerified: author.isShopVerified } : null,
        locationId: post.location?.slug || post.locationId,
        likes: likedBy.length,
        likedBy,
        likers: likedBy.map((id) => people.get(id)).filter(Boolean),
        shares: post.shares,
        sharedBy: sharedBy.map((id) => people.get(id)).filter(Boolean),
        comments: post.comments.map((comment) => {
          const person = people.get(comment.authorId);
          return {
            id: comment.id,
            authorId: comment.authorId,
            authorName: person?.name || "Pakalale user",
            authorAvatar: person?.avatar,
            content: comment.content,
            createdAt: comment.createdAt,
            parentId: comment.parentId,
            likes: comment.likes.map((entry) => entry.userId),
            dislikes: comment.dislikes.map((entry) => entry.userId),
          };
        }),
        commentsCount: post.comments.length,
        isPromotion: post.isPromotion,
        postType: post.postType.toLowerCase(),
        product,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
      },
    });
  } catch (error) {
    console.error("Feed post GET error:", error);
    return NextResponse.json({ error: "Failed to load post" }, { status: 500 });
  }
}
