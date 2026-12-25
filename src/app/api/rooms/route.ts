import { NextResponse } from "next/server";
import { z } from "zod";
import { createRoom, listOpenRooms } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const createRoomSchema = z.object({
  hostName: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, "").trim()),
  targetScore: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(7),
  isPublic: z.boolean().default(true),
});

export async function GET() {
  try {
    const rooms = await listOpenRooms();
    return NextResponse.json({ rooms });
  } catch (err) {
    console.error("GET /api/rooms failed:", err);
    return NextResponse.json(
      { error: "Failed to load open rooms" },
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

  const parsed = createRoomSchema.safeParse(body);
  if (!parsed.success || !parsed.data.hostName) {
    return NextResponse.json(
      { error: "Invalid room parameters" },
      { status: 400 }
    );
  }

  try {
    const result = await createRoom(parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error("POST /api/rooms failed:", err);
    return NextResponse.json(
      { error: "Failed to create room" },
      { status: 500 }
    );
  }
}
