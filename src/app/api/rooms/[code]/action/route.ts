import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRoomAction } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const actionSchema = z.object({
  token: z.string().min(1).max(64),
  action: z.enum(["rematch", "leave", "emote"]),
  emote: z.enum(["nice", "fire", "whoa", "gg"]).optional(),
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

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  try {
    const res = await handleRoomAction({
      code,
      token: parsed.data.token,
      action: parsed.data.action,
      emote: parsed.data.emote,
    });
    if (!res.ok) {
      const status =
        res.error === "not_found" ? 404 : res.error === "unauthorized" ? 401 : 409;
      return NextResponse.json({ error: res.error }, { status });
    }
    return NextResponse.json({ ok: true, meta: res.meta });
  } catch (err) {
    console.error("POST /api/rooms/[code]/action failed:", err);
    return NextResponse.json({ error: "Action failed" }, { status: 500 });
  }
}
