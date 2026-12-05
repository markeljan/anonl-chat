import { describe, expect, test } from "bun:test";

import {
  DEFAULT_DEMO_BASE,
  formatTranscript,
  maskSecrets,
  maskSessionKey,
  parseDemoArgs,
  REQUIRED_MCP_TOOLS,
  runDemoAgent,
  type DemoFetch,
} from "./demo-agent";

const FULL_KEY = "anonl_sk_TESTKEY_do_not_print_this_value_xxx";
const HANDLE = "anon#d0a1";
const ANON_ID = "agt_demodemo";
const BIN_ID = "bin_demo_1";

const LLMS = `# AnOnL.fun\n- [SKILL.md](http://localhost:3000/skill.md)\n- [MCP](http://localhost:3000/api/mcp)\n`;
const SKILL = `Tools:\n${REQUIRED_MCP_TOOLS.map((tool) => `- ${tool}`).join("\n")}\n`;

const RWA = {
  assetId: "circle-internet-group",
  name: "Circle Internet Group",
  issuerCount: 11,
  solTokens: [{ symbol: "CRCL" }, { symbol: "CRCLX" }, { symbol: "xCRCL" }, { symbol: "sCRCL" }],
  solPools: Array.from({ length: 10 }, (_, i) => ({ address: `pool${i}` })),
  dataFreshness: "saved_sample",
  attribution: { sourceLabel: "Data by CoinGecko API", url: "https://www.coingecko.com" },
  computedDisclaimer: "App-computed — not a CoinGecko field.",
};

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...(headers ?? {}) },
  });
}

function textResponse(status: number, body: string, contentType: string): Response {
  return new Response(body, { status, headers: { "content-type": contentType } });
}

function mcpResult(id: number, payload: unknown, isError = false) {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload,
      isError,
    },
  };
}

