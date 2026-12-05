import {
  emitRotationTick,
  getStreamHealth,
  recentBoardEvents,
  subscribeBoardEvents,
} from "@/lib/board/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const enc = new TextEncoder();

function sse(event: string, data: unknown): Uint8Array {
  return enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const replay = Number(url.searchParams.get("replay") ?? 20);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Replay the recent ring buffer so late joiners see context.
      for (const evt of recentBoardEvents(Number.isFinite(replay) ? replay : 20)) {
        controller.enqueue(sse("board", evt));
      }
      controller.enqueue(sse("health", getStreamHealth()));

      const unsubscribe = subscribeBoardEvents((evt) => {
        try {
          controller.enqueue(sse("board", evt));
        } catch {
          // stream already closed
        }
      });

      // Heartbeat + demo tick rotation keep the feed alive when quiet.
      let rotation = 0;
      const keepalive = setInterval(() => {
        try {
          controller.enqueue(sse("ping", { t: Date.now() }));
        } catch {
          // closed
        }
      }, 15_000);
      const ticker = setInterval(() => {
        try {
          emitRotationTick(rotation++);
        } catch {
          // ignore
        }
      }, 5_000);

      const cleanup = () => {
        unsubscribe();
        clearInterval(keepalive);
        clearInterval(ticker);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      // consumer disconnected
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
