import { NotificationType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { invalidateCache } from "@/lib/cache";

/** Minimal shape of the Socket.IO server exposed by server.ts on globalThis. */
type IoLike = {
  to: (room: string) => { emit: (event: string, payload: unknown) => unknown };
};

const NOTIFICATION_TYPE_FROM_API: Record<
  "message" | "like" | "comment" | "review" | "shop" | "order" | "system",
  NotificationType
> = {
  message: NotificationType.Message,
  like: NotificationType.Like,
  comment: NotificationType.Comment,
  review: NotificationType.Review,
  shop: NotificationType.Shop,
  order: NotificationType.Order,
  system: NotificationType.System,
};

function getIo(): IoLike | null {
  const global = globalThis as typeof globalThis & { __pakalaleIo?: IoLike };
  return global.__pakalaleIo ?? null;
}

/** Push the fresh unread count to the user's connected clients. */
async function emitUnreadCount(userId: string) {
  const io = getIo();
  if (!io) return;
  try {
    const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
    io.to(`user:${userId}`).emit("new_notification", { userId, unreadCount });
  } catch (e) {
    console.error("Failed to emit notification count:", e);
  }
}

/**
 * Create a notification for a user.
 * Call this from any API route to send notifications.
 */
export async function createNotification(data: {
  userId: string;
  type: "message" | "like" | "comment" | "review" | "shop" | "order" | "system";
  title: string;
  message: string;
  actionUrl?: string;
  relatedId?: string;
}) {
  try {
    const notif = await prisma.notification.create({
      data: {
        userId: data.userId,
        type: NOTIFICATION_TYPE_FROM_API[data.type],
        title: data.title,
        message: data.message,
        actionUrl: data.actionUrl || undefined,
        relatedId: data.relatedId || undefined,
      },
    });
    invalidateCache(`notif:${data.userId}`);
    await emitUnreadCount(data.userId);
    return notif;
  } catch (e) {
    console.error("Failed to create notification:", e);
    return null;
  }
}

/**
 * Bulk create notifications for multiple users.
 * Useful for notifying all shop owners in an area.
 */
export async function createBulkNotifications(
  userIds: string[],
  data: {
    type: "message" | "like" | "comment" | "review" | "shop" | "order" | "system";
    title: string;
    message: string;
    actionUrl?: string;
    relatedId?: string;
  }
) {
  try {
    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: NOTIFICATION_TYPE_FROM_API[data.type],
        title: data.title,
        message: data.message,
        actionUrl: data.actionUrl || undefined,
        relatedId: data.relatedId || undefined,
      })),
    });
    userIds.forEach((uid) => invalidateCache(`notif:${uid}`));
    await Promise.all(userIds.map((uid) => emitUnreadCount(uid)));
  } catch (e) {
    console.error("Failed to create bulk notifications:", e);
  }
}
