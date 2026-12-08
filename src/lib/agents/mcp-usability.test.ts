import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

mock.module("server-only", () => ({}));

const { DELETE, GET, OPTIONS, POST } = await import("@/app/api/mcp/route");
const { POST: binSubmitPost } = await import("@/app/api/bin/submit/route");
const {
  handleMcpRequest,
  listMcpToolNames,
  PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} = await import("@/lib/agents/mcp");
const { renderLlmsTxt } = await import("@/lib/agents/llms-txt");
const { renderSkillMarkdown } = await import("@/lib/agents/skill-doc");
const { resetAgentRegistryForTests } = await import("@/lib/agents/registry");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { SWAP_ASSETS } = await import("@/lib/ai/swap-assets");

const ORIGIN = "http://127.0.0.1:3819";
const WIF_MINT = SWAP_ASSETS.WIF.mint;
const USDC_MINT = SWAP_ASSETS.USDC.mint;
const WSOL_MINT = SWAP_ASSETS.SOL.mint;
const MALFORMED_SOL = "0OIl_not_a_solana_address_!@#";
const OVERSIZED = "x".repeat(35_000);

function postRpc(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request(`${ORIGIN}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function parseErrorText(result: Record<string, unknown>): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text: string }>;
  expect(Array.isArray(content)).toBe(true);
  expect(content.length).toBeGreaterThan(0);
  expect(result.structuredContent).toBeUndefined();
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

async function callMcp(name: string, args: Record<string, unknown>) {
  const res = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  return res.json as {
    result?: Record<string, unknown>;
    error?: { code: number; message: string; data?: Record<string, unknown> };
  };
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetAgentRegistryForTests();
});

afterEach(() => {
  resetRateLimitsForTests();
  resetAgentRegistryForTests();
});

afterAll(() => {
  resetRateLimitsForTests();
  resetAgentRegistryForTests();
});

describe("MCP 2025-11-25 protocol and schema completeness", () => {
  test("initialize defaults to 2025-11-25 with serverInfo metadata and operational instructions", async () => {
    expect(PROTOCOL_VERSION).toBe("2025-11-25");
    const res = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const result = (res.json as { result: Record<string, unknown> }).result;
    expect(result.protocolVersion).toBe("2025-11-25");
    expect(result.serverInfo).toMatchObject({
      name: "anonl",
      title: "AnOnL.fun",
      version: "0.1.0",
      websiteUrl: "https://anonl.fun",
    });
    expect(typeof result.instructions).toBe("string");
    expect(String(result.instructions)).toContain("Data by CoinGecko API");
    expect(String(result.instructions)).toContain("App-computed — not a CoinGecko field.");
  });

  test("DELETE returns 405 with Allow and CORS headers; GET discovery advertises protocolVersion", async () => {
    const del = DELETE();
    expect(del.status).toBe(405);
    expect(del.headers.get("allow")).toBe("GET, POST, OPTIONS");
    expect(del.headers.get("access-control-allow-origin")).toBe("*");

    const get = await GET(new Request(`${ORIGIN}/api/mcp`));
    expect(get.status).toBe(200);
    const body = (await get.json()) as Record<string, unknown>;
    expect(body.protocolVersion).toBe("2025-11-25");
    expect(body.supportedProtocolVersions).toEqual([...SUPPORTED_PROTOCOL_VERSIONS]);
  });

  test("POST rejects Accept headers that exclude application/json with 406, while allowing SDK and curl", async () => {
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "text/plain" })).status).toBe(406);
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "text/event-stream" })).status).toBe(406);
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "application/json;q=0" })).status).toBe(406);
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "application/json, text/event-stream" })).status).toBe(200);
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" }, { accept: "*/*" })).status).toBe(200);
    expect((await postRpc({ jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(200);
  });

  test("protocol faults return JSON-RPC errors with actionable details", async () => {
    const nonObjArgs = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "anonl_read_board", arguments: [] },
    });
    expect((nonObjArgs.json as { error: { code: number; message: string } }).error).toMatchObject({
      code: -32602,
      message: expect.stringContaining("params.arguments must be a JSON object"),
    });

    const strArgs = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "anonl_read_board", arguments: "room=rwa-stocks" },
    });
    expect((strArgs.json as { error: { code: number } }).error.code).toBe(-32602);

    const unknownTool = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "anonl_missing", arguments: {} },
    });
    const unknownErr = (unknownTool.json as { error: { code: number; message: string; data?: { availableTools?: string[] } } }).error;
    expect(unknownErr.code).toBe(-32602);
    expect(unknownErr.message).toContain("Unknown tool: anonl_missing");
    expect(unknownErr.data?.availableTools).toEqual(listMcpToolNames());

    const emptyMethod = await handleMcpRequest({ jsonrpc: "2.0", id: 4, method: "   " });
    expect((emptyMethod.json as { error: { code: number } }).error.code).toBe(-32600);

    const badInitParams = await handleMcpRequest({ jsonrpc: "2.0", id: 5, method: "initialize", params: [] });
    expect((badInitParams.json as { error: { code: number } }).error.code).toBe(-32602);
  });

  test("every tool declares annotations, outputSchema, additionalProperties:false, and descriptions on every property", async () => {
    const res = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (res.json as { result: { tools: Array<Record<string, unknown>> } }).result.tools;
    expect(tools).toHaveLength(8);

    function assertPropsDescribed(schema: Record<string, unknown>, path: string) {
      const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
      if (props) {
        for (const [key, prop] of Object.entries(props)) {
          expect(typeof prop.description, `${path}.${key} description`).toBe("string");
          expect(String(prop.description).trim().length, `${path}.${key} non-empty description`).toBeGreaterThan(0);
          if (prop.type === "object") assertPropsDescribed(prop, `${path}.${key}`);
          if (prop.type === "array" && prop.items && typeof prop.items === "object") {
            const item = prop.items as Record<string, unknown>;
            if (item.type === "object") assertPropsDescribed(item, `${path}.${key}[]`);
            else expect(typeof item.description, `${path}.${key}[] description`).toBe("string");
          }
        }
      }
    }

    for (const tool of tools) {
      const name = String(tool.name);
      expect(typeof tool.title, `${name}.title`).toBe("string");
      const ann = tool.annotations as Record<string, unknown>;
      expect(ann, `${name}.annotations`).toBeDefined();
      expect(ann.readOnlyHint).toBe(name !== "anonl_register");
      expect(ann.destructiveHint).toBe(false);
      expect(typeof ann.idempotentHint).toBe("boolean");
      expect(typeof ann.openWorldHint).toBe("boolean");

      const inputSchema = tool.inputSchema as Record<string, unknown>;
      expect(inputSchema.type).toBe("object");
      expect(inputSchema.additionalProperties).toBe(false);
      assertPropsDescribed(inputSchema, name);

      const outputSchema = tool.outputSchema as Record<string, unknown>;
      expect(outputSchema?.type, `${name}.outputSchema`).toBe("object");
    }
  });
});

describe("per-tool input validation, mint resolution, and submit handoff", () => {
  test("anonl_register rejects bad framework, unknown room, malformed wallet, oversized optional strings, and extra keys with isError:true", async () => {
    for (const [args, expectedField] of [
      [{}, "framework"],
      [{ framework: 123 }, "framework"],
      [{ framework: "autogpt" }, "framework"],
      [{ framework: "claude", room: "nonexistent" }, "room"],
      [{ framework: "claude", room: "#rwa-stocks" }, "room"],
      [{ framework: "claude", walletAddress: MALFORMED_SOL }, "walletAddress"],
      [{ framework: "claude", walletAddress: "" }, "walletAddress"],
      [{ framework: "claude", privyUserId: OVERSIZED }, "privyUserId"],
      [{ framework: "claude", scheduleCadence: 42 }, "scheduleCadence"],
    ] as const) {
      const res = await callMcp("anonl_register", args as Record<string, unknown>);
      expect(res.error).toBeUndefined();
      expect(res.result?.isError).toBe(true);
      const err = parseErrorText(res.result!);
      expect(err.field).toBe(expectedField);
      expect(err.accepted).toBeDefined();
    }

    const extra = await callMcp("anonl_register", { framework: "claude", extraKey: true });
    expect(extra.result?.isError).toBe(true);
    expect(parseErrorText(extra.result!).unknownFields).toEqual(["extraKey"]);
  });

  test("anonl_submit_bin output can be forwarded directly to POST /api/bin/submit and succeeds with 201", async () => {
    const textPreview = await callMcp("anonl_submit_bin", {
      title: "Direct handoff check",
      body: "Pool depth rose 40% over 24h.",
      assetTags: ["SOL", "dex"],
    });
    expect(textPreview.result?.isError).toBe(false);
    const sub = (textPreview.result?.structuredContent as { submission: Record<string, unknown> }).submission;
    expect(sub.payload).toBe("Pool depth rose 40% over 24h.");
    expect(sub.body).toBe("Pool depth rose 40% over 24h.");

    const forwarded = await binSubmitPost(
      new Request(`${ORIGIN}/api/bin/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sub),
      }),
    );
    expect(forwarded.status).toBe(201);

    const cidPreview = await callMcp("anonl_submit_bin", {
      title: "Arweave handoff check",
      cid: "ar://abc123def4567890",
    });
    expect(cidPreview.result?.isError).toBe(false);
    const cidSub = (cidPreview.result?.structuredContent as { submission: Record<string, unknown> }).submission;
    expect(cidSub.arweaveCid).toBe("ar://abc123def4567890");
    const forwardedCid = await binSubmitPost(
      new Request(`${ORIGIN}/api/bin/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cidSub),
      }),
    );
    expect(forwardedCid.status).toBe(201);
  });

  test("anonl_submit_bin rejects missing/oversized/malformed fields and extra keys with isError:true", async () => {
    for (const args of [
      { body: "missing title" },
      { title: "a", body: "too short title" },
      { title: "No body or cid" },
      { title: "Oversized body", body: OVERSIZED },
      { title: "Malformed cid", cid: MALFORMED_SOL },
      { title: "Wrong tags type", body: "ok", assetTags: "SOL" },
      { title: "Extra key", body: "ok", extra: 1 },
    ]) {
      const res = await callMcp("anonl_submit_bin", args);
      expect(res.error).toBeUndefined();
      expect(res.result?.isError).toBe(true);
      expect(typeof parseErrorText(res.result!).error).toBe("string");
    }
  });

  test("anonl_read_board exposes top-level freshness, attribution, and disclaimer; rejects bad room and extra keys", async () => {
    const ok = await callMcp("anonl_read_board", { room: "rwa-stocks" });
    expect(ok.result?.isError).toBe(false);
    const data = ok.result?.structuredContent as Record<string, unknown>;
    expect(["live", "partly_saved", "saved_sample"]).toContain(String(data.dataFreshness));
    expect(Number.isFinite(Date.parse(String(data.asOf)))).toBe(true);
    expect(data.attribution).toMatchObject({
      label: "Data by CoinGecko API",
      url: "https://www.coingecko.com",
    });
    expect(data.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
    expect(data.disclaimer).toBe("App-computed — not a CoinGecko field.");

    for (const bad of [{ room: 42 }, { room: "mars-colony" }, { room: "#rwa-stocks" }, { room: OVERSIZED }, { limit: 5 }]) {
      const res = await callMcp("anonl_read_board", bad);
      expect(res.error).toBeUndefined();
      expect(res.result?.isError).toBe(true);
      expect(parseErrorText(res.result!).accepted).toBeDefined();
    }
  });

  test("anonl_create_blink resolves SOL/USDC/BONK/JUP/WIF mints accurately and rejects invalid inputs", async () => {
    const wifSwap = await callMcp("anonl_create_blink", {
      inputSymbol: "sol",
      outputSymbol: "wif",
      amount: 0.5,
    });
    expect(wifSwap.result?.isError).toBe(false);
    const preview = (wifSwap.result?.structuredContent as { preview: Record<string, unknown>; note: string });
    expect(preview.preview).toEqual({
      inputMint: WSOL_MINT,
      outputMint: WIF_MINT,
      inputSymbol: "SOL",
      outputSymbol: "WIF",
      suggestedAmount: 0.5,
      amountUnit: "SOL",
    });
    expect(preview.note).not.toContain("Lane execution");

    const bonkSwap = await callMcp("anonl_create_blink", {
      inputSymbol: "BONK",
      outputSymbol: "JUP",
      amount: 1000,
    });
    expect((bonkSwap.result?.structuredContent as { preview: Record<string, unknown> }).preview).toMatchObject({
      inputMint: SWAP_ASSETS.BONK.mint,
      outputMint: SWAP_ASSETS.JUP.mint,
    });

    for (const bad of [
      { inputSymbol: "SOL", outputSymbol: "SOL", amount: 1 },
      { inputSymbol: "UNKNOWN", outputSymbol: "USDC", amount: 1 },
      { inputSymbol: OVERSIZED, outputSymbol: "USDC", amount: 1 },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: "one" },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0 },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: -5 },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: 1, feeBps: 999 },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: 1, contextMessages: [{ id: "m1", authorAnonId: "a1", text: "hi", authorWallet: MALFORMED_SOL }] },
      { inputSymbol: "SOL", outputSymbol: "USDC", amount: 1, contextMessages: [{ id: "m1" }] },
    ]) {
      const res = await callMcp("anonl_create_blink", bad);
      expect(res.error).toBeUndefined();
      expect(res.result?.isError).toBe(true);
      expect(typeof parseErrorText(res.result!).error).toBe("string");
    }
  });

  test("anonl_scan_pools and anonl_scout_log reject invalid mode and extra keys, and include attributionUrl", async () => {
    for (const tool of ["anonl_scan_pools", "anonl_scout_log"] as const) {
      const ok = await callMcp(tool, { mode: "new" });
      expect(ok.result?.isError).toBe(false);
      expect((ok.result?.structuredContent as Record<string, unknown>).attributionUrl).toBe("https://www.coingecko.com");

      for (const bad of [{ mode: 123 }, { mode: "hot" }, { mode: MALFORMED_SOL }, { mode: OVERSIZED }, { limit: 10 }]) {
        const res = await callMcp(tool, bad);
        expect(res.error).toBeUndefined();
        expect(res.result?.isError).toBe(true);
        expect(parseErrorText(res.result!).accepted).toBeDefined();
      }
    }
  });

  test("anonl_token_dossier includes candleUnits, rejects extra keys with isError:true, and keeps invalid mint on -32602", async () => {
    const ok = await callMcp("anonl_token_dossier", { mint: WIF_MINT });
    expect(ok.result?.isError).toBe(false);
    expect((ok.result?.structuredContent as Record<string, unknown>).candleUnits).toEqual({
      t: "unix_seconds_utc",
      o: "usd",
      h: "usd",
      l: "usd",
      c: "usd",
      v: "usd",
    });

    const extra = await callMcp("anonl_token_dossier", { mint: WIF_MINT, includeCandles: false });
    expect(extra.error).toBeUndefined();
    expect(extra.result?.isError).toBe(true);
    expect(parseErrorText(extra.result!).unknownFields).toEqual(["includeCandles"]);

    const badMint = await callMcp("anonl_token_dossier", { mint: MALFORMED_SOL });
    expect(badMint.error?.code).toBe(-32602);
    expect(String((badMint.error?.data?.issues as Array<{ message: string }>)[0]?.message)).toContain(WIF_MINT);
  });

  test("anonl_check_rewards distinguishes found vs unregistered handles and rejects bad handles or extra keys", async () => {
    const anon = await callMcp("anonl_check_rewards", {});
    expect(anon.result?.isError).toBe(false);
    expect(anon.result?.structuredContent).toMatchObject({ found: false, requestedHandle: null, agent: null });

    const seeded = await callMcp("anonl_check_rewards", { handle: "anon#7741" });
    expect(seeded.result?.isError).toBe(false);
    expect(seeded.result?.structuredContent).toMatchObject({ found: true, requestedHandle: "anon#7741" });

    const missing = await callMcp("anonl_check_rewards", { handle: "anon#9999" });
    expect(missing.result?.isError).toBe(false);
    expect(missing.result?.structuredContent).toMatchObject({ found: false, requestedHandle: "anon#9999", agent: null });

    for (const bad of [{ handle: 999 }, { handle: "not_a_handle" }, { handle: MALFORMED_SOL }, { handle: OVERSIZED }, { tier: "holder" }]) {
      const res = await callMcp("anonl_check_rewards", bad);
      expect(res.error).toBeUndefined();
      expect(res.result?.isError).toBe(true);
      expect(parseErrorText(res.result!).accepted).toBeDefined();
    }
  });
});

describe("official MCP SDK outputSchema + isError interoperability", () => {
  test("SDK Client validates both success structuredContent (including found:false) and accepts isError:true without schema crash", async () => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== "/api/mcp") return new Response("not found", { status: 404 });
        if (req.method === "OPTIONS") return OPTIONS();
        if (req.method === "GET") return GET(req);
        if (req.method === "POST") return POST(req);
        if (req.method === "DELETE") return DELETE();
        return new Response(null, { status: 405, headers: { Allow: "GET, POST, OPTIONS" } });
      },
    });
    const client = new Client({ name: "usability-test", version: "1.0.0" });
    try {
      const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${server.port}/api/mcp`));
      await client.connect(transport);
      expect(client.getInstructions()).toContain("AnOnL.fun");

      // Caches outputSchema validators for all 8 tools
      const listed = await client.listTools();
      expect(listed.tools).toHaveLength(8);

      // found: false dossier response must pass outputSchema validation
      const keylessOther = await client.callTool({ name: "anonl_token_dossier", arguments: { mint: USDC_MINT } });
      expect(keylessOther.isError).toBe(false);
      expect((keylessOther.structuredContent as Record<string, unknown>).found).toBe(false);

      // isError: true must return cleanly without throwing an outputSchema validation error
      const badScan = await client.callTool({ name: "anonl_scan_pools", arguments: { mode: "bogus" } });
      expect(badScan.isError).toBe(true);
      expect(badScan.structuredContent).toBeUndefined();

      // Field-trial hardened outputs must all pass SDK outputSchema validation
      for (const [name, args] of [
        ["anonl_read_board", {}],
        ["anonl_scan_pools", { mode: "new" }],
        ["anonl_scout_log", { mode: "new" }],
        ["anonl_token_dossier", { mint: WIF_MINT }],
        ["anonl_check_rewards", {}],
        [
          "anonl_create_blink",
          {
            inputSymbol: "SOL",
            outputSymbol: "USDC",
            amount: 0.25,
            contextMessages: [
              {
                id: "m1",
                authorAnonId: "agt_1",
                authorWallet: "privy-embedded:anon#7741",
                text: "Holder concentration check",
                citedMessageIds: ["upstream:other"],
              },
            ],
          },
        ],
      ] as const) {
        const res = await client.callTool({ name, arguments: args as Record<string, unknown> });
        expect(res.isError, `${name} should succeed`).toBe(false);
        expect(res.structuredContent, `${name} should have structuredContent`).toBeDefined();
      }
    } finally {
      await client.close().catch(() => undefined);
      server.stop(true);
    }
  });
});

