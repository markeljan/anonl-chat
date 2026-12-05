import { requireBoardGrant } from "@/lib/board/access";
import {
  emitRotationTick, getStreamHealth, recentBoardEvents, subscribeBoardEvents,
} from "@/lib/board/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const enc = new TextEncoder();
function sse(event: string, data: unknown): Uint8Array {
  return enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

let subscribers = 0;
let rotationTimer: ReturnType<typeof setInterval> | undefined;
let rotation = 0;

export async function GET(request: Request): Promise<Response> {
  const access = await requireBoardGrant(request);
  if (access instanceof Response) return access;
  const replay = Number(new URL(request.url).searchParams.get("replay") ?? 20);
  const expires = Date.parse(access.grant.expiresAt);
  let cleanup: () => void;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const evt of recentBoardEvents(Number.isFinite(replay) ? replay : 20)) {
        controller.enqueue(sse("board", evt));
      }
      controller.enqueue(sse("health", getStreamHealth()));
      const unsubscribe = subscribeBoardEvents(evt => {
        if (Date.now() < expires) controller.enqueue(sse("board", evt));
      });
      subscribers++;
      rotationTimer ??= setInterval(() => emitRotationTick(rotation++), 5_000);
      const heartbeat = setInterval(() => controller.enqueue(sse("ping", { t: Date.now() })), 15_000);
      const close = () => {
        cleanup();
        controller.close();
      };
      const expiry = setTimeout(close, Math.max(0, expires - Date.now()));
      cleanup = () => {
        request.signal.removeEventListener("abort", close);
        unsubscribe();
        clearInterval(heartbeat);
        clearTimeout(expiry);
        if (--subscribers === 0) {
          clearInterval(rotationTimer);
          rotationTimer = undefined;
        }
      };
      if (request.signal.aborted) close();
      else request.signal.addEventListener("abort", close, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      ...access.headers,
      "content-type": "text/event-stream",
      "cache-control": "private, no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
