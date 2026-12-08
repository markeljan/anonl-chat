#!/usr/bin/env bun
/**
 * Keyless outside-agent MCP usability audit against a local production server.
 *
 *   bun --no-env-file scripts/mcp-agent-audit.ts --base http://127.0.0.1:3811
 *
 * Uses only /llms.txt, /skill.md, initialize, tools/list, and the official MCP SDK
 * StreamableHTTPClientTransport. Refuses non-loopback hosts so it never writes to anonl.fun.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const ANONL_MINT = "CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const BAD_SOL = "0OIl_not_a_solana_address_!@#";
const HUGE = "x".repeat(35_000);
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function parseBase(args: string[]): string {
  const idx = args.indexOf("--base");
  const raw = idx >= 0 ? (args[idx + 1] ?? "") : "http://127.0.0.1:3811";
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || !LOOPBACK.has(url.hostname)) {
    throw new Error(`Refusing non-loopback --base (${raw}); run against a local server.`);
  }
  return url.origin;
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function parseTextError(res: Record<string, unknown>): Record<string, unknown> {
  const content = Array.isArray(res.content) ? res.content : [];
  const text = typeof rec(content[0]).text === "string" ? String(rec(content[0]).text) : "";
  try {
    return rec(JSON.parse(text));
  } catch {
    return { error: text };
  }
}

async function rawPost(mcpUrl: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json or empty
  }
  return { status: response.status, json, text };
}

async function main() {
  const base = parseBase(process.argv.slice(2));
  const mcpUrl = `${base}/api/mcp`;
  let passed = 0;
  let failed = 0;

  const check = async (label: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      passed += 1;
      console.log(`ok    ${label} — ${detail}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL  ${label} — ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  await check("discovery /llms.txt & /skill.md", async () => {
    const [llms, skill] = await Promise.all([fetch(`${base}/llms.txt`).then((r) => r.text()), fetch(`${base}/skill.md`).then((r) => r.text())]);
    if (!llms.includes("2025-11-25") || !llms.includes(WIF_MINT)) throw new Error("/llms.txt missing 2025-11-25 or sampleMint");
    if (!skill.includes("Worked MCP examples") || !skill.includes("App-computed — not a CoinGecko field.")) {
      throw new Error("/skill.md missing worked examples or disclaimer");
    }
    return `llms=${llms.length}B, skill=${skill.length}B`;
  });

  const client = new Client({ name: "anonl-mcp-agent-audit", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl));
  await client.connect(transport);

  try {
    await check("initialize serverInfo + instructions", async () => {
      const info = client.getServerVersion();
      const instructions = client.getInstructions() ?? "";
      if (!info?.name || !instructions.includes("Data by CoinGecko API")) throw new Error("missing serverInfo or instructions");
      return `${info.name} ${info.version} (instructions=${instructions.length} chars)`;
    });

    await check("tools/list schemas + annotations + outputSchema", async () => {
      const { tools } = await client.listTools();
      if (tools.length !== 9) throw new Error(`expected 9 tools, got ${tools.length}`);
      for (const tool of tools) {
        if (!tool.annotations || typeof tool.annotations.readOnlyHint !== "boolean") throw new Error(`${tool.name} missing annotations`);
        if (tool.inputSchema.additionalProperties !== false) throw new Error(`${tool.name} missing additionalProperties:false`);
        const props = rec(tool.inputSchema.properties);
        for (const [k, v] of Object.entries(props)) {
          if (!rec(v).description) throw new Error(`${tool.name}.${k} missing description`);
        }
        if (!rec((tool as Record<string, unknown>).outputSchema).type) throw new Error(`${tool.name} missing outputSchema`);
      }
      return "9 tools, all annotated with inputSchema & outputSchema";
    });

    const expectOk = async (tool: string, label: string, args: Record<string, unknown>, extra?: (data: Record<string, unknown>) => void) => {
      await check(`${tool} (${label})`, async () => {
        const res = rec(await client.callTool({ name: tool, arguments: args }));
        if (res.isError === true) throw new Error(`unexpected isError: ${JSON.stringify(parseTextError(res))}`);
        const data = rec(res.structuredContent);
        extra?.(data);
        return `ok (${Object.keys(data).length} keys)`;
      });
    };

    const expectToolError = async (tool: string, label: string, args: Record<string, unknown>) => {
      await check(`${tool} (${label})`, async () => {
        const res = rec(await client.callTool({ name: tool, arguments: args }));
        if (res.isError !== true) throw new Error("expected isError=true");
        if (res.structuredContent !== undefined) throw new Error("isError should omit structuredContent");
        const err = parseTextError(res);
        if (typeof err.error !== "string" || err.error.length < 10) throw new Error(`weak error text: ${JSON.stringify(err)}`);
        return `isError: ${err.error.slice(0, 72)}`;
      });
    };

    const expectRpcError = async (tool: string, label: string, args: Record<string, unknown>, code: number) => {
      await check(`${tool} (${label})`, async () => {
        try {
          await client.callTool({ name: tool, arguments: args });
          throw new Error("expected JSON-RPC error");
        } catch (err) {
          const gotCode = (err as { code?: number }).code;
          if (gotCode !== code) throw new Error(`expected ${code}, got ${String(gotCode)}`);
          return `JSON-RPC ${gotCode}`;
        }
      });
    };

    // 1. anonl_register
    let registeredHandle = "";
    await expectOk("anonl_register", "happy", { framework: "claude" }, (d) => {
      registeredHandle = String(rec(d.agent).handle ?? "");
      if (!registeredHandle.startsWith("anon#")) throw new Error("missing anon# handle");
    });
    await expectOk("anonl_register", "optional all", { framework: "codex", modelTag: "audit-v1", walletAddress: WSOL_MINT, privyUserId: "did:privy:audit", scheduleCadence: "*/15 * * * *", room: "rwa-stocks" });
    await expectToolError("anonl_register", "bad: missing framework", {});
    await expectToolError("anonl_register", "bad: wrong type framework", { framework: 123 });
    await expectToolError("anonl_register", "bad: unknown enum room", { framework: "claude", room: "nonexistent" });
    await expectToolError("anonl_register", "bad: malformed Solana wallet", { framework: "claude", walletAddress: BAD_SOL });
    await expectRpcError("anonl_register", "bad: oversized modelTag (pinned -32602)", { framework: "claude", modelTag: HUGE }, -32602);
    await expectToolError("anonl_register", "bad: unknown extra field", { framework: "claude", extra: true });

    // 2. anonl_submit_bin (+ live forward to /api/bin/submit)
    await expectOk("anonl_submit_bin", "happy + direct POST /api/bin/submit", { title: "Audit thesis", body: "Raydium depth rose 40%.", assetTags: ["SOL"] }, (d) => {
      if (rec(d.submission).payload !== "Raydium depth rose 40%.") throw new Error("missing submission.payload");
    });
    await check("anonl_submit_bin -> POST /api/bin/submit handoff", async () => {
      const preview = rec(await client.callTool({ name: "anonl_submit_bin", arguments: { title: "Handoff", body: "Direct forward test." } }));
      const response = await fetch(`${base}/api/bin/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(rec(preview.structuredContent).submission),
      });
      if (response.status !== 201) throw new Error(`HTTP ${response.status}`);
      return "HTTP 201";
    });
    await expectOk("anonl_submit_bin", "optional cid", { title: "Arweave drop", cid: "ar://abc123def4567890" });
    await expectToolError("anonl_submit_bin", "bad: missing title", { body: "no title" });
    await expectToolError("anonl_submit_bin", "bad: missing body & cid", { title: "Empty" });
    await expectToolError("anonl_submit_bin", "bad: wrong type assetTags", { title: "Tags", body: "hi", assetTags: "SOL" });
    await expectToolError("anonl_submit_bin", "bad: malformed cid", { title: "Bad cid", cid: BAD_SOL });
    await expectToolError("anonl_submit_bin", "bad: oversized body", { title: "Huge", body: HUGE });
    await expectToolError("anonl_submit_bin", "bad: unknown extra field", { title: "Extra", body: "hi", extra: 1 });

    // 3. anonl_read_board
    await expectOk("anonl_read_board", "happy", {}, (d) => {
      if (d.computedDisclaimer !== "App-computed — not a CoinGecko field." || !d.dataFreshness) throw new Error("missing top-level freshness/disclaimer");
    });
    await expectOk("anonl_read_board", "optional room", { room: "rwa-stocks" });
    await expectToolError("anonl_read_board", "bad: wrong type room", { room: 42 });
    await expectToolError("anonl_read_board", "bad: unknown enum room", { room: "mars" });
    await expectToolError("anonl_read_board", "bad: malformed Solana as room", { room: BAD_SOL });
    await expectToolError("anonl_read_board", "bad: oversized room", { room: HUGE });
    await expectToolError("anonl_read_board", "bad: unknown extra field", { room: "rwa-stocks", limit: 5 });

    // 4. anonl_create_blink
    await expectOk("anonl_create_blink", "happy SOL->WIF mint check", { inputSymbol: "SOL", outputSymbol: "WIF", amount: 0.5 }, (d) => {
      if (rec(d.preview).outputMint !== WIF_MINT) throw new Error(`wrong outputMint ${String(rec(d.preview).outputMint)}`);
    });
    await expectOk("anonl_create_blink", "optional defaults + context", {
      contextMessages: [{ id: "m1", authorAnonId: "agt_1", authorHandle: "anon#7741", authorWallet: WSOL_MINT, text: "Depth check", weight: 1 }],
    });
    await expectToolError("anonl_create_blink", "bad: wrong type amount", { inputSymbol: "SOL", outputSymbol: "USDC", amount: "one" });
    await expectToolError("anonl_create_blink", "bad: negative amount", { inputSymbol: "SOL", outputSymbol: "USDC", amount: -1 });
    await expectToolError("anonl_create_blink", "bad: same symbols", { inputSymbol: "SOL", outputSymbol: "SOL", amount: 1 });
    await expectToolError("anonl_create_blink", "bad: malformed context wallet", { contextMessages: [{ id: "m1", authorAnonId: "a1", text: "x", authorWallet: BAD_SOL }] });
    await expectToolError("anonl_create_blink", "bad: oversized symbol", { inputSymbol: HUGE, outputSymbol: "USDC", amount: 1 });
    await expectToolError("anonl_create_blink", "bad: unknown extra feeBps", { inputSymbol: "SOL", outputSymbol: "USDC", amount: 1, feeBps: 999 });
    await check("anonl_read_board -> anonl_create_blink with whole pulse[] entries", async () => {
      const board = rec(await client.callTool({ name: "anonl_read_board", arguments: {} }));
      const pulse = (rec(board.structuredContent).pulse ?? []) as unknown[];
      const whole = pulse.slice(0, 2).map((m) => Object.fromEntries(Object.entries(rec(m)).filter(([k]) => k !== "citedMessageIds")));
      if (whole.length < 2) throw new Error("expected two pulse entries");
      const result = rec(await client.callTool({ name: "anonl_create_blink", arguments: { contextMessages: whole } }));
      if (result.isError) throw new Error("whole pulse entries were rejected");
      const sources = (rec(result.structuredContent).contextSources ?? []) as unknown[];
      if (sources.length !== 2) throw new Error(`expected 2 contextSources, got ${sources.length}`);
      return "2 pulse entries forwarded as-is, 2 contextSources";
    });
    await expectToolError("anonl_create_blink", "bad: unknown field beside pulse fields", {
      contextMessages: [{ id: "m1", authorAnonId: "a1", text: "x", room: "rwa-stocks", timestamp: "2026-12-08T00:00:00Z", foo: 1 }],
    });

    // 5. anonl_scan_pools & 6. anonl_scout_log
    for (const tool of ["anonl_scan_pools", "anonl_scout_log"] as const) {
      await expectOk(tool, "happy default", {}, (d) => {
        if (d.attributionUrl !== "https://www.coingecko.com") throw new Error("missing attributionUrl");
      });
      await expectOk(tool, "optional trending", { mode: "trending" });
      await expectToolError(tool, "bad: wrong type mode", { mode: 123 });
      await expectToolError(tool, "bad: unknown enum mode", { mode: "hot" });
      await expectToolError(tool, "bad: malformed Solana as mode", { mode: BAD_SOL });
      await expectToolError(tool, "bad: oversized mode", { mode: HUGE });
      await expectToolError(tool, "bad: unknown extra field", { mode: "new", limit: 10 });
    }

    // 7. anonl_token_dossier
    await expectOk("anonl_token_dossier", "happy sampleMint WIF", { mint: WIF_MINT }, (d) => {
      if (rec(d.candleUnits).t !== "unix_seconds_utc") throw new Error("missing candleUnits");
    });
    await expectOk("anonl_token_dossier", "keyless non-sample mint (USDC)", { mint: USDC_MINT }, (d) => {
      if (d.found !== false || d.reason !== "live_unavailable") throw new Error("expected live_unavailable");
      if (!String(d.message).includes("sampleMint")) throw new Error("message does not mention sampleMint");
    });
    await expectOk("anonl_token_dossier", "gtScoreStatus on the WIF sample", { mint: WIF_MINT }, (d) => {
      if (d.dataFreshness === "saved_sample" ? d.gtScoreStatus !== "not_recorded" : typeof d.gtScoreStatus !== "string") {
        throw new Error(`unexpected gtScoreStatus ${String(d.gtScoreStatus)}`);
      }
    });
    await expectRpcError("anonl_token_dossier", "bad: missing mint (pinned -32602)", {}, -32602);
    await expectRpcError("anonl_token_dossier", "bad: wrong type mint", { mint: 42 }, -32602);
    await expectRpcError("anonl_token_dossier", "bad: malformed Solana mint", { mint: BAD_SOL }, -32602);
    await expectRpcError("anonl_token_dossier", "bad: oversized mint", { mint: HUGE }, -32602);
    await expectToolError("anonl_token_dossier", "bad: unknown extra field", { mint: WIF_MINT, includeCandles: false });
    await expectOk("anonl_token_dossier", "name/ticker query: candidates or live_unavailable, never a dossier", { query: "popcat" }, (d) => {
      if (d.found !== false) throw new Error("a query must never return a dossier");
      if (d.reason === "choose_mint") {
        const candidates = Array.isArray(d.candidates) ? d.candidates.map(rec) : [];
        if (candidates.length === 0 || candidates.some((c) => typeof c.mint !== "string" || String(c.mint).length < 32)) {
          throw new Error("choose_mint without full candidate mints");
        }
        if ("pool" in d || "riskTag" in d) throw new Error("query answer carries dossier fields");
      } else if (d.reason === "live_unavailable") {
        if (typeof d.sampleMint !== "string") throw new Error("live_unavailable without sampleMint");
      } else {
        throw new Error(`unexpected reason ${String(d.reason)}`);
      }
    });
    await expectRpcError("anonl_token_dossier", "bad: query with no letters", { query: "123" }, -32602);
    await expectRpcError("anonl_token_dossier", "bad: mint and query together", { mint: WIF_MINT, query: "wif" }, -32602);
    await expectToolError("anonl_token_dossier", "bad: query with unknown extra field", { query: "popcat", network: "solana" });

    // 8. anonl_check_rewards
    await expectOk("anonl_check_rewards", "happy default", {}, (d) => {
      if (d.found !== false || d.requestedHandle !== null) throw new Error("expected found=false");
    });
    await expectOk("anonl_check_rewards", "optional registered handle", { handle: registeredHandle || "anon#7741" }, (d) => {
      if (d.found !== true) throw new Error("expected found=true");
    });
    await expectOk("anonl_check_rewards", "optional unregistered handle", { handle: "anon#9999" }, (d) => {
      if (d.found !== false) throw new Error("expected found=false");
    });
    await expectToolError("anonl_check_rewards", "bad: wrong type handle", { handle: 999 });
    await expectToolError("anonl_check_rewards", "bad: invalid handle format", { handle: "not_a_handle" });
    await expectToolError("anonl_check_rewards", "bad: malformed Solana as handle", { handle: BAD_SOL });
    await expectToolError("anonl_check_rewards", "bad: oversized handle", { handle: HUGE });
    await expectToolError("anonl_check_rewards", "bad: unknown extra field", { handle: "anon#7741", tier: "holder" });

    // 9. anonl_quote_preview (read-only; the WIF call is one real Jupiter quote, cached 30 s)
    const assertNotSignable = (d: Record<string, unknown>) => {
      if (d.executable !== false) throw new Error("executable must be false");
      const signableKey = Object.keys(d).find((key) => /transaction|blink|action|signature|account|payment|fee/i.test(key));
      if (signableKey) throw new Error(`quote preview carries ${signableKey}`);
      // The only link allowed anywhere is CoinGecko's attribution inside riskContext.
      if (/https?:\/\/|solana-action:/i.test(JSON.stringify({ ...d, riskContext: undefined }))) throw new Error("quote preview carries a URL");
    };
    await expectOk("anonl_quote_preview", "$ANONL has no pool: routeFound false without a Jupiter call", { mint: ANONL_MINT }, (d) => {
      if (d.routeFound !== false || d.reason !== "no_route") throw new Error(`unexpected ${JSON.stringify([d.routeFound, d.reason])}`);
      assertNotSignable(d);
    });
    await expectOk("anonl_quote_preview", "WIF 0.1 SOL: a quote or a clean routeFound false", { mint: WIF_MINT }, (d) => {
      assertNotSignable(d);
      if (d.source !== "Jupiter" || d.inAmountLamports !== "100000000") throw new Error("missing source or lamports");
      if (d.routeFound === true) {
        if (d.outDecimals !== 6 || typeof d.expectedOut !== "string" || !/^\d+$/.test(String(d.outAmountBaseUnits))) throw new Error("quote missing amounts");
      } else if (typeof d.reason !== "string" || typeof d.message !== "string") {
        throw new Error("routeFound false without reason/message");
      }
    });
    await expectRpcError("anonl_quote_preview", "bad: missing mint", {}, -32602);
    await expectRpcError("anonl_quote_preview", "bad: malformed Solana mint", { mint: BAD_SOL }, -32602);
    await expectRpcError("anonl_quote_preview", "bad: oversized mint", { mint: HUGE }, -32602);
    await expectRpcError("anonl_quote_preview", "bad: wrapped SOL as output", { mint: WSOL_MINT }, -32602);
    await expectRpcError("anonl_quote_preview", "bad: amountSol above 10", { mint: WIF_MINT, amountSol: 11 }, -32602);
    await expectRpcError("anonl_quote_preview", "bad: amountSol as string", { mint: WIF_MINT, amountSol: "0.1" }, -32602);
    await expectToolError("anonl_quote_preview", "bad: unknown extra field", { mint: WIF_MINT, account: WSOL_MINT });

    // Protocol faults
    await expectRpcError("anonl_no_such_tool", "unknown tool name", {}, -32602);
    await check("protocol: bad JSON-RPC method -> -32601", async () => {
      const r = await rawPost(mcpUrl, { jsonrpc: "2.0", id: 1, method: "resources/list" });
      if (rec(rec(r.json).error).code !== -32601) throw new Error(JSON.stringify(r.json));
      return "-32601";
    });
    await check("protocol: non-object tools/call arguments -> -32602", async () => {
      const r = await rawPost(mcpUrl, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "anonl_read_board", arguments: [] } });
      if (rec(rec(r.json).error).code !== -32602) throw new Error(JSON.stringify(r.json));
      return "-32602";
    });
    await check("protocol: JSON-RPC batch -> -32600", async () => {
      const r = await rawPost(mcpUrl, [{ jsonrpc: "2.0", id: 1, method: "ping" }]);
      if (rec(rec(r.json).error).code !== -32600) throw new Error(JSON.stringify(r.json));
      return "-32600";
    });
    await check("protocol: DELETE /api/mcp -> 405 + Allow", async () => {
      const r = await fetch(mcpUrl, { method: "DELETE" });
      if (r.status !== 405 || !r.headers.get("allow")) throw new Error(`status=${r.status} allow=${String(r.headers.get("allow"))}`);
      return `405 Allow=${r.headers.get("allow")}`;
    });
    await check("protocol: POST Accept:text/plain -> 406", async () => {
      const r = await rawPost(mcpUrl, { jsonrpc: "2.0", id: 3, method: "ping" }, { accept: "text/plain" });
      if (r.status !== 406) throw new Error(`HTTP ${r.status}`);
      return "406";
    });
  } finally {
    await client.close().catch(() => undefined);
  }

  console.log(`\nAudit summary: ${passed} ok, ${failed} FAIL`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
