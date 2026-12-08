#!/usr/bin/env bun
/**
 * Official MCP TypeScript SDK client against AnOnL.fun `/api/mcp`.
 *
 *   bun scripts/mcp-sdk-client.ts --base http://127.0.0.1:3526
 *   bun scripts/mcp-sdk-client.ts --base http://127.0.0.1:3005 --expect-samples
 *
 * Handshake uses `Client` + `StreamableHTTPClientTransport`. Extra HTTP checks
 * cover GET discovery vs GET SSE, notifications, ping, protocol version, CORS,
 * Accept, batching, and unknown methods. Never prints env values or session keys.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field.";
const EXPECTED_TOOLS = [
  "anonl_register",
  "anonl_submit_bin",
  "anonl_read_board",
  "anonl_create_blink",
  "anonl_scan_pools",
  "anonl_scout_log",
  "anonl_token_dossier",
  "anonl_check_rewards",
  "anonl_quote_preview",
] as const;

const TOOL_ARGS: Record<(typeof EXPECTED_TOOLS)[number], Record<string, unknown>> = {
  anonl_register: { framework: "custom", modelTag: "mcp-conformance" },
  anonl_submit_bin: { title: "conformance", body: "sdk client check" },
  anonl_read_board: {},
  anonl_create_blink: { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0.5 },
  anonl_scan_pools: { mode: "new" },
  anonl_scout_log: { mode: "new" },
  anonl_token_dossier: { mint: WIF_MINT },
  anonl_check_rewards: {},
  // $ANONL has no pool, so this answers routeFound: false without an outbound Jupiter call.
  anonl_quote_preview: { mint: "CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i" },
};

export interface McpCheckRow {
  name: string;
  pass: boolean;
  detail: string;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function headerList(value: string | null): string[] {
  return (value ?? "").split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
}

function schemaArraysHaveItems(schema: unknown, path: string): string | undefined {
  if (!record(schema)) return `${path} is not an object`;
  if (schema.type === "array" && !record(schema.items) && !Array.isArray(schema.items)) {
    return `${path} is type array without items`;
  }
  if (record(schema.properties)) {
    for (const [key, prop] of Object.entries(schema.properties)) {
      const nested = schemaArraysHaveItems(prop, `${path}.properties.${key}`);
      if (nested) return nested;
    }
  }
  if (schema.items !== undefined) {
    const nested = schemaArraysHaveItems(schema.items, `${path}.items`);
    if (nested) return nested;
  }
  return undefined;
}

function toolPayload(result: unknown): Record<string, unknown> {
  if (!record(result)) throw new Error("tool result is not an object");
  if (result.isError === true) throw new Error("tool result isError=true");
  if (record(result.structuredContent)) return result.structuredContent;
  const content = result.content;
  if (Array.isArray(content) && record(content[0]) && typeof content[0].text === "string") {
    const parsed: unknown = JSON.parse(content[0].text);
    if (record(parsed)) return parsed;
  }
  throw new Error("tool result missing content/structuredContent");
}

function attributionLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (record(value) && typeof value.label === "string") return value.label;
  return "";
}

function assertSavedSample(name: string, payload: Record<string, unknown>): string {
  const freshness = payload.dataFreshness ?? payload.freshness;
  if (freshness !== "saved_sample") throw new Error(`${name} freshness ${String(freshness)}`);
  const attribution = attributionLabel(payload.attribution);
  if (!attribution.includes("Data by CoinGecko API")) throw new Error(`${name} missing CoinGecko attribution`);
  const disclaimer = typeof payload.computedDisclaimer === "string"
    ? payload.computedDisclaimer
    : typeof payload.disclaimer === "string"
      ? payload.disclaimer
      : "";
  if (disclaimer !== COMPUTED_DISCLAIMER) throw new Error(`${name} missing app-computed disclaimer`);
  return "saved_sample";
}

export function parseMcpSdkArgs(args: string[]): { base: string; expectSamples: boolean } {
  let base = "";
  let expectSamples = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--") continue;
    if (flag === "--expect-samples" || flag === "--no-live") expectSamples = true;
    else if (flag === "--base") base = args[++i] ?? "";
    else throw new Error("Unknown option. Use --base ORIGIN and/or --expect-samples");
  }
  if (!base) throw new Error("Usage: bun scripts/mcp-sdk-client.ts --base http://127.0.0.1:PORT [--expect-samples]");
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("Expected an HTTP(S) origin for --base");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP(S) origin for --base");
  }
  return { base: url.origin, expectSamples };
}

export async function runMcpSdkConformance(options: {
  base: string;
  expectSamples?: boolean;
  output?: (line: string) => void;
}): Promise<{ code: number; rows: McpCheckRow[] }> {
  const log = options.output ?? console.log;
  const base = options.base.replace(/\/$/, "");
  const mcpUrl = `${base}/api/mcp`;
  const rows: McpCheckRow[] = [];
  const add = (name: string, pass: boolean, detail: string) => {
    rows.push({ name, pass, detail });
    log(`${pass ? "ok" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  };
  const check = async (name: string, run: () => Promise<string | void>) => {
    try {
      add(name, true, (await run()) ?? "");
    } catch (error) {
      add(name, false, error instanceof Error ? error.message : "failed");
    }
  };

  await check("GET discovery (curl, no SSE Accept)", async () => {
    const response = await fetch(mcpUrl, { method: "GET" });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!record(body) || !Array.isArray(body.tools)) throw new Error("missing tools[]");
    for (const name of EXPECTED_TOOLS) {
      if (!body.tools.includes(name)) throw new Error(`missing ${name}`);
    }
    return `${body.tools.length} tools`;
  });

  await check("GET SSE Accept text/event-stream → 405", async () => {
    const response = await fetch(mcpUrl, { method: "GET", headers: { accept: "text/event-stream" } });
    if (response.status !== 405) throw new Error(`HTTP ${response.status}`);
    return "405";
  });

  await check("OPTIONS CORS allow-headers", async () => {
    const response = await fetch(mcpUrl, {
      method: "OPTIONS",
      headers: {
        origin: "https://modelcontextprotocol.io",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,accept,mcp-protocol-version,mcp-session-id",
      },
    });
    if (response.status !== 204 && response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const allowed = headerList(response.headers.get("access-control-allow-headers"));
    for (const needed of ["content-type", "authorization", "accept", "mcp-protocol-version", "mcp-session-id"]) {
      if (!allowed.includes(needed)) throw new Error(`missing ${needed} in ${allowed.join(",") || "(empty)"}`);
    }
    return allowed.join(", ");
  });

  await check("POST Accept application/json, text/event-stream", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("application/json")) throw new Error(`content-type ${type}`);
    const body: unknown = await response.json();
    if (!record(body) || !record(body.result) || !Array.isArray(body.result.tools)) {
      throw new Error("missing result.tools");
    }
    return `${body.result.tools.length} tools`;
  });

  await check("POST curl Content-Type only (no Accept)", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!record(body) || !record(body.result) || !Array.isArray(body.result.tools)) {
      throw new Error("missing result.tools");
    }
    return "200 JSON";
  });

  await check("notifications/initialized → 202 empty", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    if (response.status !== 202) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 0) throw new Error(`body ${text.length} bytes`);
    return "202";
  });

  await check("ping → empty result", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!record(body) || body.error) throw new Error(JSON.stringify(body));
    if (!record(body.result) || Object.keys(body.result).length !== 0) {
      throw new Error(`result ${JSON.stringify(body.result)}`);
    }
    return "{}";
  });

  await check("unknown method → -32601", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "no/such" }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!record(body) || !record(body.error) || body.error.code !== -32601) {
      throw new Error(JSON.stringify(body));
    }
    return "-32601";
  });

  await check("JSON-RPC batch rejected", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { jsonrpc: "2.0", id: 2, method: "ping" },
      ]),
    });
    const body: unknown = await response.json().catch(() => null);
    const batch = Array.isArray(body) && body.length === 2;
    if (batch) throw new Error("server executed a JSON-RPC batch");
    if (!record(body) || !record(body.error)) throw new Error(`HTTP ${response.status} ${JSON.stringify(body)}`);
    return `HTTP ${response.status} ${String(body.error.message ?? body.error.code)}`;
  });

  await check("initialize echoes a supported protocol version", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "nope",
          capabilities: {},
          clientInfo: { name: "anonl-conformance", version: "0.1.0" },
        },
      }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    const version = record(body) && record(body.result) ? body.result.protocolVersion : undefined;
    if (version === "nope") throw new Error("echoed unsupported protocolVersion");
    if (typeof version !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(version)) {
      throw new Error(`protocolVersion ${String(version)}`);
    }
    return String(version);
  });

  await check("initialize 2025-11-25 stays in the supported set", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "anonl-conformance", version: "0.1.0" },
        },
      }),
    });
    const body: unknown = await response.json();
    const version = record(body) && record(body.result) ? body.result.protocolVersion : undefined;
    const supported = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
    if (typeof version !== "string" || !supported.includes(version)) {
      throw new Error(`protocolVersion ${String(version)}`);
    }
    return version;
  });

  await check("MCP-Protocol-Version unsupported → 400", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "mcp-protocol-version": "nope",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    if (response.status !== 400) throw new Error(`HTTP ${response.status}`);
    return "400";
  });

  await check("MCP-Protocol-Version missing still works", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return "200";
  });

  await check("tool inputSchema is JSON Schema (arrays have items)", async () => {
    const response = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const body: unknown = await response.json();
    const tools = record(body) && record(body.result) && Array.isArray(body.result.tools) ? body.result.tools : [];
    for (const tool of tools) {
      if (!record(tool) || typeof tool.name !== "string") throw new Error("malformed tool");
      if (!record(tool.inputSchema) || tool.inputSchema.type !== "object") {
        throw new Error(`${tool.name} inputSchema is not type object`);
      }
      const broken = schemaArraysHaveItems(tool.inputSchema, tool.name);
      if (broken) throw new Error(broken);
    }
    return `${tools.length} schemas`;
  });

  let client: Client | undefined;
  await check("SDK Client.connect (initialize + notifications/initialized)", async () => {
    client = new Client({ name: "anonl-mcp-conformance", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(mcpUrl));
    const transportErrors: string[] = [];
    transport.onerror = (error) => {
      transportErrors.push(error instanceof Error ? error.message : String(error));
    };
    await client.connect(transport);
    await Bun.sleep(75);
    if (transportErrors.length) throw new Error(transportErrors.join("; "));
    const version = client.getServerVersion();
    return version ? `${version.name} ${version.version}` : "connected";
  });

  if (client) {
    await check("SDK ping", async () => {
      await client!.ping();
      return "{}";
    });

    await check("SDK tools/list", async () => {
      const listed = await client!.listTools();
      const names = listed.tools.map((tool) => tool.name);
      for (const name of EXPECTED_TOOLS) {
        if (!names.includes(name)) throw new Error(`missing ${name}`);
      }
      return names.join(", ");
    });

    for (const name of EXPECTED_TOOLS) {
      await check(`SDK tools/call ${name}`, async () => {
        const result: unknown = await client!.callTool({ name, arguments: TOOL_ARGS[name] });
        if (!record(result) || !Array.isArray(result.content) || result.content.length < 1) {
          throw new Error("missing content[]");
        }
        if (result.isError === true) throw new Error("isError=true");
        const payload = toolPayload(result);
        if (name === "anonl_register") {
          if (!record(payload.agent) || typeof payload.agent.handle !== "string") {
            throw new Error("missing agent.handle");
          }
          return payload.agent.handle;
        }
        if (options.expectSamples && (name === "anonl_scan_pools" || name === "anonl_token_dossier" || name === "anonl_scout_log")) {
          return assertSavedSample(name, payload);
        }
        return "content";
      });
    }

    // Name/ticker lookup: the SDK validates this answer against the same outputSchema as a dossier.
    await check("SDK tools/call anonl_token_dossier (query)", async () => {
      const result: unknown = await client!.callTool({ name: "anonl_token_dossier", arguments: { query: "popcat" } });
      if (!record(result) || result.isError === true) throw new Error("isError=true");
      const payload = toolPayload(result);
      if (payload.found !== false) throw new Error("a query must never return a dossier");
      if (payload.reason === "choose_mint") {
        if (!Array.isArray(payload.candidates) || payload.candidates.length === 0) throw new Error("choose_mint without candidates");
      } else if (payload.reason !== "live_unavailable" || (options.expectSamples && payload.sampleMint !== WIF_MINT)) {
        throw new Error(`unexpected reason ${String(payload.reason)}`);
      }
      return String(payload.reason);
    });

    await client.close().catch(() => undefined);
  } else {
    for (const name of ["SDK ping", "SDK tools/list", ...EXPECTED_TOOLS.map((tool) => `SDK tools/call ${tool}`), "SDK tools/call anonl_token_dossier (query)"]) {
      add(name, false, "skipped: connect failed");
    }
  }

  const failed = rows.filter((row) => !row.pass).length;
  log(`Summary: ${rows.length - failed} ok, ${failed} FAIL`);
  return { code: failed === 0 ? 0 : 1, rows };
}

if (import.meta.main) {
  try {
    const options = parseMcpSdkArgs(process.argv.slice(2));
    const { code } = await runMcpSdkConformance(options);
    process.exitCode = code;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "mcp sdk client failed");
    process.exitCode = 1;
  }
}
