import jwt from "jsonwebtoken";
import type { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const SESSION_COOKIE = "pakalale-session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days, in seconds
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SessionUser {
  id: string;
  role: "customer" | "shop_owner" | "admin";
}

function sessionSecret() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is required to sign sessions");
  return secret;
}

export function cookieOptions(request: NextRequest) {
  // Follow the real scheme (nginx sets the header) so HTTP dev and HTTPS prod both work.
  const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
  // Use "strict" for same-site only, but we need to allow document proxy viewing from iframes.
  // We'll set the cookie with "lax" and ensure the document proxy explicitly passes credentials.
  return {
    httpOnly: true,
    sameSite: proto === "https" ? "none" as const : "lax" as const,
    secure: proto === "https",
    path: "/",
  };
}

export function setSessionCookie(request: NextRequest, response: NextResponse, userId: string) {
  const token = jwt.sign({ iat: Math.ceil(Date.now() / 1000) }, sessionSecret(), {
    algorithm: "HS256",
    subject: userId,
    expiresIn: SESSION_MAX_AGE,
  });
  response.cookies.set(SESSION_COOKIE, token, { ...cookieOptions(request), maxAge: SESSION_MAX_AGE });
}

export function clearSessionCookie(request: NextRequest, response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(request), maxAge: 0 });
}

/**
 * The verified caller, or null. The role comes from the database so a deleted
 * account, suspended user, or a changed role takes effect immediately.
 */
export async function getSessionUserFromToken(token?: string): Promise<SessionUser | null> {
  if (!token) return null;

  let userId: string | undefined;
  let issuedAt: number | undefined;
  try {
    const payload = jwt.verify(token, sessionSecret(), { algorithms: ["HS256"] });
    if (typeof payload === "string") return null;
    userId = payload.sub;
    issuedAt = payload.iat;
  } catch {
    return null;
  }
  if (!userId || typeof issuedAt !== "number") return null;

  if (!UUID_PATTERN.test(userId)) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, status: true, passwordChangedAt: true },
  });
  if (!user || user.status === "Suspended") return null;
  if (user.passwordChangedAt && issuedAt < Math.ceil(user.passwordChangedAt.getTime() / 1000)) return null;

  const role = { Customer: "customer", ShopOwner: "shop_owner", Admin: "admin" }[user.role] as SessionUser["role"];
  return { id: user.id, role };
}

export async function getSessionUser(request: NextRequest): Promise<SessionUser | null> {
  return getSessionUserFromToken(request.cookies.get(SESSION_COOKIE)?.value);
}
