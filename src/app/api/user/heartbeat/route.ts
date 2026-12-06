import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { invalidateCache } from "@/lib/cache";

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

    const now = new Date();
    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { lastActiveAt: true },
    });
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const elapsedSeconds = Math.floor((now.getTime() - user.lastActiveAt.getTime()) / 1000);
    await prisma.user.updateMany({
      where: { id: session.id, lastActiveAt: user.lastActiveAt },
      data: {
        lastActiveAt: now,
        ...(elapsedSeconds > 0 && elapsedSeconds <= 90
          ? { activeSeconds: { increment: elapsedSeconds } }
          : {}),
      },
    });

    invalidateCache(`profile:${session.id}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Heartbeat error:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
