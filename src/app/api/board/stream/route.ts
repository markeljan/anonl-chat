import "server-only";
import type { BoardStreamEvent } from "@/contracts";
import { requireBoardGrant } from "@/lib/board/access";
import {
  emitRotationTick, getStreamHealth, recentBoardEvents, subscribeBoardEvents,
} from "@/lib/board/event-bus";
import { acquireStreamPoller, fetchStreamEvents, LOOKBACK_MS } from "@/lib/board/stream-poller";
import { getValidDatabaseUrl } from "@/lib/db/neon";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Serverless duration cap; the stream ends a little earlier and the client reconnects. */
export const maxDuration = 60;

/** End each connection before the platform does; EventSource reconnects with Last-Event-ID. */
const MAX_STREAM_MS = 50_000;
const RETRY_MS = 2_000;
/** A reconnect never asks the database for more than this much history. */
const MAX_CATCH_UP_MS = 15 * 60_000;

const enc = new TextEncoder();

interface Cursor {
  ts: string;
  id: string;
}

/** SSE `id:` value: event timestamp plus event id, so "after" is a total order. */
function cursorToken(cursor: Cursor): string {
  return `${cursor.ts}|${cursor.id}`.replace(/[\r\n]/g, "");
}

function parseCursor(raw: string | null): Cursor | null {
  if (!raw || raw.length > 300) return null;
  const split = raw.indexOf("|");
  if (split < 0) return null;
  const ts = raw.slice(0, split);
  if (!Number.isFinite(Date.parse(ts))) return null;
  return { ts, id: raw.slice(split + 1) };
}

function isAfter(event: BoardStreamEvent, cursor: Cursor): boolean {
  return event.timestamp > cursor.ts || (event.timestamp === cursor.ts && event.id > cursor.id);
}

function sse(event: string, data: unknown, id?: string): Uint8Array {
  return enc.encode(`${id ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

let subscribers = 0;
let rotationTimer: ReturnType<typeof setInterval> | undefined;
let rotation = 0;

export async function GET(request: Request): Promise<Response> {
  const access = await requireBoardGrant(request);
  if (access instanceof Response) return access;
  const url = new URL(request.url);
  const replay = Number(url.searchParams.get("replay") ?? 20);
  const resumeFrom = parseCursor(request.headers.get("last-event-id") ?? url.searchParams.get("lastEventId"));
  const expires = Date.parse(access.grant.expiresAt);
  let cleanup: () => void = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let last: Cursor = { ts: new Date().toISOString(), id: "" };
      const sent = new Set<string>();
      const send = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          // the consumer went away; cleanup runs via abort/cancel
        }
      };
      const sendBoard = (evt: BoardStreamEvent) => {
        if (sent.has(evt.id) || Date.now() >= expires) return;
        sent.add(evt.id);
        // EventSource resends the id of the LAST event received, and polled events can be older
        // than local ones, so the id is this connection's running maximum: never moves backwards.
        if (isAfter(evt, last)) last = { ts: evt.timestamp, id: evt.id };
        send(sse("board", evt, cursorToken(last)));
      };

      // Buffer live events while the reconnect catch-up runs, then flush in order.
      let pending: BoardStreamEvent[] | null = [];
      const unsubscribe = subscribeBoardEvents(evt => {
        if (pending) pending.push(evt);
        else sendBoard(evt);
      });
      const releasePoller = acquireStreamPoller();
      subscribers++;
      rotationTimer ??= setInterval(() => emitRotationTick(rotation++), 5_000);
      const heartbeat = setInterval(() => send(sse("ping", { t: Date.now() })), 15_000);
      const close = () => {
        if (closed) return;
        cleanup();
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed by the consumer
        }
      };
      const lifetime = setTimeout(close, Math.max(0, Math.min(expires - Date.now(), MAX_STREAM_MS)));
      let cleaned = false;
      cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        request.signal.removeEventListener("abort", close);
        unsubscribe();
        releasePoller();
        clearInterval(heartbeat);
        clearTimeout(lifetime);
        if (--subscribers === 0) {
          clearInterval(rotationTimer);
          rotationTimer = undefined;
        }
      };
      if (request.signal.aborted) {
        close();
        return;
      }
      request.signal.addEventListener("abort", close, { once: true });

      send(enc.encode(`retry: ${RETRY_MS}\n\n`));
      if (resumeFrom) {
        // Reconnect: send only what the client has not seen, from this isolate's ring and, when
        // a database is configured, from rows other isolates wrote while it was disconnected.
        last = resumeFrom;
        const backlog = recentBoardEvents(500).filter(evt => isAfter(evt, resumeFrom));
        if (getValidDatabaseUrl()) {
          const fromMs = Math.max(Date.parse(resumeFrom.ts) - LOOKBACK_MS, Date.now() - MAX_CATCH_UP_MS);
          try {
            const { events } = await fetchStreamEvents({ messages: fromMs, bins: fromMs });
            for (const evt of events) {
              const full = evt as BoardStreamEvent;
              if (full.id && full.timestamp && isAfter(full, resumeFrom)) backlog.push(full);
            }
          } catch {
            // Catch-up is best effort; live events and the poller continue.
          }
        }
        backlog.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
        for (const evt of backlog) sendBoard(evt);
      } else {
        for (const evt of recentBoardEvents(Number.isFinite(replay) ? replay : 20)) sendBoard(evt);
      }
      const buffered = pending;
      pending = null;
      for (const evt of buffered) sendBoard(evt);
      // Always leave the client a cursor, even with no board events, so a reconnect resumes here
      // instead of replaying. An `id:` line with no data sets Last-Event-ID without an event.
      send(enc.encode(`id: ${cursorToken(last)}\n\n`));
      send(sse("health", getStreamHealth()));
    },
    cancel() {
      cleanup();
    },
  });

  const headers = new Headers(access.headers);
  headers.set("content-type", "text/event-stream");
  headers.set("cache-control", "private, no-store, no-transform");
  headers.set("x-accel-buffering", "no");

  return new Response(stream, { headers });
}
