import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { highScores } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const submitScoreSchema = z.object({
  matchKey: z
    .string()
    .trim()
    .min(6)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  playerName: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, "").trim()),
  mode: z.enum(["ai", "local2p"]),
  difficulty: z.enum(["easy", "normal", "hard"]).nullable().optional(),
  score: z.number().int().min(0).max(60000),
  goalsFor: z.number().int().min(0).max(10),
  goalsAgainst: z.number().int().min(0).max(10),
  won: z.boolean(),
  maxSpeedKmh: z.number().int().min(0).max(200),
  bestRally: z.number().int().min(0).max(200),
  durationSec: z.number().int().min(1).max(3600),
});

export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") ?? "all";
  const limitRaw = Number(url.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(50, Math.floor(limitRaw)))
    : 20;

  try {
    const validMode =
      mode === "ai" || mode === "online" || mode === "local2p" ? mode : null;

    const rows = validMode
      ? await db
          .select()
          .from(highScores)
          .where(eq(highScores.mode, validMode))
          .orderBy(desc(highScores.score), desc(highScores.createdAt))
          .limit(limit)
      : await db
          .select()
          .from(highScores)
          .orderBy(desc(highScores.score), desc(highScores.createdAt))
          .limit(limit);

    return NextResponse.json({
      scores: rows.map((r) => ({
        id: r.id,
        matchKey: r.matchKey,
        playerName: r.playerName,
        mode: r.mode,
        difficulty: r.difficulty,
        score: r.score,
        goalsFor: r.goalsFor,
        goalsAgainst: r.goalsAgainst,
        won: r.won,
        maxSpeedKmh: r.maxSpeedKmh,
        bestRally: r.bestRally,
        durationSec: r.durationSec,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /api/scores failed:", err);
    return NextResponse.json(
      { error: "Failed to load leaderboard" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = submitScoreSchema.safeParse(body);
  if (!parsed.success || !parsed.data.playerName) {
    return NextResponse.json(
      { error: "Invalid score submission" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  // Basic server-side sanity check: score cannot wildly exceed plausible ceiling for goals/rally
  const maxPlausible =
    12000 + d.goalsFor * 3800 + d.bestRally * 200 + (d.won ? 8000 : 0);
  if (d.score > maxPlausible || (d.won && d.goalsFor <= d.goalsAgainst)) {
    return NextResponse.json(
      { error: "Score failed validation" },
      { status: 400 }
    );
  }

  try {
    const existing = await db
      .select()
      .from(highScores)
      .where(eq(highScores.matchKey, d.matchKey))
      .limit(1);

    if (existing.length > 0) {
      const row = existing[0];
      // Allow updating only the player's display callsign on their own un-seeded local submission
      if (row.mode !== "online" && !row.matchKey.startsWith("seed-")) {
        const [updated] = await db
          .update(highScores)
          .set({ playerName: d.playerName })
          .where(eq(highScores.id, row.id))
          .returning();
        return NextResponse.json({
          entry: { ...updated, createdAt: updated.createdAt.toISOString() },
          duplicate: true,
        });
      }
      return NextResponse.json({
        entry: { ...row, createdAt: row.createdAt.toISOString() },
        duplicate: true,
      });
    }

    const [inserted] = await db
      .insert(highScores)
      .values({
        matchKey: d.matchKey,
        playerName: d.playerName,
        mode: d.mode,
        difficulty: d.mode === "ai" ? (d.difficulty ?? "normal") : null,
        score: d.score,
        goalsFor: d.goalsFor,
        goalsAgainst: d.goalsAgainst,
        won: d.won,
        maxSpeedKmh: d.maxSpeedKmh,
        bestRally: d.bestRally,
        durationSec: d.durationSec,
      })
      .returning();

    return NextResponse.json(
      {
        entry: { ...inserted, createdAt: inserted.createdAt.toISOString() },
        duplicate: false,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/scores failed:", err);
    return NextResponse.json(
      { error: "Failed to save score" },
      { status: 500 }
    );
  }
}
