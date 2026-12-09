"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { cleanupChannel, openPrivateChannel, type PrivateChannel } from "@/lib/realtime/client";
import { chatTopic, TYPING_TOPIC } from "@/lib/realtime/topics";

interface UseSocketOptions {
  userId?: string;
  chatId?: string;
  onMessage?: (message: SocketMessage) => void;
  onTyping?: (data: { chatId: string; userId: string; userName: string }) => void;
  onStopTyping?: (data: { chatId: string; userId: string }) => void;
  onUserJoined?: (data: { chatId: string; userId: string }) => void;
  onUserLeft?: (data: { chatId: string; userId: string }) => void;
}

export interface SocketMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  content: string;
  type: string;
  timestamp: string;
  recipientId?: string;
  recipientIds?: string[];
}

/**
 * Live conversation channel (`chat:<chatId>`).
 *
 * Subscribes to a private Supabase channel that carries new messages, typing
 * indicators and presence for the conversation currently on screen. Server
 * broadcasts arrive as `broadcast` events; who is in the chat comes from
 * Realtime Presence.
 */
export function useSocket({
  userId,
  chatId,
  onMessage,
  onTyping,
  onStopTyping,
  onUserJoined,
  onUserLeft,
}: UseSocketOptions) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);

  // Handlers change on every render in the chat pages. Keep them in a ref so
  // the subscription is only torn down when the conversation changes.
  const handlersRef = useRef({ onMessage, onTyping, onStopTyping, onUserJoined, onUserLeft });
  useEffect(() => {
    handlersRef.current = { onMessage, onTyping, onStopTyping, onUserJoined, onUserLeft };
  }, [onMessage, onTyping, onStopTyping, onUserJoined, onUserLeft]);

  useEffect(() => {
    // Cleanup from the previous run already reset the connection state, so a
    // signed-out or closed conversation needs no extra setState here.
    if (!userId || !chatId) return;

    // The presence key is the user id so `presenceState()` can be read straight
    // into the online-user list for this conversation.
    const opened: PrivateChannel | null = openPrivateChannel(chatTopic(chatId), {
      presence: { key: userId },
    });
    if (!opened) return;

    const { channel } = opened;
    channelRef.current = channel;

    // Second channel so the chat list can show "typing…" for conversations the
    // user is not viewing (the per-chat channel only reaches open chats).
    const openedTyping = openPrivateChannel(TYPING_TOPIC);
    typingChannelRef.current = openedTyping?.channel ?? null;
    openedTyping?.channel.subscribe();

    channel
      .on("broadcast", { event: "new_message" }, ({ payload }) => {
        handlersRef.current.onMessage?.(payload as SocketMessage);
      })
      .on("broadcast", { event: "user_typing" }, ({ payload }) => {
        const data = payload as { chatId: string; userId: string; userName: string };
        if (!data || data.userId === userId) return;
        handlersRef.current.onTyping?.(data);
      })
      .on("broadcast", { event: "user_stop_typing" }, ({ payload }) => {
        const data = payload as { chatId: string; userId: string };
        if (!data || data.userId === userId) return;
        handlersRef.current.onStopTyping?.(data);
      })
      .on("presence", { event: "sync" }, () => {
        setOnlineUsers(Object.keys(channel.presenceState()));
      })
      .on("presence", { event: "join" }, ({ key }) => {
        setOnlineUsers((prev) => (prev.includes(key) ? prev : [...prev, key]));
        handlersRef.current.onUserJoined?.({ chatId, userId: key });
      })
      .on("presence", { event: "leave" }, ({ key }) => {
        setOnlineUsers((prev) => prev.filter((id) => id !== key));
        handlersRef.current.onUserLeft?.({ chatId, userId: key });
      })
      .subscribe((status) => {
        const connected = status === "SUBSCRIBED";
        setIsConnected(connected);
        if (connected) {
          void channel.track({ userId, joinedAt: new Date().toISOString() });
        }
      });

    return () => {
      channelRef.current = null;
      typingChannelRef.current = null;
      setIsConnected(false);
      setOnlineUsers([]);
      void cleanupChannel(opened);
      void cleanupChannel(openedTyping);
    };
  }, [userId, chatId]);

  const startTyping = useCallback(
    (userName: string) => {
      const channel = channelRef.current;
      if (!channel || !userId || !chatId) return;
      const payload = { chatId, userId, userName };
      void channel.send({ type: "broadcast", event: "user_typing", payload });
      void typingChannelRef.current?.send({ type: "broadcast", event: "user_typing", payload });
    },
    [userId, chatId]
  );

  const stopTyping = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !userId || !chatId) return;
    const payload = { chatId, userId };
    void channel.send({ type: "broadcast", event: "user_stop_typing", payload });
    void typingChannelRef.current?.send({ type: "broadcast", event: "user_stop_typing", payload });
  }, [userId, chatId]);

  return {
    isConnected,
    onlineUsers,
    startTyping,
    stopTyping,
  };
}
