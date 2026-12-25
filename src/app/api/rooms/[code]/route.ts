import { NextResponse } from "next/server";
import { getRoomSnapshot } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CODE_RE = /^[A-Z0-9]{4,8}$/;

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const normalized = code.trim().toUpperCase();
  if (!CODE_RE.test(normalized)) {
    return NextResponse.json({ error: "Invalid room code" }, { status: 400 });
  }

  try {
    const snapshot = await getRoomSnapshot(normalized);
    if (!snapshot) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error("GET /api/rooms/[code] failed:", err);
    return NextResponse.json({ error: "Failed to load room" }, { status: 500 });
  }
}
