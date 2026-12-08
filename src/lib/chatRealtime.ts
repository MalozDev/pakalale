import { prisma } from "@/lib/prisma";

/**
 * Realtime chat fan-out.
 *
 * Messages are written by the REST route, so the server has to push them to the
 * recipients' personal socket rooms itself — otherwise a badge only moves when
 * the next poll happens and the receiver's open conversation never refreshes.
 */
type IoLike = {
  to: (room: string) => { emit: (event: string, payload: unknown) => unknown };
};

function getIo(): IoLike | null {
  const global = globalThis as typeof globalThis & { __pakalaleIo?: IoLike };
  return global.__pakalaleIo ?? null;
}

async function totalUnreadFor(userId: string) {
  return prisma.message.count({
    where: {
      isRead: false,
      senderId: { not: userId },
      chat: { isActive: true, participants: { some: { userId } } },
    },
  });
}

/** Push the recipient's fresh chat badge count. */
export async function emitChatUnreadCount(userId: string) {
  const io = getIo();
  if (!io) return;
  try {
    const totalUnread = await totalUnreadFor(userId);
    io.to(`user:${userId}`).emit("new_message_count", { userId, totalUnread });
  } catch (error) {
    console.error("Failed to emit chat unread count:", error);
  }
}

export interface ChatMessageEvent {
  chatId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  content: string;
  type: string;
  createdAt: string;
  recipientIds: string[];
}

/** Deliver a newly created message to every recipient and refresh their badge. */
export async function emitChatMessage(message: ChatMessageEvent) {
  const io = getIo();
  if (!io) return;

  const payload = {
    id: message.messageId,
    chatId: message.chatId,
    senderId: message.senderId,
    senderName: message.senderName,
    content: message.content,
    type: message.type,
    timestamp: message.createdAt,
    recipientIds: message.recipientIds,
  };

  try {
    for (const recipientId of message.recipientIds) {
      io.to(`user:${recipientId}`).emit("new_message", payload);
    }
  } catch (error) {
    console.error("Failed to emit chat message:", error);
  }

  await Promise.all(message.recipientIds.map((recipientId) => emitChatUnreadCount(recipientId)));
}
