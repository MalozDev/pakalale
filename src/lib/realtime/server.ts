import { chatTopic, userTopic } from "@/lib/realtime/topics";

/**
 * Server-side Realtime fan-out.
 *
 * Uses the Realtime REST broadcast endpoint instead of opening a WebSocket per
 * call, so a serverless request can fan out to many channels and exit.
 * See https://supabase.com/docs/guides/realtime/broadcast#broadcast-using-the-rest-api
 */

function realtimeConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/+$/, ""), key };
}

let warnedMissingConfig = false;

function missingConfig() {
  if (!warnedMissingConfig) {
    console.warn(
      "[realtime] NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required to push realtime events; skipping."
    );
    warnedMissingConfig = true;
  }
}

/**
 * Send one broadcast event to one private topic. Failures are logged rather
 * than thrown: a dropped realtime event must never fail the API request that
 * produced it (the client will still see the data on its next fetch).
 */
export async function broadcast(topic: string, event: string, payload: unknown): Promise<void> {
  const config = realtimeConfig();
  if (!config) {
    missingConfig();
    return;
  }

  const endpoint = `${config.url}/realtime/v1/api/broadcast/${topic}/events/${event}?private=true`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      console.error(
        `[realtime] broadcast to ${topic} failed: ${response.status} ${await response.text().catch(() => "")}`
      );
    }
  } catch (error) {
    console.error(`[realtime] broadcast to ${topic} failed:`, error);
  }
}

/** Deliver an event to every one of the given users' personal channels. */
export async function broadcastToUsers(
  userIds: Iterable<string>,
  event: string,
  payload: unknown
): Promise<void> {
  const unique = [...new Set(userIds)].filter(Boolean);
  await Promise.all(unique.map((userId) => broadcast(userTopic(userId), event, payload)));
}

/** Deliver an event to one user's personal channel. */
export async function broadcastToUser(userId: string, event: string, payload: unknown) {
  await broadcast(userTopic(userId), event, payload);
}

/** Deliver an event to everyone currently listening to a conversation. */
export async function broadcastToChat(chatId: string, event: string, payload: unknown) {
  await broadcast(chatTopic(chatId), event, payload);
}
