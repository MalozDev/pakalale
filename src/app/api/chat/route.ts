import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { Chat, Message } from "@/models/Message";
import { getCached, setCache, invalidateCache } from "@/lib/cache";
import { getSessionUser } from "@/lib/session";
import { getMessageReplyPreview } from "@/lib/chat";

export const maxDuration = 30;

function toStr(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null && "_id" in val) {
    return String((val as { _id: unknown })._id);
  }
  return String(val);
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    await connectToDatabase();
    const { searchParams } = new URL(request.url);

    const requestedUserId = searchParams.get("userId");
    const userId = session.id;
    const chatId = searchParams.get("chatId");

    if (requestedUserId && requestedUserId !== userId && session.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (chatId) {
      if (!mongoose.isValidObjectId(chatId)) {
        return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
      }
      const accessibleChat = await Chat.exists({
        _id: chatId,
        participants: userId,
        isActive: true,
      });
      if (!accessibleChat) {
        return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      }

      const cacheKey = `chat:messages:${chatId}`;
      const cached = getCached(cacheKey);
      if (cached) return NextResponse.json(cached);

      const messages = await Message.find({ chatId })
        .sort({ timestamp: 1 })
        .select("chatId senderId senderName senderRole content type isRead readBy replyTo timestamp")
        .lean();

      const result = {
        messages: messages.map((m) => ({
          id: m._id.toString(),
          chatId: toStr(m.chatId),
          senderId: toStr(m.senderId),
          senderName: m.senderName,
          senderRole: m.senderRole,
          content: m.content,
          type: m.type,
          isRead: m.isRead,
          readBy: m.readBy?.map((r) => toStr(r)) || [],
          replyTo: m.replyTo
            ? {
                messageId: toStr(m.replyTo.messageId),
                content: m.replyTo.content,
                senderName: m.replyTo.senderName,
              }
            : undefined,
          timestamp: m.timestamp,
        })),
      };
      setCache(cacheKey, result, 10_000); // 10s cache
      return NextResponse.json(result);
    }

    const listCacheKey = `chat:list:${userId}`;
    const cachedList = getCached(listCacheKey);
    if (cachedList) return NextResponse.json(cachedList);

    // Fetch chats — minimal fields
    const chats = await Chat.find({
      participants: userId,
      isActive: true,
      archivedBy: { $ne: userId },
    })
      .sort({ lastMessageTime: -1 })
      .select("type participants lastMessage lastMessageTime isActive createdAt updatedAt")
      .limit(100)
      .lean();

    if (chats.length === 0) {
      const result = { chats: [], totalUnread: 0 };
      setCache(listCacheKey, result, 30_000);
      return NextResponse.json(result);
    }

    // Collect all IDs we need to look up
    const allParticipantIds = [...new Set(
      chats.flatMap((c) => c.participants.map((p) => toStr(p)).filter(Boolean))
    )];
    const lastMessageIds = chats
      .filter((c) => c.lastMessage)
      .map((c) => toStr(c.lastMessage))
      .filter(Boolean);

    // Batch fetch all data in parallel — 3 queries total instead of N+1
    const User = (await import("@/models/User")).default;
    const ShopModel = (await import("@/models/Shop")).default;
    const [participants, shops, lastMessages, unreadCounts] = await Promise.all([
      allParticipantIds.length > 0
        ? User.find({ _id: { $in: allParticipantIds } })
            .select("firstName lastName avatar role phone lastActiveAt")
            .lean()
        : [],
      allParticipantIds.length > 0
        ? ShopModel.find({ ownerId: { $in: allParticipantIds } })
            .select("ownerId name profileImage contact.phone")
            .lean()
        : [],
      lastMessageIds.length > 0
        ? Message.find({ _id: { $in: lastMessageIds } })
            .select("content senderId type isRead readBy timestamp")
            .lean()
        : [],
      // Unread counts — simple group-by instead of full aggregate with $ne
      Message.aggregate([
        {
          $match: {
            chatId: { $in: chats.map((c) => c._id) },
            senderId: { $ne: new mongoose.Types.ObjectId(userId) },
            isRead: false,
          },
        },
        { $group: { _id: "$chatId", count: { $sum: 1 } } },
        { $project: { count: 1 } },
      ]),
    ]);

    // Build lookup maps
    const userMap = new Map<string, Record<string, unknown>>();
    participants.forEach((p) => userMap.set(toStr(p._id), p as unknown as Record<string, unknown>));
    const shopMap = new Map<string, { name: string; profileImage: string; phone: string }>();
    shops.forEach((s) =>
      shopMap.set(toStr(s.ownerId), {
        name: String(s.name || ""),
        profileImage: String(s.profileImage || ""),
        phone: String(s.contact?.phone || ""),
      })
    );
    const msgMap = new Map<string, Record<string, unknown>>();
    lastMessages.forEach((m) => msgMap.set(toStr(m._id), m as unknown as Record<string, unknown>));
    const unreadMap = new Map<string, number>();
    unreadCounts.forEach((u) => unreadMap.set(toStr(u._id), u.count));
    const totalUnread = unreadCounts.reduce((sum, u) => sum + u.count, 0);

    const result = {
      chats: chats.map((chat) => {
        const parts = (chat.participants || []).map((pid) => {
          const uid = toStr(pid);
          const u = userMap.get(uid);
          if (!u) return { id: uid, name: "", avatar: undefined, role: undefined, phone: "", lastActiveAt: null };
          // For shop owners, use shop name/avatar instead of personal name/avatar
          const shop = u.role === "shop_owner" ? shopMap.get(uid) : null;
          return {
            id: uid,
            name: shop?.name || `${u.firstName} ${u.lastName}`,
            avatar: shop?.profileImage || u.avatar,
            role: u.role,
            phone: shop?.phone || String(u.phone || ""),
            lastActiveAt: (u.lastActiveAt as Date | undefined)?.toISOString?.() || null,
          };
        });
        const otherParticipant = parts.find((p) => p.id !== userId) || null;

        let lastMsg = null;
        if (chat.lastMessage) {
          const msg = msgMap.get(toStr(chat.lastMessage));
          if (msg) {
            lastMsg = {
              id: toStr(msg._id),
              content: msg.content,
              senderId: toStr(msg.senderId),
              type: msg.type || "text",
              isRead: msg.isRead,
              readBy: Array.isArray(msg.readBy) ? msg.readBy.map((r: unknown) => toStr(r)) : [],
              timestamp: msg.timestamp,
            };
          }
        }

        return {
          id: chat._id.toString(),
          type: chat.type,
          participants: parts,
          otherParticipant,
          lastMessage: lastMsg,
          lastMessageTime: chat.lastMessageTime,
          unreadCount: unreadMap.get(toStr(chat._id)) || 0,
          isActive: chat.isActive,
          createdAt: chat.createdAt,
          updatedAt: chat.updatedAt,
        };
      }),
      totalUnread,
    };
    setCache(listCacheKey, result, 30_000); // 30s cache
    return NextResponse.json(result);
  } catch (error) {
    console.error("Chat GET error:", error);
    return NextResponse.json({ error: "Failed to fetch chats" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    await connectToDatabase();
    const body = await request.json();

    if (body.chatId) {
      if (!mongoose.isValidObjectId(body.chatId)) {
        return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
      }
      if (body.senderId && body.senderId !== session.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (session.role === "admin") {
        return NextResponse.json({ error: "This account cannot send chat messages" }, { status: 403 });
      }
      if (typeof body.content !== "string" || !body.content.trim()) {
        return NextResponse.json({ error: "Message content is required" }, { status: 400 });
      }

      const chat = await Chat.findOne({
        _id: body.chatId,
        participants: session.id,
        isActive: true,
      }).select("participants");
      if (!chat) {
        return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      }

      const messageType = body.type || "text";
      if (!["text", "image", "file", "voice"].includes(messageType)) {
        return NextResponse.json({ error: "Invalid message type" }, { status: 400 });
      }

      const User = (await import("@/models/User")).default;
      const sender = await User.findById(session.id).select("firstName lastName role").lean();
      if (!sender || sender.role !== session.role) {
        return NextResponse.json({ error: "Account not found" }, { status: 404 });
      }

      let replyTo: { messageId: mongoose.Types.ObjectId; content: string; senderName: string } | undefined;
      if (body.replyTo) {
        const replyMessageId = body.replyTo.messageId;
        if (!mongoose.isValidObjectId(replyMessageId)) {
          return NextResponse.json({ error: "Invalid reply message" }, { status: 400 });
        }
        const repliedMessage = await Message.findOne({
          _id: replyMessageId,
          chatId: chat._id,
        }).select("content senderName type").lean();
        if (!repliedMessage) {
          return NextResponse.json({ error: "Reply message not found" }, { status: 404 });
        }
        replyTo = {
          messageId: repliedMessage._id,
          content: getMessageReplyPreview(repliedMessage.content, repliedMessage.type),
          senderName: repliedMessage.senderName,
        };
      }

      const messageData: Record<string, unknown> = {
        chatId: chat._id,
        senderId: session.id,
        senderName: `${sender.firstName} ${sender.lastName}`.trim(),
        senderRole: session.role,
        content: body.content.trim(),
        type: messageType,
        timestamp: new Date(),
        isRead: false,
        readBy: [],
      };
      if (replyTo) messageData.replyTo = replyTo;
      const message = await Message.create(messageData);

      await Chat.findByIdAndUpdate(chat._id, {
        lastMessage: message._id,
        lastMessageTime: message.timestamp,
        archivedBy: [],
      });

      chat.participants.forEach((p) => invalidateCache(`chat:list:${toStr(p)}`));
      invalidateCache(`chat:messages:${body.chatId}`);

      const { createNotification } = await import("@/lib/notifications");
      const recipientIds = chat.participants
        .map((p) => toStr(p))
        .filter((p) => p !== session.id);
      const recipientUsers = await User.find({ _id: { $in: recipientIds } })
        .select("role")
        .lean();
      const recipientRoles = new Map(
        recipientUsers.map((recipient) => [toStr(recipient._id), recipient.role])
      );

      for (const recipientId of recipientIds) {
        await createNotification({
          userId: recipientId,
          type: "message",
          title: `New message from ${message.senderName}`,
          message: message.content.length > 100 ? message.content.slice(0, 100) + "..." : message.content,
          actionUrl: `/${recipientRoles.get(recipientId) === "shop_owner" ? "shop" : "customer"}/chat?chatId=${body.chatId}`,
        });
      }

      return NextResponse.json(
        {
          message: {
            id: message._id.toString(),
            chatId: toStr(message.chatId),
            senderId: toStr(message.senderId),
            senderName: message.senderName,
            senderRole: message.senderRole,
            content: message.content,
            type: message.type,
            isRead: message.isRead,
            readBy: message.readBy.map((reader) => toStr(reader)),
            replyTo: message.replyTo
              ? {
                  messageId: toStr(message.replyTo.messageId),
                  content: message.replyTo.content,
                  senderName: message.replyTo.senderName,
                }
              : undefined,
            timestamp: message.timestamp,
          },
        },
        { status: 201 }
      );
    }

    // ── Validate participants ──
    if (
      !Array.isArray(body.participants) ||
      body.participants.length !== 2 ||
      body.participants.some((id: unknown) => typeof id !== "string" || !mongoose.isValidObjectId(id)) ||
      new Set(body.participants).size !== 2
    ) {
      return NextResponse.json({ error: "Exactly 2 valid participants are required" }, { status: 400 });
    }

    if (!body.participants.includes(session.id)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Prevent shop-to-shop and customer-to-customer chats
    const User = (await import("@/models/User")).default;
    const participantUsers = await User.find({ _id: { $in: body.participants } })
      .select("role")
      .lean();

    if (participantUsers.length !== body.participants.length) {
      return NextResponse.json({ error: "One or more users not found" }, { status: 400 });
    }

    const roles = participantUsers.map((u) => u.role);
    const allSameRole = roles.every((r) => r === roles[0]);
    if (allSameRole && roles[0] !== "admin" && roles[0] !== "customer") {
      return NextResponse.json({ error: "Cannot create chat between same account types" }, { status: 400 });
    }

    // One conversation per pair, so repeat contact never adds duplicate entries.
    const existingChat = await Chat.findOne({
      participants: { $all: body.participants, $size: 2 },
      isActive: true,
    })
      .sort({ lastMessageTime: -1 })
      .lean();

    if (existingChat) {
      const chat = existingChat;
      if (chat.archivedBy?.some((participant) => toStr(participant) === session.id)) {
        await Chat.findByIdAndUpdate(chat._id, { $pull: { archivedBy: session.id } });
        invalidateCache(`chat:list:${session.id}`);
      }

      return NextResponse.json({
        chat: {
          id: chat._id.toString(),
          type: chat.type,
          participants: chat.participants.map((p) => toStr(p)),
          isActive: chat.isActive,
          createdAt: chat.createdAt,
          updatedAt: chat.updatedAt,
        },
      });
    }

    const chat = await Chat.create({
      type: "general",
      participants: body.participants,
      lastMessageTime: new Date(),
      isActive: true,
    });

    // Invalidate caches for all participants
    body.participants.forEach((p: string) => invalidateCache(`chat:list:${p}`));

    // Notify the other participant about the new chat
    const { createNotification } = await import("@/lib/notifications");
    const newChatId = chat._id.toString();
    const recipientIds = chat.participants.map((p) => toStr(p)).filter((p) => p !== session.id);
    const roleById = new Map(
      participantUsers.map((participant) => [toStr(participant._id), participant.role])
    );
    for (const recipientId of recipientIds) {
      await createNotification({
        userId: recipientId,
        type: "message",
        title: "New conversation",
        message: "Someone wants to chat with you.",
        actionUrl: `/${roleById.get(recipientId) === "shop_owner" ? "shop" : "customer"}/chat?chatId=${newChatId}`,
      });
    }

    return NextResponse.json(
      {
        chat: {
          id: chat._id.toString(),
          type: chat.type,
          participants: chat.participants.map((p) => toStr(p)),
          isActive: chat.isActive,
          createdAt: chat.createdAt,
          updatedAt: chat.updatedAt,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Chat POST error:", error);
    return NextResponse.json({ error: "Failed to create chat/message" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    await connectToDatabase();
    const body = await request.json();
    const { action, messageId, chatId, senderId, content } = body;

    if (action === "markRead" && chatId) {
      if (!mongoose.isValidObjectId(chatId)) {
        return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
      }
      if (senderId && senderId !== session.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const chat = await Chat.exists({
        _id: chatId,
        participants: session.id,
        isActive: true,
      });
      if (!chat) {
        return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      }
      await Message.updateMany(
        { chatId, senderId: { $ne: session.id }, isRead: false },
        { $set: { isRead: true }, $addToSet: { readBy: session.id } }
      );
      invalidateCache(`chat:messages:${chatId}`);
      invalidateCache(`chat:list:${session.id}`);
      return NextResponse.json({ success: true });
    }

    if (action === "edit" && messageId) {
      if (!mongoose.isValidObjectId(messageId)) {
        return NextResponse.json({ error: "Invalid messageId" }, { status: 400 });
      }
      if (typeof content !== "string" || !content.trim()) {
        return NextResponse.json({ error: "Message content is required" }, { status: 400 });
      }
      const msg = await Message.findOne({ _id: messageId, senderId: session.id });
      if (!msg) return NextResponse.json({ error: "Message not found" }, { status: 404 });
      msg.content = content.trim();
      await msg.save();
      invalidateCache(`chat:messages:${msg.chatId}`);
      const chat = await Chat.findById(msg.chatId).select("participants").lean();
      chat?.participants.forEach((participant) => invalidateCache(`chat:list:${toStr(participant)}`));
      return NextResponse.json({ message: { id: msg._id.toString(), content: msg.content } });
    }

    if (action === "delete" && messageId) {
      if (!mongoose.isValidObjectId(messageId)) {
        return NextResponse.json({ error: "Invalid messageId" }, { status: 400 });
      }
      const msg = await Message.findOne({ _id: messageId, senderId: session.id });
      if (!msg) return NextResponse.json({ error: "Message not found" }, { status: 404 });
      const chat = await Chat.findById(msg.chatId).select("participants lastMessage createdAt").lean();
      if (!chat || !chat.participants.some((participant) => toStr(participant) === session.id)) {
        return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      }
      await Message.findByIdAndDelete(msg._id);
      if (toStr(chat.lastMessage) === msg._id.toString()) {
        const [latestMessage] = await Message.find({ chatId: msg.chatId })
          .sort({ timestamp: -1, _id: -1 })
          .limit(1)
          .select("_id timestamp")
          .lean();
        if (latestMessage) {
          await Chat.findByIdAndUpdate(msg.chatId, {
            lastMessage: latestMessage._id,
            lastMessageTime: latestMessage.timestamp,
          });
        } else {
          await Chat.findByIdAndUpdate(msg.chatId, {
            $unset: { lastMessage: 1 },
            $set: { lastMessageTime: chat.createdAt },
          });
        }
      }
      invalidateCache(`chat:messages:${msg.chatId}`);
      chat.participants.forEach((participant) => invalidateCache(`chat:list:${toStr(participant)}`));
      return NextResponse.json({ success: true });
    }

    if (action === "archive" && body.chatId) {
      if (!mongoose.isValidObjectId(body.chatId)) {
        return NextResponse.json({ error: "Invalid chatId" }, { status: 400 });
      }
      if (body.userId && body.userId !== session.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const chat = await Chat.findOne({
        _id: body.chatId,
        participants: session.id,
        isActive: true,
      }).select("participants");
      if (!chat) return NextResponse.json({ error: "Chat not found" }, { status: 404 });
      await Chat.findByIdAndUpdate(body.chatId, { $addToSet: { archivedBy: session.id } });
      invalidateCache(`chat:list:${session.id}`);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Chat PUT error:", error);
    return NextResponse.json({ error: "Failed to update chat" }, { status: 500 });
  }
}
