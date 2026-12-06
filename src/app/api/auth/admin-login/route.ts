import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/session";
import { normalizeEmail } from "@/lib/authTokens";
import { toClientUser } from "@/lib/authUser";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = normalizeEmail(body.email);
    const { password } = body;

    if (!email || typeof password !== "string" || !password) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    if (user.role !== "Admin") {
      return NextResponse.json(
        { error: "Access denied. This portal is restricted to administrators." },
        { status: 403 }
      );
    }

    if (user.status === "Suspended") {
      return NextResponse.json(
        { error: "This administrator account has been suspended." },
        { status: 403 }
      );
    }

    if (!user.emailVerifiedAt) {
      return NextResponse.json(
        { error: "Admin account email is not verified." },
        { status: 403 }
      );
    }

    const response = NextResponse.json({ user: toClientUser(user) });
    setSessionCookie(request, response, user.id);
    return response;
  } catch (error) {
    console.error("Admin login error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
