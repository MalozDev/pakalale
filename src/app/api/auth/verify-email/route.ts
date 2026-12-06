import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashEmailToken } from "@/lib/authTokens";
import { setSessionCookie } from "@/lib/session";
import { toClientUser } from "@/lib/authUser";

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
    if (typeof token !== "string" || token.length < 32) {
      return NextResponse.json({ error: "This link is not valid." }, { status: 400 });
    }

    const now = new Date();
    const user = await prisma.$transaction(async (tx) => {
      const authToken = await tx.authToken.findFirst({
        where: {
          tokenHash: hashEmailToken(token),
          purpose: "EmailVerification",
          consumedAt: null,
          expiresAt: { gt: now },
        },
      });
      if (!authToken) return null;

      const claimed = await tx.authToken.updateMany({
        where: { id: authToken.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) return null;

      return tx.user.update({
        where: { id: authToken.userId },
        data: { emailVerifiedAt: now, emailVerificationSentAt: null },
      });
    });

    if (!user) {
      return NextResponse.json({ error: "This link has expired or was already used." }, { status: 400 });
    }

    const response = NextResponse.json({ user: toClientUser(user) });
    setSessionCookie(request, response, user.id);
    return response;
  } catch (error) {
    console.error("Verify email error:", error);
    return NextResponse.json({ error: "Could not verify email" }, { status: 500 });
  }
}