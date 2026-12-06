import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/adminAuth";
import User from "@/models/User";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request, "users:read");
    if (auth.response) return auth.response;

    await connectToDatabase();
    const body = await request.json();
    const requestedIds: unknown =
      body && typeof body === "object" ? (body as { userIds?: unknown }).userIds : undefined;

    if (
      !Array.isArray(requestedIds) ||
      requestedIds.length > 2000 ||
      !requestedIds.every(
        (id): id is string => typeof id === "string" && mongoose.isValidObjectId(id)
      )
    ) {
      return NextResponse.json({ error: "Invalid online user IDs" }, { status: 400 });
    }

    const userIds = [...new Set(requestedIds)];
    if (userIds.length === 0) {
      return NextResponse.json({ users: [] });
    }

    const users = await User.find({ _id: { $in: userIds } })
      .select("firstName lastName role")
      .lean();

    return NextResponse.json({
      users: users.map((user) => ({
        id: user._id.toString(),
        name: `${user.firstName} ${user.lastName}`.trim(),
        role: user.role,
      })),
    });
  } catch (error) {
    console.error("Admin online users error:", error);
    return NextResponse.json({ error: "Failed to fetch online users" }, { status: 500 });
  }
}
