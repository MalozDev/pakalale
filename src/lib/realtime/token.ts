import jwt from "jsonwebtoken";

const REALTIME_TOKEN_TTL_SECONDS = 60 * 60; // 1 hour

/**
 * Mint a short-lived Supabase-compatible JWT for Realtime.
 *
 * The app authenticates users itself (the `pakalale-session` cookie), so
 * Supabase cannot know who is connecting. Realtime Authorization only needs a
 * token the project accepts, so the signed-in user's id is placed in `sub` and
 * the RLS policies on `realtime.messages` compare it with `auth.uid()`.
 *
 * Requires the project's legacy JWT secret (Dashboard → Project Settings → API
 * → JWT Settings). Projects that have switched to asymmetric signing keys must
 * either keep the legacy secret for Realtime or rely on Supabase Auth instead.
 */
export function createRealtimeToken(userId: string): string | null {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) return null;

  return jwt.sign({ role: "authenticated", aud: "authenticated" }, secret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: REALTIME_TOKEN_TTL_SECONDS,
  });
}

export function realtimeTokenTtl() {
  return REALTIME_TOKEN_TTL_SECONDS;
}