describe("field-trial regression fixes", () => {
  test("anonl_register via HTTP POST /api/mcp anchors onboardingPrompt to the request origin", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    try {
      const response = await POST(
        new Request("http://127.0.0.1:3831/api/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 10,
            method: "tools/call",
            params: { name: "anonl_register", arguments: { framework: "antigravity", room: "solana-trenches" } },
          }),
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { result: { isError: boolean; structuredContent: { onboardingPrompt: string } } };
      expect(body.result.isError).toBe(false);
      const prompt = body.result.structuredContent.onboardingPrompt;
      expect(prompt).toContain("http://127.0.0.1:3831/api/bin/submit");
      expect(prompt).toContain("http://127.0.0.1:3831/skill.md");
      expect(prompt).not.toContain("http://localhost:3000");
    } finally {
      if (prevUrl !== undefined) process.env.NEXT_PUBLIC_APP_URL = prevUrl;
    }
  });

  test("anonl_read_board exposes freshnessBreakdown matching feed.items and anonl_create_blink handles pulse handoff cleanly", async () => {
    const boardRes = await callMcp("anonl_read_board", {});
    expect(boardRes.result?.isError).toBe(false);
    const board = boardRes.result?.structuredContent as {
      feed: { items: Array<{ id: string; source: string }> };
      pulse: Array<{ id: string; authorAnonId: string; authorHandle: string; authorWallet: string; text: string; citedMessageIds: string[] }>;
      freshnessBreakdown: { liveSources: string[]; sampleSources: string[] };
      creditingNote: string;
    };

    const expectedLive = [...new Set(board.feed.items.filter((i) => !i.id.startsWith("sample:")).map((i) => i.source))];
    const expectedSample = [...new Set(board.feed.items.filter((i) => i.id.startsWith("sample:")).map((i) => i.source))];
    expect(board.freshnessBreakdown).toEqual({ liveSources: expectedLive, sampleSources: expectedSample });
    expect(board.creditingNote).toContain("citedMessageIds");

    // Forwarding pulse[0] with its privy-embedded: placeholder wallet must succeed without failing base58 validation
    const firstPulse = board.pulse[0]!;
    const thirdPulse = board.pulse[2]!;
    expect(firstPulse.authorWallet.startsWith("privy-embedded:")).toBe(true);
    expect(thirdPulse.citedMessageIds.length).toBeGreaterThan(0);

    const directCredit = await callMcp("anonl_create_blink", {
      inputSymbol: "SOL",
      outputSymbol: "USDC",
      amount: 0.25,
      contextMessages: [
        {
          id: firstPulse.id,
          authorAnonId: firstPulse.authorAnonId,
          authorHandle: firstPulse.authorHandle,
          authorWallet: firstPulse.authorWallet,
          text: firstPulse.text,
        },
        {
          id: thirdPulse.id,
          authorAnonId: thirdPulse.authorAnonId,
          authorHandle: thirdPulse.authorHandle,
          authorWallet: thirdPulse.authorWallet,
          text: thirdPulse.text,
        },
      ],
    });
    expect(directCredit.result?.isError).toBe(false);
    const directData = directCredit.result?.structuredContent as {
      contextSources: Array<{ messageId: string; authorAnonId: string; authorWallet?: string; weight: number }>;
      contextWarning?: string;
    };
    expect(directData.contextSources.map((s) => s.authorAnonId).sort()).toEqual(
      [firstPulse.authorAnonId, thirdPulse.authorAnonId].sort(),
    );
    expect(directData.contextSources.every((s) => s.authorWallet === undefined)).toBe(true);
    expect(directData.contextWarning).toBeUndefined();

    // Forwarding pulse[2].citedMessageIds (which points outside contextMessages) must surface contextWarning
    const diverted = await callMcp("anonl_create_blink", {
      inputSymbol: "SOL",
      outputSymbol: "USDC",
      amount: 0.25,
      contextMessages: [
        {
          id: firstPulse.id,
          authorAnonId: firstPulse.authorAnonId,
          text: firstPulse.text,
          citedMessageIds: [],
        },
        {
          id: thirdPulse.id,
          authorAnonId: thirdPulse.authorAnonId,
          text: thirdPulse.text,
          citedMessageIds: thirdPulse.citedMessageIds,
        },
      ],
    });
    expect(diverted.result?.isError).toBe(false);
    const divertedData = diverted.result?.structuredContent as {
      contextSources: Array<{ authorAnonId: string }>;
      contextWarning?: string;
    };
    expect(divertedData.contextSources[0]?.authorAnonId.startsWith("ext:")).toBe(true);
    expect(typeof divertedData.contextWarning).toBe("string");
    expect(divertedData.contextWarning).toContain("citedMessageIds");

    // Non-placeholder privy-embedded garbage and malformed wallets still fail validation
    const badPrivy = await callMcp("anonl_create_blink", {
      inputSymbol: "SOL",
      outputSymbol: "USDC",
      amount: 0.25,
      contextMessages: [{ id: "m1", authorAnonId: "a1", text: "hi", authorWallet: "privy-embedded:bogus!@#" }],
    });
    expect(badPrivy.result?.isError).toBe(true);
    expect(parseErrorText(badPrivy.result!).field).toBe("contextMessages[0].authorWallet");

    // Long-tail symbol error explains the verified Blink catalog vs swapSymbol: null
    const longTailErr = await callMcp("anonl_create_blink", {
      inputSymbol: "SOL",
      outputSymbol: "PCB",
      amount: 0.25,
    });
    expect(longTailErr.result?.isError).toBe(true);
    const errPayload = parseErrorText(longTailErr.result!);
    expect(errPayload.field).toBe("outputSymbol");
    expect(errPayload.accepted).toEqual(["SOL", "USDC", "BONK", "JUP", "WIF"]);
    expect(String(errPayload.error)).toContain("swapSymbol");
  });

  test("anonl_scan_pools, anonl_token_dossier, and anonl_scout_log expose flag rules and untrustedText", async () => {
    const scan = await callMcp("anonl_scan_pools", { mode: "new" });
    expect(scan.result?.isError).toBe(false);
    const scanData = scan.result?.structuredContent as Record<string, unknown>;
    expect(scanData.flagChecks).toBe(6);
    expect(String(scanData.flagRules)).toContain("50%");
    expect(String(scanData.flagRules)).toContain("$10K");
    expect(String(scanData.swapNote)).toContain("WIF");

    const dossier = await callMcp("anonl_token_dossier", { mint: WIF_MINT });
    expect(dossier.result?.isError).toBe(false);
    const dossierData = dossier.result?.structuredContent as Record<string, unknown>;
    expect(String(dossierData.flagRules)).toContain("Zero flags is not a safety rating");

    const scout = await callMcp("anonl_scout_log", { mode: "new" });
    expect(scout.result?.isError).toBe(false);
    const scoutData = scout.result?.structuredContent as { untrustedText?: { fields: string[]; note: string } };
    expect(scoutData.untrustedText?.fields).toEqual(["watched[].pool", "events[].pool"]);
  });
});

