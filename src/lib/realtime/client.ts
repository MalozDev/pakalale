import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser-side Realtime client.
 *
 * The Supabase client is created once per tab. `accessToken` is called by the
 * SDK whenever it needs to (re)authenticate the WebSocket, including after a
 * reconnect, so the short-lived realtime JWT never has to be managed by hand.
 */

const TOKEN_ENDPOINT = "/api/realtime/token";

let client: SupabaseClient | null = null;
let cachedToken: { token: string; expiresAt: number } | null = null;
let inflightToken: Promise<string | null> | null = null;
let warnedMissingConfig = false;

async function fetchRealtimeToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt - 60_000 > Date.now()) return cachedToken.token;
  if (inflightToken) return inflightToken;

  inflightToken = (async () => {
    try {
      const response = await fetch(TOKEN_ENDPOINT, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        console.warn(`[realtime] could not obtain a channel token (${response.status})`);
        return null;
      }
      const body = (await response.json()) as { token?: string; expiresIn?: number };
      if (!body.token) return null;
      cachedToken = {
        token: body.token,
        expiresAt: Date.now() + (body.expiresIn ?? 3600) * 1000,
      };
      return body.token;
    } catch (error) {
      console.error("[realtime] could not obtain a channel token:", error);
      return null;
    } finally {
      inflightToken = null;
    }
  })();

  return inflightToken;
}

export function getRealtimeClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    if (!warnedMissingConfig) {
      console.warn(
        "[realtime] NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set; realtime features are disabled."
      );
      warnedMissingConfig = true;
    }
    return null;
  }

  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    accessToken: fetchRealtimeToken,
  });

  return client;
}

export interface PrivateChannel {
  supabase: SupabaseClient;
  channel: RealtimeChannel;
}

/**
 * Create (but do not subscribe) a private channel. Callers add handlers and
 * then `subscribe()`, and must call `cleanupChannel` on unmount.
 */
export function openPrivateChannel(
  topic: string,
  config: { presence?: { key?: string } } = {}
): PrivateChannel | null {
  const supabase = getRealtimeClient();
  if (!supabase) return null;
  const channel = supabase.channel(topic, { config: { private: true, ...config } });
  return { supabase, channel };
}

export async function cleanupChannel(opened: PrivateChannel | null) {
  if (!opened) return;
  try {
    await opened.supabase.removeChannel(opened.channel);
  } catch (error) {
    console.error("[realtime] channel cleanup failed:", error);
  }
}
