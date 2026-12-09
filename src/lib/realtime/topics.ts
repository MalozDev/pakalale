/**
 * Supabase Realtime channel names.
 *
 * Every topic is a private channel: only clients that present a verified
 * Supabase JWT can join, and the RLS policies in
 * `supabase/migrations/0001_realtime_authorization.sql` decide which topics a
 * given user is allowed to read.
 */

/** Personal channel for a single user (notifications, order updates, chat badges). */
export function userTopic(userId: string) {
  return `user:${userId}`;
}

/** One conversation. Carries live messages, typing indicators and presence. */
export function chatTopic(chatId: string) {
  return `chat:${chatId}`;
}

/**
 * File upload progress and completion notifications.
 * Allows clients to track the status of file uploads in real-time.
 */
export function uploadTopic(userId: string) {
  return `upload:${userId}`;
}

/** App-wide online/offline presence. */
export const PRESENCE_TOPIC = "presence:online";

/**
 * Typing fan-out for the conversation list, which shows "typing…" for chats the
 * user is not currently viewing. Matches the old Socket.IO behaviour, where
 * typing was broadcast to every connected client.
 */
export const TYPING_TOPIC = "typing:global";

/**
 * Global feed for broadcasting events, updates, or messages to all users.
 * Suitable for announcements or other public information.
 */
export const FEED_TOPIC = "feed:global";