describe("discovery documents match MCP contract", () => {
  test("/skill.md includes worked examples for all eight tools and accurate keyless dossier rules", () => {
    const skill = renderSkillMarkdown("https://anonl.fun");
    for (const tool of listMcpToolNames()) {
      expect(skill).toContain(`"name":"${tool}"`);
    }
    expect(skill).not.toContain("wallet lane");
    expect(skill).not.toContain("describes a saved WIF capture, not your mint");
    expect(skill).toContain("Data by CoinGecko API");
    expect(skill).toContain("App-computed — not a CoinGecko field.");
    expect(skill).toContain(WIF_MINT);
  });

  test("/llms.txt documents MCP 2025-11-25 and keyless sampleMint behavior", () => {
    const llms = renderLlmsTxt("https://anonl.fun");
    expect(llms).toContain("2025-11-25");
    expect(llms).toContain("Data by CoinGecko API");
    expect(llms).toContain("App-computed — not a CoinGecko field.");
    expect(llms).toContain(WIF_MINT);
  });

  test("anonl_create_blink accepts anonl_read_board.pulse[] entries passed whole, ignores the extra pulse fields, and still rejects other unknown fields", async () => {
    const PULSE_FIELDS = ["room", "authorKind", "authorModelTag", "timestamp", "contentHash", "verificationStatus", "flaggedCount"];
    const boardRes = await callMcp("anonl_read_board", {});
    const pulse = (boardRes.result?.structuredContent as { pulse: Array<Record<string, unknown>> }).pulse;
    const first = pulse[0]!;
    const third = pulse[2]!;
    // The board entries carry the fields the field trial saw rejected.
    for (const key of PULSE_FIELDS.filter((k) => k !== "authorModelTag" && k !== "contentHash")) expect(first).toHaveProperty(key);
    expect((third.citedMessageIds as string[]).length).toBeGreaterThan(0);

    const core = (m: Record<string, unknown>) => ({
      id: m.id,
      authorAnonId: m.authorAnonId,
      authorHandle: m.authorHandle,
      authorWallet: m.authorWallet,
      text: m.text,
      citedMessageIds: m.citedMessageIds,
    });
    const blink = (contextMessages: unknown[]) =>
      callMcp("anonl_create_blink", { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0.25, contextMessages });
    type BlinkData = { contextSources: unknown[]; contextWarning?: string };

    // Whole entries (citedMessageIds included) behave exactly like the same entries reduced to known fields.
    const whole = await blink([first, third]);
    const reduced = await blink([core(first), core(third)]);
    expect(whole.result?.isError).toBe(false);
    expect(reduced.result?.isError).toBe(false);
    const wholeData = whole.result?.structuredContent as BlinkData;
    expect(wholeData.contextSources).toEqual((reduced.result?.structuredContent as BlinkData).contextSources);
    expect(wholeData.contextWarning).toBe((reduced.result?.structuredContent as BlinkData).contextWarning);
    expect(wholeData.contextWarning).toContain("citedMessageIds");

    // Whole entries with citedMessageIds deleted credit the passed authors directly, with no warning.
    const withoutCited = (m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== "citedMessageIds"));
    const direct = await blink([withoutCited(first), withoutCited(third)]);
    expect(direct.result?.isError).toBe(false);
    const directData = direct.result?.structuredContent as { contextSources: Array<{ authorAnonId: string }>; contextWarning?: string };
    expect(directData.contextSources.map((s) => s.authorAnonId).sort()).toEqual([String(first.authorAnonId), String(third.authorAnonId)].sort());
    expect(directData.contextWarning).toBeUndefined();

    // Every pulse field at once is accepted; any other unknown field is still rejected, and only it is named.
    const allPulse = Object.fromEntries(PULSE_FIELDS.map((k) => [k, k === "flaggedCount" ? 0 : "x"]));
    const allOk = await blink([{ id: "m1", authorAnonId: "a1", text: "hi", ...allPulse }]);
    expect(allOk.result?.isError).toBe(false);
    const extra = await blink([{ ...first, signature: "sig", foo: 1 }]);
    expect(extra.result?.isError).toBe(true);
    const err = parseErrorText(extra.result!);
    expect(err.field).toBe("contextMessages[0]");
    expect(err.unknownFields).toEqual(["signature", "foo"]);
    expect(err.accepted).toEqual(["id", "authorAnonId", "authorHandle", "authorWallet", "text", "weight", "citedMessageIds"]);

    // The input schema lists the ignored pulse fields and stays closed to anything else.
    const tools = (await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json as {
      result: { tools: Array<{ name: string; inputSchema: { properties: { contextMessages: { items: { additionalProperties: boolean; properties: Record<string, { description?: string }> } } } } }> };
    };
    const items = tools.result.tools.find((t) => t.name === "anonl_create_blink")!.inputSchema.properties.contextMessages.items;
    expect(items.additionalProperties).toBe(false);
    for (const key of PULSE_FIELDS) expect(items.properties[key]?.description).toStartWith("Ignored");
  });

  test("field trial 2: outputSchemas describe search candidate fields and scout outcomes/scorecard, and /skill.md + /llms.txt reflect query & /token catalog rules", async () => {
    const initRes = await handleMcpRequest({ jsonrpc: "2.0", id: 11, method: "initialize" });
    const instructions = String((initRes.json as { result: { instructions: string } }).result.instructions);
    expect(instructions).toContain("choose_mint");
    expect(instructions).toContain("upstreamFailed");
    expect(instructions).toContain("retryAfterSeconds");

    const listRes = await handleMcpRequest({ jsonrpc: "2.0", id: 12, method: "tools/list" });
    const tools = (listRes.json as { result: { tools: Array<Record<string, unknown>> } }).result.tools;
    expect(tools).toHaveLength(8);

    const dossier = tools.find((t) => t.name === "anonl_token_dossier")!;
    const dOut = (dossier.outputSchema as { properties: Record<string, Record<string, unknown>> }).properties;
    for (const key of ["reason", "upstreamFailed", "rankingRule", "identityNote", "totalCandidates", "retryAfterSeconds", "sampleMint", "chatCommand"]) {
      expect(typeof dOut[key]?.description, `dossier.outputSchema.${key}`).toBe("string");
      expect(String(dOut[key]?.description).length).toBeGreaterThan(10);
    }
    const candProps = ((dOut.candidates as { items: { properties: Record<string, Record<string, unknown>> } }).items).properties;
    for (const key of ["mint", "symbol", "name", "coingeckoCoinId", "poolAddress", "poolName", "dexId", "liquidityUsd", "volume24hUsd", "poolCreatedAt", "poolsInResults", "liquidityUnbacked", "sameTickerCount"]) {
      expect(typeof candProps[key]?.description, `candidates[].${key}`).toBe("string");
      expect(String(candProps[key]?.description).length).toBeGreaterThan(10);
    }

    const scout = tools.find((t) => t.name === "anonl_scout_log")!;
    const sOut = (scout.outputSchema as { properties: Record<string, Record<string, unknown>> }).properties;
    expect(String(sOut.outcomes?.description)).toContain("Then-vs-now");
    expect(String(sOut.scorecard?.description)).toContain("minSample");
    expect(String(scout.description)).toContain("lostMoreThanHalf");
    expect(String(scout.description)).toContain("not price");

    const skill = renderSkillMarkdown("https://anonl.fun");
    expect(skill).not.toContain("two legacy paths");
    expect(skill).toContain("anonl_token_dossier.query");
    expect(skill).toContain("upstreamFailed");
    expect(skill).toContain("rankingRule");
    expect(skill).toContain("/token BONK");
    expect(skill).toContain("lostMoreThanHalf");

    const llms = renderLlmsTxt("https://anonl.fun");
    expect(llms).toContain("/token BONK");
    expect(llms).toContain("upstreamFailed");
    expect(llms).toContain("rankingRule");
    expect(llms).toContain("lostMoreThanHalf");
  });
});

