import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { getSessionUser } from "@/lib/session";
import User from "@/models/User";
import { invalidateCache } from "@/lib/cache";

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionUser(request);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await connectToDatabase();
    const now = new Date();
    await User.updateOne(
      { _id: session.id },
      [
        {
          $set: {
            activeSeconds: {
              $let: {
                vars: {
                  elapsedMs: {
                    $subtract: [now, { $ifNull: ["$lastActiveAt", now] }],
                  },
                },
                in: {
                  $add: [
                    { $ifNull: ["$activeSeconds", 0] },
                    {
                      $cond: [
                        {
                          $and: [
                            { $gt: ["$$elapsedMs", 0] },
                            { $lte: ["$$elapsedMs", 90_000] },
                          ],
                        },
                        { $divide: ["$$elapsedMs", 1000] },
                        0,
                      ],
                    },
                  ],
                },
              },
            },
            lastActiveAt: now,
          },
        },
      ]
    );
    invalidateCache(`profile:${session.id}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Heartbeat error:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
