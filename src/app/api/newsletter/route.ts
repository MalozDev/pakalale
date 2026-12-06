import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
    }

    // Upsert so subscribing twice is not an error or a way to probe the list.
    await prisma.newsletterSubscriber.upsert({
      where: { email: address },
      create: { email: address },
      update: {},
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Newsletter POST error:", error);
    return NextResponse.json({ error: "Could not subscribe" }, { status: 500 });
  }
}
