import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { toClientUser } from "@/lib/authUser";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const profile = await prisma.user.findUnique({ where: { id: user.id } });
    if (!profile || profile.status === "Suspended") {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }
    return NextResponse.json({ user: toClientUser(profile) });
  } catch (error) {
    console.error("Session check error:", error);
    return NextResponse.json({ error: "Could not check session" }, { status: 500 });
  }
}
