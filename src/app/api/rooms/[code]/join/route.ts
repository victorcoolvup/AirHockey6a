import { NextResponse } from "next/server";
import { z } from "zod";
import { joinRoom } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CODE_RE = /^[A-Z0-9]{4,8}$/;

const joinSchema = z.object({
  playerName: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, "").trim()),
  token: z.string().max(64).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const normalized = code.trim().toUpperCase();
  if (!CODE_RE.test(normalized)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = joinSchema.safeParse(body);
  if (!parsed.success || !parsed.data.playerName) {
    return NextResponse.json({ error: "Invalid player name" }, { status: 400 });
  }

  try {
    const res = await joinRoom({
      code: normalized,
      playerName: parsed.data.playerName,
      existingToken: parsed.data.token,
    });
    if (!res.ok) {
      const status = res.error === "not_found" ? 404 : 409;
      return NextResponse.json({ error: res.error }, { status });
    }
    return NextResponse.json({
      code: res.code,
      seat: res.seat,
      token: res.token,
      meta: res.meta,
    });
  } catch (err) {
    console.error("POST /api/rooms/[code]/join failed:", err);
    return NextResponse.json({ error: "Failed to join room" }, { status: 500 });
  }
}