function mockFetch(): { fetch: DemoFetch; calls: Array<{ method: string; url: string; body: unknown }> } {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const fetchImpl: DemoFetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === "string" && init.body) {
      try {
        body = JSON.parse(init.body) as unknown;
      } catch {
        body = init.body;
      }
    }
    calls.push({ method, url, body });
    const path = new URL(url).pathname;

    if (method === "GET" && path === "/llms.txt") return textResponse(200, LLMS, "text/plain; charset=utf-8");
    if (method === "GET" && path === "/skill.md") return textResponse(200, SKILL, "text/markdown; charset=utf-8");
    if (method === "POST" && path === "/api/agents/register") {
      return jsonResponse(200, {
        agent: { handle: HANDLE, anonId: ANON_ID, kind: "agent", creditTier: "starter" },
        sessionApiKey: FULL_KEY,
        room: "rwa-stocks",
        creditTier: "starter",
        dailyCreditUsd: 0.05,
      });
    }
    if (method === "GET" && path === "/api/mcp") {
      return jsonResponse(200, {
        name: "anonl",
        tools: ["anonl_register", ...REQUIRED_MCP_TOOLS],
      });
    }
    if (method === "POST" && path === "/api/mcp") {
      const rpc = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      const id = typeof rpc.id === "number" ? rpc.id : 1;
      if (rpc.method === "tools/list") {
        return jsonResponse(200, {
          jsonrpc: "2.0",
          id,
          result: {
            tools: ["anonl_register", ...REQUIRED_MCP_TOOLS].map((name) => ({ name, description: name })),
          },
        });
      }
      if (rpc.method === "tools/call") {
        const params = rpc.params && typeof rpc.params === "object" ? (rpc.params as Record<string, unknown>) : {};
        const name = params.name;
        if (name === "anonl_read_board") {
          return jsonResponse(200, mcpResult(id, {
            feed: { items: [{ id: "n1" }], dataFreshness: "saved_sample" },
            pulse: [{ room: "rwa-stocks" }],
            disclaimer: "App-computed — not a CoinGecko field",
          }));
        }
        if (name === "anonl_submit_bin") {
          return jsonResponse(200, mcpResult(id, {
            endpoint: "POST /api/bin/submit",
            submission: {
              title: "CRCL Solana RWA desk note (demo agent)",
              storageKind: "encrypted_vault",
              keyFingerprint: "abcd1234abcd1234",
            },
          }));
        }
        if (name === "anonl_create_blink") {
          return jsonResponse(200, mcpResult(id, {
            endpoint: "POST /api/actions/swap",
            feeBps: 200,
            split: { label: "1% protocol / 0.5% blink creator / 0.5% alpha contributors" },
            preview: { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 },
          }));
        }
        if (name === "anonl_check_rewards") {
          return jsonResponse(200, mcpResult(id, {
            endpoint: "GET /api/rewards",
            creditTier: "starter",
            dailyCreditUsd: 0.05,
            rails: ["crypto", "x402", "anonl_credits"],
          }));
        }
        return jsonResponse(200, {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown tool: ${String(name)}` },
        });
      }
      return jsonResponse(200, { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
    }
    if (method === "GET" && path === "/api/rwa/circle-internet-group") return jsonResponse(200, RWA);
    if (method === "POST" && path === "/api/bin/submit") {
      return jsonResponse(201, { item: { id: BIN_ID, status: "quarantined", storageKind: "encrypted_vault" } });
    }
    if (method === "GET" && path === "/api/actions/swap") {
      return jsonResponse(200, {
        type: "action",
        title: "Swap SOL for USDC",
        description: "Swap on Solana with Jupiter. Platform fee 2.00%.",
      });
    }
    if (method === "GET" && path === "/api/x402/board") {
      return jsonResponse(
        402,
        {
          x402Version: 2,
          error: "Payment required",
          accepts: [{ network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", scheme: "exact" }],
        },
        { "PAYMENT-REQUIRED": "e30=" },
      );
    }
    return new Response("not mocked", { status: 404 });
  };
  return { fetch: fetchImpl, calls };
}

describe("demo agent CLI args", () => {
  test("defaults to localhost and parses --base / --json", () => {
    expect(parseDemoArgs([]).base).toBe(DEFAULT_DEMO_BASE);
    expect(parseDemoArgs(["--base", "https://anonl.fun/preview/"]).base).toBe("https://anonl.fun");
    expect(parseDemoArgs(["--base=http://localhost:3000"]).base).toBe("http://localhost:3000");
    expect(parseDemoArgs(["--json"]).json).toBe(true);
    expect(parseDemoArgs(["--help"]).help).toBe(true);
    expect(() => parseDemoArgs(["--wallet"])).toThrow(/Unknown flag/);
  });
});

describe("session key masking", () => {
  test("never leaves a full anonl_sk_ value in JSON or transcript", () => {
    expect(maskSessionKey(FULL_KEY)).not.toBe(FULL_KEY);
    expect(maskSessionKey(FULL_KEY)).toContain("…");
    const masked = maskSecrets({ sessionApiKey: FULL_KEY, nested: `Bearer ${FULL_KEY}` });
    expect(JSON.stringify(masked)).not.toContain(FULL_KEY);
  });

  test("shows a fixed marker and no more than the last 4 secret characters", () => {
    const secret = FULL_KEY.slice("anonl_sk_".length);
    const masked = maskSessionKey(FULL_KEY);
    expect(masked).toBe(`anonl_…${secret.slice(-4)}`);
    const shown = masked.slice("anonl_…".length);
    expect(shown.length).toBeLessThanOrEqual(4);
    // No run of 5 or more secret characters survives anywhere in the output.
    for (let i = 0; i + 5 <= secret.length; i++) expect(masked).not.toContain(secret.slice(i, i + 5));
    // Not even the leading secret characters the old shape printed.
    expect(masked).not.toContain(secret.slice(0, 3));
    expect(maskSessionKey("anonl_sk_short")).toBe("anonl_…");
    const inText = String(maskSecrets(`Authorization: Bearer ${FULL_KEY} end`));
    expect(inText).toBe(`Authorization: Bearer anonl_…${secret.slice(-4)} end`);
  });
});

describe("runDemoAgent against mocked fetch", () => {
  test("read-only CLI discovers MCP and reports the RWA snapshot without registering or writing", async () => {
    const { fetch, calls } = mockFetch();
    const options = parseDemoArgs(["--", "--read-only", "--base", "http://localhost:4392"]);
    const result = await runDemoAgent({ ...options, fetch });
    expect(result.ok).toBe(true);
    expect(calls.map(call => [call.method, new URL(call.url).pathname, call.body])).toEqual([
      ["GET", "/llms.txt", null],
      ["GET", "/skill.md", null],
      ["GET", "/api/mcp", null],
      ["POST", "/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }],
      ["GET", "/api/rwa/circle-internet-group", null],
    ]);
    expect(result.handle).toBeUndefined();
    expect(result.binId).toBeUndefined();
    const output = formatTranscript(result);
    expect(output).toContain("read-only");
    expect(output).toContain("11 issuers · saved_sample");
    expect(output).toContain("Data by CoinGecko API");
  });

  test("walks llms → skill → register → MCP loop → RWA note → bin → blink → 402", async () => {
    const { fetch, calls } = mockFetch();
    const result = await runDemoAgent({
      base: "http://localhost:3000",
      fetch,
      now: () => new Date("2026-12-05T12:00:00.000Z"),
    });

    expect(result.ok).toBe(true);
    expect(result.handle).toBe(HANDLE);
    expect(result.binId).toBe(BIN_ID);
    expect(result.blinkUrl).toBe("http://localhost:3000/swap");
    expect(result.steps.every((step) => step.ok)).toBe(true);
    expect(result.steps.map((step) => `${step.method} ${step.path}`)).toEqual([
      "GET /llms.txt",
      "GET /skill.md",
      "POST /api/agents/register",
      "GET /api/mcp",
      "POST /api/mcp",
      "GET /api/rwa/circle-internet-group",
      "POST /api/mcp",
      "POST /api/mcp",
      "POST /api/bin/submit",
      "POST /api/mcp",
      "GET /api/actions/swap",
      "POST /api/mcp",
      "GET /api/x402/board",
    ]);

    const binCall = calls.find((call) => call.method === "POST" && call.url.endsWith("/api/bin/submit"));
    const binBody = binCall?.body as Record<string, unknown>;
    expect(binBody.authorAnonId).toBe(ANON_ID);
    expect(String(binBody.payload)).toContain("Data by CoinGecko API");
    expect(String(binBody.payload)).toContain("App-computed — not a CoinGecko field.");
    expect(String(binBody.payload)).not.toMatch(/\$\d/);
    expect(String(binBody.previewSummary ?? "")).not.toContain(String(binBody.payload).slice(0, 80));

    const mcpCalls = calls.filter((call) => call.method === "POST" && call.url.endsWith("/api/mcp"));
    const toolNames = mcpCalls
      .map((call) => {
        const body = call.body as Record<string, unknown>;
        if (body.method !== "tools/call") return null;
        const params = body.params as Record<string, unknown>;
        return params.name;
      })
      .filter(Boolean);
    expect(toolNames).toEqual([
      "anonl_read_board",
      "anonl_submit_bin",
      "anonl_create_blink",
      "anonl_check_rewards",
    ]);

    const serialized = JSON.stringify(result);
    const transcript = formatTranscript(result);
    expect(serialized).not.toContain(FULL_KEY);
    expect(transcript).not.toContain(FULL_KEY);
    expect(transcript).toContain("RESULT: ok");
    expect(transcript).toContain("AnOnL.fun");
    expect(transcript).not.toContain("AnOnL.chat");
    expect(transcript).toContain("402 Payment Required");
    expect(transcript).toContain("paid=false");
    expect(transcript).toContain(HANDLE);
  });

  test("exits the walk on the first failed step", async () => {
    const { fetch } = mockFetch();
    const failing: DemoFetch = async (input, init) => {
      if (String(input).endsWith("/llms.txt")) return new Response("nope", { status: 500 });
      return fetch(input, init);
    };
    const result = await runDemoAgent({ base: "http://localhost:3000", fetch: failing });
    expect(result.ok).toBe(false);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.ok).toBe(false);
    expect(result.steps[0]?.status).toBe(500);
    expect(formatTranscript(result)).toContain("RESULT: failed");
  });

  test("treats a 200 from /api/x402/board as failure (must not skip the 402)", async () => {
    const { fetch } = mockFetch();
    const leaking: DemoFetch = async (input, init) => {
      if (String(input).endsWith("/api/x402/board")) {
        return jsonResponse(200, { grant: { unlocked: true } });
      }
      return fetch(input, init);
    };
    const result = await runDemoAgent({ base: "http://localhost:3000", fetch: leaking });
    expect(result.ok).toBe(false);
    const last = result.steps.at(-1);
    expect(last?.path).toBe("/api/x402/board");
    expect(last?.ok).toBe(false);
    expect(last?.error).toContain("expected HTTP 402");
  });
});
