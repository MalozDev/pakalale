import { createServer } from "http";
import { parse } from "url";
import next from "next";
import { Server } from "socket.io";
import dotenv from "dotenv";
import { getSessionUserFromToken } from "./src/lib/session";
import { prisma } from "./src/lib/prisma";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

dotenv.config({ path: ".env", override: true });

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

console.log(`> Starting server (dev=${dev}, port=${port}, host=${hostname})`);
console.log(`> CWD: ${process.cwd()}`);
console.log(`> NODE_ENV: ${process.env.NODE_ENV}`);

const app = next({ dev, dir: process.cwd() });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    const parsedUrl = parse(req.url!, true);
    handle(req, res, parsedUrl);
  });

  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
    // Production optimizations
    pingTimeout: 60000,
    pingInterval: 25000,
    transports: ["websocket", "polling"],
    allowUpgrades: true,
    perMessageDeflate: false,
    // HTTP compression is on by default; engine.io types now only accept `false`
    // or a zlib options object here, so we leave it unset.
    maxHttpBufferSize: 1e8, // 100MB for large file transfers
  });

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie || "";
      const sessionCookie = cookieHeader
        .split(";")
        .map((cookie) => cookie.trim())
        .find((cookie) => cookie.startsWith("pakalale-session="));
      const token = sessionCookie
        ? decodeURIComponent(sessionCookie.slice("pakalale-session=".length))
        : undefined;
      const session = await getSessionUserFromToken(token);
      if (!session) {
        next(new Error("Authentication required"));
        return;
      }
      socket.data.userId = session.id;
      next();
    } catch (error) {
      console.error("Socket authentication failed:", error);
      next(new Error("Authentication failed"));
    }
  });

  // Expose the Socket.IO server so API routes running in this process can push
  // real-time events (notifications, message badges) to connected users.
  (globalThis as typeof globalThis & { __pakalaleIo?: Server }).__pakalaleIo = io;

  // Track online users
  const onlineUsers = new Map<string, Set<string>>();
  const userSockets = new Map<string, Set<string>>();

  io.on("connection", (socket) => {
    console.log("🔌 Socket connected:", socket.id);

    socket.on("register", (requestedUserId: string) => {
      const userId = socket.data.userId as string;
      if (requestedUserId !== userId) {
        socket.disconnect(true);
        return;
      }
      const sockets = userSockets.get(userId) || new Set<string>();
      const wasOnline = sockets.size > 0;
      sockets.add(socket.id);
      userSockets.set(userId, sockets);
      // Personal room so server-side code can target this user directly.
      socket.join(`user:${userId}`);
      if (!wasOnline) io.emit("user_online", { userId });
      // Send current online user list to the newly connected user
      const allOnlineUserIds = Array.from(userSockets.keys());
      socket.emit("online_users_list", { users: allOnlineUserIds });
      console.log(`👤 User registered: ${userId} -> ${socket.id}`);
    });

    socket.on("join_chat", async (chatId: string) => {
      const userId = socket.data.userId as string;
      if (typeof chatId !== "string" || !UUID_PATTERN.test(chatId)) return;

      try {
        const chat = await prisma.chat.findFirst({ where: { id: chatId, participants: { some: { userId } }, isActive: true }, select: { id: true } });
        if (!chat) return;
        const alreadyInRoom = socket.rooms.has(chatId);
        socket.join(chatId);
        if (!onlineUsers.has(chatId)) onlineUsers.set(chatId, new Set());
        const users = onlineUsers.get(chatId)!;
        if (!users.has(userId)) {
          users.add(userId);
          io.to(chatId).emit("user_joined", { userId, chatId });
        } else if (alreadyInRoom) {
          return;
        }
        console.log(`💬 User ${userId} joined chat ${chatId}`);
      } catch (error) {
        console.error("Socket chat join failed:", error);
      }
    });

    socket.on("leave_chat", async (chatId: string) => {
      const userId = socket.data.userId as string;
      if (typeof chatId !== "string") return;
      await socket.leave(chatId);
      const otherSockets = userSockets.get(userId);
      const stillInChat = otherSockets
        ? Array.from(otherSockets).some((socketId) => {
            const otherSocket = io.sockets.sockets.get(socketId);
            return socketId !== socket.id && otherSocket?.rooms.has(chatId);
          })
        : false;
      if (!stillInChat && onlineUsers.get(chatId)?.delete(userId)) {
        io.to(chatId).emit("user_left", { userId, chatId });
      }
      console.log(`🚪 User ${userId} left chat ${chatId}`);
    });

    socket.on("send_message", async (data: {
      chatId: string;
      senderId: string;
      senderName: string;
      senderRole: string;
      content: string;
      type: string;
      timestamp: string;
      id: string;
      recipientId?: string;
      recipientIds?: string[];
    }) => {
      const userId = socket.data.userId as string;
      if (
        !data ||
        data.senderId !== userId ||
        typeof data.chatId !== "string" ||
        !UUID_PATTERN.test(data.chatId) ||
        typeof data.content !== "string"
      ) return;

      try {
        const chat = await prisma.chat.findFirst({
          where: { id: data.chatId, participants: { some: { userId } }, isActive: true },
          include: { participants: { select: { userId: true } } },
        });
        if (!chat) return;

        const recipients = chat.participants
          .map((participant) => participant.userId)
          .filter((participantId) => participantId !== userId);
        const message = { ...data, senderId: userId, recipientIds: recipients };

        // Broadcast to chat members currently viewing this conversation.
        socket.to(data.chatId).emit("new_message", message);

        // Notify authenticated recipients who are not currently in the room.
        const chatRoom = io.sockets.adapter.rooms.get(data.chatId);
        for (const recipientId of recipients) {
          const recipientRoom = io.sockets.adapter.rooms.get(`user:${recipientId}`);
          if (!recipientRoom) continue;
          const isViewingChat = chatRoom
            ? [...recipientRoom].some((socketId) => chatRoom.has(socketId))
            : false;
          if (!isViewingChat) {
            io.to(`user:${recipientId}`).emit("new_message", message);
          }
        }
      } catch (error) {
        console.error("Socket message delivery failed:", error);
      }
    });

    socket.on("typing", (data: { chatId: string; userId: string; userName: string }) => {
      const userId = socket.data.userId as string;
      if (!data || typeof data.chatId !== "string" || data.userId !== userId || !socket.rooms.has(data.chatId)) return;
      const eventData = { ...data, userId };
      // Broadcast to chat room members
      socket.to(data.chatId).emit("user_typing", eventData);
      // Also broadcast globally so chat list can show typing status
      io.emit("user_typing_global", eventData);
    });

    socket.on("stop_typing", (data: { chatId: string; userId: string }) => {
      const userId = socket.data.userId as string;
      if (!data || typeof data.chatId !== "string" || data.userId !== userId || !socket.rooms.has(data.chatId)) return;
      const eventData = { ...data, userId };
      // Broadcast to chat room members
      socket.to(data.chatId).emit("user_stop_typing", eventData);
      // Also broadcast globally
      io.emit("user_stop_typing_global", eventData);
    });

    socket.on("get_online_users", (chatId: string) => {
      if (typeof chatId !== "string" || !socket.rooms.has(chatId)) return;
      const users = Array.from(onlineUsers.get(chatId) || []);
      socket.emit("online_users", { chatId, users });
    });

    socket.on("disconnect", () => {
      const userId = socket.data.userId as string | undefined;
      if (userId) {
        const sockets = userSockets.get(userId);
        if (sockets) {
          sockets.delete(socket.id);
          if (sockets.size === 0) {
            userSockets.delete(userId);
            io.emit("user_offline", { userId });
          }
        }
        onlineUsers.forEach((users, chatId) => {
          const otherSockets = userSockets.get(userId);
          const stillInChat = otherSockets
            ? Array.from(otherSockets).some((socketId) => io.sockets.sockets.get(socketId)?.rooms.has(chatId))
            : false;
          if (!stillInChat && users.delete(userId)) {
            io.to(chatId).emit("user_left", { userId, chatId });
          }
        });
        console.log(`👤 User disconnected: ${userId}`);
      }
      console.log(`🔌 Socket disconnected: ${socket.id}`);
    });
  });

  // Graceful shutdown
  process.on("SIGTERM", () => {
    console.log("SIGTERM received. Shutting down gracefully...");
    io.close();
    httpServer.close(() => {
      console.log("Server closed");
      process.exit(0);
    });
  });

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
    console.log(`> Socket.IO server running on same port`);
    console.log(`> Environment: ${dev ? "development" : "production"}`);
  });
});
