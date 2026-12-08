/**
 * A minimal local stand-in for Neon's WebSocket proxy, so the Neon serverless `Pool` (used by
 * src/lib/rewards/store.ts) can reach a throwaway Postgres. The app uses it only when
 * NEON_LOCAL_WS_PROXY is a loopback host:port (see applyLocalNeonPoolConfig in src/lib/db/neon.ts).
 *
 * Each WebSocket at /v1?address=host:port is piped byte for byte to a TCP connection to that
 * address. The Postgres wire protocol runs unchanged inside it (no TLS: forceDisablePgSSL). Only
 * loopback addresses are accepted. Not Neon's real proxy: no auth, no SNI routing, no TLS.
 */
import { connect, type Socket } from "node:net";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

interface Conn {
  socket?: Socket;
  pending: Buffer[];
}

export async function startNeonWsProxy(port: number): Promise<{ address: string; stop: () => Promise<void>; connections: () => number }> {
  let opened = 0;
  const server = Bun.serve<Conn>({
    hostname: "127.0.0.1",
    port,
    fetch(req, srv) {
      const url = new URL(req.url);
      const address = url.searchParams.get("address") ?? "";
      const sep = address.lastIndexOf(":");
      const host = address.slice(0, sep);
      const targetPort = Number(address.slice(sep + 1));
      if (url.pathname !== "/v1" || !LOOPBACK.has(host) || !Number.isInteger(targetPort)) {
        return new Response("loopback addresses only", { status: 400 });
      }
      // `open` runs inside upgrade(), so the TCP socket must exist first.
      const conn: Conn = { pending: [], socket: connect({ host: host === "localhost" ? "127.0.0.1" : host, port: targetPort }) };
      if (!srv.upgrade(req, { data: conn })) {
        conn.socket?.destroy();
        return new Response("expected a WebSocket", { status: 426 });
      }
      opened += 1;
      return undefined;
    },
    websocket: {
      open(ws) {
        const conn = ws.data;
        const socket = conn.socket!;
        socket.on("connect", () => {
          for (const chunk of conn.pending.splice(0)) socket.write(chunk);
        });
        socket.on("data", (chunk: Buffer) => ws.sendBinary(chunk));
        socket.on("close", () => ws.close());
        socket.on("error", () => ws.close());
      },
      message(ws, message) {
        const chunk = typeof message === "string" ? Buffer.from(message) : Buffer.from(message);
        const socket = ws.data.socket!;
        if (socket.connecting) ws.data.pending.push(chunk);
        else socket.write(chunk);
      },
      close(ws) {
        ws.data.socket?.end();
      },
    },
  });
  return {
    address: `127.0.0.1:${server.port}`,
    connections: () => opened,
    stop: async () => {
      await server.stop(true);
    },
  };
}
