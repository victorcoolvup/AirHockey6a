import { NextResponse } from "next/server";
import { subscribeToRoom } from "@/server/room-manager";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CODE_RE = /^[A-Z0-9]{4,8}$/;

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const normalized = code.trim().toUpperCase();
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";

  if (!CODE_RE.test(normalized) || !token || token.length > 64) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let closed = false;

  const queued: Uint8Array[] = [];
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;

  const send = (event: string, data: unknown) => {
    if (closed) return;
    const chunk = encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    if (controllerRef) {
      try {
        controllerRef.enqueue(chunk);
      } catch {
        closed = true;
        unsubscribe?.();
      }
    } else {
      queued.push(chunk);
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    unsubscribe?.();
    try {
      controllerRef?.close();
    } catch {
      // Already closed
    }
  };

  const sub = await subscribeToRoom(normalized, token, send, close);
  if (!sub.ok) {
    const status = sub.error === "not_found" ? 404 : 401;
    return NextResponse.json({ error: sub.error }, { status });
  }
  unsubscribe = sub.unsubscribe;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      // Flush initial comment + queued init/meta events
      controller.enqueue(encoder.encode(": connected\n\n"));
      for (const chunk of queued) {
        controller.enqueue(chunk);
      }
      queued.length = 0;

      req.signal.addEventListener("abort", () => {
        close();
      });
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
