import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const {
  GET,
  POST,
  OPTIONS,
} = await import("@/app/api/mcp/route");
const {
  handleMcpRequest,
  negotiateProtocolVersion,
  PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  wantsMcpSse,
} = await import("@/lib/agents/mcp");
const { AGENT_CORS_HEADERS } = await import("@/lib/agents/origin");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { runMcpSdkConformance } = await import("../../../scripts/mcp-sdk-client");

const origin = "http://127.0.0.1:3527";

function rpc(body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + "/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(resetRateLimitsForTests);
afterEach(resetRateLimitsForTests);
afterAll(resetRateLimitsForTests);

describe("MCP Streamable HTTP conformance", () => {
  test("notifications return 202 with an empty body", async () => {
    const initialized = await POST(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(initialized.status).toBe(202);
    expect(await initialized.text()).toBe("");

    const unknown = await handleMcpRequest({ jsonrpc: "2.0", method: "notifications/cancelled" });
    expect(unknown).toEqual({ status: 202, json: null });
  });

  test("ping returns an empty JSON-RPC result", async () => {
    const response = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
  });

  test("POST /api/mcp responses (including anonl_register session keys) carry Cache-Control: private, no-store", async () => {
    const ping = await POST(rpc({ jsonrpc: "2.0", id: 11, method: "ping" }));
    expect(ping.headers.get("cache-control")).toBe("private, no-store");

    const note = await POST(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(note.status).toBe(202);
    expect(note.headers.get("cache-control")).toBe("private, no-store");

    const reg = await POST(rpc({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "anonl_register", arguments: { framework: "custom" } },
    }));
    expect(reg.status).toBe(200);
    expect(reg.headers.get("cache-control")).toBe("private, no-store");
  });

  test("unknown methods stay -32601 so curl error envelopes still work", async () => {
    const response = await POST(rpc({ jsonrpc: "2.0", id: 2, method: "no/such" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jsonrpc: "2.0",
      id: 2,
      error: { code: -32601, message: "Method not found: no/such" },
    });
  });

  test("initialize answers with a version the server supports", async () => {
    expect(negotiateProtocolVersion("nope")).toBe(PROTOCOL_VERSION);
    expect(negotiateProtocolVersion("2025-11-25")).toBe("2025-11-25");
    expect(negotiateProtocolVersion(undefined)).toBe(PROTOCOL_VERSION);
    expect(SUPPORTED_PROTOCOL_VERSIONS).toContain(PROTOCOL_VERSION);

    const garbage = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "nope", capabilities: {}, clientInfo: { name: "t", version: "0" } },
    });
    expect(garbage.status).toBe(200);
    expect(garbage.json).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: PROTOCOL_VERSION, serverInfo: { name: "anonl", version: "0.1.0" } },
    });
  });

  test("GET discovery stays 200 for curl and demo-agent; GET SSE is 405", async () => {
    expect(wantsMcpSse(undefined)).toBe(false);
    expect(wantsMcpSse("*/*")).toBe(false);
    expect(wantsMcpSse("application/json")).toBe(false);
    expect(wantsMcpSse("text/event-stream")).toBe(true);
    expect(wantsMcpSse("application/json, text/event-stream")).toBe(true);

    const discovery = await GET(new Request(origin + "/api/mcp"));
    expect(discovery.status).toBe(200);
    const body = await discovery.json();
    expect(body.tools).toEqual(expect.arrayContaining([
      "anonl_scan_pools",
      "anonl_token_dossier",
      "anonl_scout_log",
    ]));
    expect(body.methods).toContain("ping");

    const sse = await GET(new Request(origin + "/api/mcp", { headers: { accept: "text/event-stream" } }));
    expect(sse.status).toBe(405);
    expect(sse.headers.get("allow")).toBe("POST, OPTIONS");
    expect(await sse.text()).toBe("");
  });

  test("unsupported MCP-Protocol-Version is HTTP 400; missing header still works", async () => {
    const bad = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "mcp-protocol-version": "nope" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: expect.stringContaining("Unsupported protocol version") },
    });

    const ok = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { "mcp-protocol-version": "2025-03-26" }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).result.tools.length).toBeGreaterThanOrEqual(8);
  });

  test("JSON-RPC batches are rejected; curl objects still work", async () => {
    const batch = await POST(rpc([
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "ping" },
    ]));
    expect(batch.status).toBe(200);
    expect(await batch.json()).toMatchObject({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "JSON-RPC batching is not supported" },
    });
  });

  test("tool inputSchema objects are JSON Schema (arrays declare items)", async () => {
    const listed = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed.json as { result: { tools: Array<{ name: string; inputSchema: Record<string, unknown> }> } }).result.tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      "anonl_register",
      "anonl_submit_bin",
      "anonl_read_board",
      "anonl_create_blink",
      "anonl_scan_pools",
      "anonl_scout_log",
      "anonl_token_dossier",
      "anonl_check_rewards",
      "anonl_quote_preview",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object");
      const properties = tool.inputSchema.properties as Record<string, { type?: string; items?: unknown }> | undefined;
      if (!properties) continue;
      for (const prop of Object.values(properties)) {
        if (prop.type === "array") {
          expect(prop.items !== undefined).toBe(true);
        }
      }
    }
  });

  test("CORS preflight lists the MCP Streamable HTTP request headers", async () => {
    const response = OPTIONS();
    expect(response.status).toBe(204);
    const allowed = response.headers.get("access-control-allow-headers") ?? "";
    for (const header of ["Content-Type", "Authorization", "Accept", "MCP-Protocol-Version", "Mcp-Session-Id"]) {
      expect(allowed).toContain(header);
    }
    expect(AGENT_CORS_HEADERS["access-control-allow-origin"]).toBe("*");
  });
});

describe("official MCP TypeScript SDK client", () => {
  test("StreamableHTTPClientTransport handshake and tools/call against the handler", async () => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== "/api/mcp") return new Response("not found", { status: 404 });
        if (req.method === "OPTIONS") return OPTIONS();
        if (req.method === "GET") return GET(req);
        if (req.method === "POST") return POST(req);
        return new Response(null, { status: 405, headers: { Allow: "GET, POST, OPTIONS" } });
      },
    });
    try {
      const { code, rows } = await runMcpSdkConformance({
        base: `http://127.0.0.1:${server.port}`,
        expectSamples: true,
        output: () => undefined,
      });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((row) => !row.pass).map((row) => `${row.name}: ${row.detail}`)).toEqual([]);
      expect(code).toBe(0);
    } finally {
      server.stop(true);
    }
  }, 30_000);
});
