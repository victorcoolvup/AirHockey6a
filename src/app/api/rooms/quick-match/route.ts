import { NextResponse } from "next/server";
import { z } from "zod";
import { quickMatch } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const quickMatchSchema = z.object({
  playerName: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, "").trim()),
  targetScore: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(7),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = quickMatchSchema.safeParse(body);
  if (!parsed.success || !parsed.data.playerName) {
    return NextResponse.json(
      { error: "Invalid player name or target score" },
      { status: 400 }
    );
  }

  try {
    const result = await quickMatch(parsed.data);
    return NextResponse.json(result, { status: result.matched ? 200 : 201 });
  } catch (err) {
    console.error("POST /api/rooms/quick-match failed:", err);
    return NextResponse.json({ error: "Quick match failed" }, { status: 500 });
  }
}