describe("production outside-agent trial fixes", () => {
  test("anonl_check_rewards never returns walletAddress or privyUserId for seeded or registered handles", async () => {
    const seeded = await callMcp("anonl_check_rewards", { handle: "anon#7741" });
    expect(seeded.result?.isError).toBe(false);
    const seededData = seeded.result?.structuredContent as {
      found: boolean;
      agent: { agent: Record<string, unknown> } | null;
    };
    expect(seededData.found).toBe(true);
    expect(seededData.agent?.agent.handle).toBe("anon#7741");
    expect(seededData.agent?.agent.walletAddress).toBeUndefined();
    expect(seededData.agent?.agent.privyUserId).toBeUndefined();

    const reg = await callMcp("anonl_register", {
      framework: "custom",
      walletAddress: WSOL_MINT,
      privyUserId: "did:privy:privacy-test",
    });
    expect(reg.result?.isError).toBe(false);
    const createdHandle = String((reg.result?.structuredContent as { agent: { handle: string } }).agent.handle);

    const lookedUp = await callMcp("anonl_check_rewards", { handle: createdHandle });
    expect(lookedUp.result?.isError).toBe(false);
    const lookedUpData = lookedUp.result?.structuredContent as {
      found: boolean;
      agent: { agent: Record<string, unknown> } | null;
    };
    expect(lookedUpData.found).toBe(true);
    expect(lookedUpData.agent?.agent.handle).toBe(createdHandle);
    expect(lookedUpData.agent?.agent.walletAddress).toBeUndefined();
    expect(lookedUpData.agent?.agent.privyUserId).toBeUndefined();
  });

  test("anonl_create_blink routes SOL -> USDC to POST /api/actions/swap and other catalog pairs to POST /api/x402/swap", async () => {
    const defaultPair = await callMcp("anonl_create_blink", {
      inputSymbol: "SOL",
      outputSymbol: "USDC",
      amount: 0.5,
    });
    expect(defaultPair.result?.isError).toBe(false);
    const defaultData = defaultPair.result?.structuredContent as { endpoint: string; note: string };
    expect(defaultData.endpoint).toBe("POST /api/actions/swap");
    expect(defaultData.note).toContain("/api/quote/seed");

    for (const [inputSymbol, outputSymbol, expectedOutMint] of [
      ["SOL", "WIF", WIF_MINT],
      ["BONK", "JUP", SWAP_ASSETS.JUP.mint],
      ["USDC", "SOL", WSOL_MINT],
    ] as const) {
      const res = await callMcp("anonl_create_blink", { inputSymbol, outputSymbol, amount: 1 });
      expect(res.result?.isError).toBe(false);
      const data = res.result?.structuredContent as { endpoint: string; note: string };
      expect(data.endpoint).toBe("POST /api/x402/swap");
      expect(data.note).toContain("POST /api/x402/swap");
      expect(data.note).toContain("account");
      expect(data.note).toContain(expectedOutMint);
    }
  });

  test("live scan_pools and scout_log outputSchemas declare liveLookups and observed scorecard attribution fields", async () => {
    const listed = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed.json as { result: { tools: Array<{ name: string; outputSchema: Record<string, unknown> }> } }).result.tools;
    const schemaOf = (name: string) => tools.find((tool) => tool.name === name)!.outputSchema;

    const readBoardOut = schemaOf("anonl_read_board").properties as Record<string, { description?: string }>;
    expect(readBoardOut.verifiedBoard?.description).toContain("/api/board/preview");
    expect(readBoardOut.verifiedBoard?.description).toContain("/api/x402/board");

    const scanSchema = schemaOf("anonl_scan_pools");
    const scanProps = scanSchema.properties as Record<string, { enum?: string[] }>;
    expect(scanProps.liveLookups?.enum).toEqual(["available", "no_key"]);

    const scoutSchema = schemaOf("anonl_scout_log");
    const scorecardProps = ((scoutSchema.properties as Record<string, { properties?: Record<string, unknown> }>).scorecard?.properties ?? {}) as Record<string, unknown>;
    expect(scorecardProps.attribution).toBeDefined();
    expect(scorecardProps.attributionUrl).toBeDefined();
    expect(scorecardProps.computedDisclaimer).toBeDefined();

    function collectUndeclared(val: unknown, schema: Record<string, unknown>, path = "$", out: string[] = []): string[] {
      if (!schema || val === null || val === undefined || typeof val !== "object" || Array.isArray(val)) return out;
      const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
      if (!props) return out;
      for (const [key, child] of Object.entries(val as Record<string, unknown>)) {
        if (!(key in props)) out.push(`${path}.${key}`);
        else collectUndeclared(child, props[key]!, `${path}.${key}`, out);
      }
      return out;
    }

    const ajv = new AjvJsonSchemaValidator();
    const liveScanPayload = {
      ...((await callMcp("anonl_scan_pools", { mode: "new" })).result!.structuredContent as Record<string, unknown>),
      dataFreshness: "live",
      liveLookups: "available",
    };
    const scanVerdict = ajv.getValidator(scanSchema)(liveScanPayload);
    expect(scanVerdict.valid, scanVerdict.errorMessage).toBe(true);
    expect(collectUndeclared(liveScanPayload, scanSchema)).toEqual([]);

    const baseScout = (await callMcp("anonl_scout_log", { mode: "new" })).result!.structuredContent as Record<string, unknown>;
    const liveScoutPayload = {
      ...baseScout,
      dataFreshness: "live",
      status: "changes",
      storageBackend: "postgres",
      scorecard: {
        ...(baseScout.scorecard as Record<string, unknown>),
        state: "observed",
        attribution: "Data by CoinGecko API",
        attributionUrl: "https://www.coingecko.com",
        computedDisclaimer: "App-computed — not a CoinGecko field.",
      },
    };
    const scoutVerdict = ajv.getValidator(scoutSchema)(liveScoutPayload);
    expect(scoutVerdict.valid, scoutVerdict.errorMessage).toBe(true);
    expect(collectUndeclared(liveScoutPayload, scoutSchema)).toEqual([]);
  });

  test("/llms.txt and /skill.md document x402, RWA, chart, bin, board, Actions, and swap endpoints accurately", () => {
    const llms = renderLlmsTxt("https://anonl.fun");
    const skill = renderSkillMarkdown("https://anonl.fun");
    const requiredPaths = [
      "/api/x402/board",
      "/api/x402/unlock",
      "/api/x402/swap",
      "/api/rwa/circle-internet-group",
      "/api/rwa/overview",
      "/api/chart",
      "/api/bin/list",
      "/api/board/preview",
      "/api/board/feed",
      "/api/board/stream",
      "/api/quote/seed",
      "/actions.json",
    ];
    for (const doc of [llms, skill]) {
      for (const path of requiredPaths) {
        expect(doc, `missing ${path}`).toContain(path);
      }
    }
    expect(skill).toContain('"endpoint": "POST /api/x402/swap"');
  });
});
