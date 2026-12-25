import { NextResponse } from "next/server";
import { z } from "zod";
import { applyRoomInput } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const inputSchema = z.object({
  token: z.string().min(1).max(64),
  x: z.number().finite().min(-200).max(800),
  y: z.number().finite().min(-200).max(1200),
  seq: z.number().int().min(0).max(1_000_000_000),
  t: z.number().finite(),
  dash: z
    .object({
      dx: z.number().finite().min(-2).max(2),
      dy: z.number().finite().min(-2).max(2),
    })
    .nullable()
    .optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const res = applyRoomInput({
    code,
    token: parsed.data.token,
    x: parsed.data.x,
    y: parsed.data.y,
    seq: parsed.data.seq,
    t: parsed.data.t,
    dash: parsed.data.dash ?? null,
  });

  if (!res.ok) {
    return NextResponse.json(
      { error: res.error },
      { status: res.error === "not_found" ? 404 : 401 }
    );
  }

  return NextResponse.json({ ok: true, st: res.serverTime });
}
