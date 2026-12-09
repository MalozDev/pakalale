import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { createRealtimeToken, realtimeTokenTtl } from "@/lib/realtime/token";

export const dynamic = "force-dynamic";

/**
 * GET /api/realtime/token
 *
 * Hands the signed-in browser a short-lived Supabase JWT so it can join its
 * private Realtime channels. The user's identity comes from the session cookie,
 * never from the request body.
 */
export async function GET(request: NextRequest) {
  const session = await getSessionUser(request);
  if (!session) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const token = createRealtimeToken(session.id);
  if (!token) {
    return NextResponse.json(
      { error: "Realtime is not configured: SUPABASE_JWT_SECRET is missing" },
      { status: 501 }
    );
  }

  return NextResponse.json(
    { token, expiresIn: realtimeTokenTtl() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
