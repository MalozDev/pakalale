import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCached, setCache } from "@/lib/cache";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedLimit = Number.parseInt(searchParams.get("limit") || "10", 10);
    const requestedDays = Number.parseInt(searchParams.get("days") || "7", 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(50, Math.max(1, requestedLimit)) : 10;
    const days = Number.isFinite(requestedDays) ? Math.min(90, Math.max(1, requestedDays)) : 7;

    const cacheKey = `trending:${limit}:${days}`;
    const cached = getCached(cacheKey);
    if (cached) return NextResponse.json(cached);

    // Aggregate trending searches — only include queries that returned results
    const trending = await prisma.$queryRaw<Array<{ query: string; count: bigint; lastSearched: Date }>>`
      SELECT LOWER("query") AS query,
             COUNT(*) AS count,
             MAX("timestamp") AS "lastSearched"
      FROM "search_history"
      WHERE "timestamp" >= NOW() - (${days} * INTERVAL '1 day')
        AND "result_count" > 0
      GROUP BY LOWER("query")
      ORDER BY count DESC, "lastSearched" DESC
      LIMIT ${limit}
    `;

    const result = {
      trending: trending.map((t) => ({
        query: t.query,
        count: Number(t.count),
        lastSearched: t.lastSearched,
      })),
    };
    setCache(cacheKey, result, 30_000); // 30s cache
    return NextResponse.json(result);
  } catch (error) {
    console.error("Trending GET error:", error);
    return NextResponse.json({ error: "Failed to fetch trending searches" }, { status: 500 });
  }
}
