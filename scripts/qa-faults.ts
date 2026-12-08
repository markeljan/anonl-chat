#!/usr/bin/env bun
/**
 * Production fault drill: `next start` against scripts/qa/fault-upstream.mjs.
 * Dummy CoinGecko key only. Never loads `.env*`. Never prints secrets. Never targets anonl.fun.
 *
 * Exit 1 when a judge-facing surface hangs past budget, returns 500, shows unlabelled live
 * figures, drops CoinGecko attribution, or retry-storms the stand-in.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  allocateLoopbackPort,
  ensureKeylessBuild,
  KEYLESS_HOST,
  keylessEnv,
  stopServer,
  waitForServer,
} from "./keyless-server";
import { createFaultUpstream, FAULT_MODES } from "./qa/fault-upstream.mjs";

const DUMMY_CG_KEY = "dummy-coingecko-key-not-real";
const DUMMY_CRON = "dummy-cron-secret-16";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const ATTRIBUTION_NEEDLE = "CoinGecko";
const DISCLAIMER_NEEDLE = "App-computed — not a CoinGecko field";
const SAMPLE_NEEDLES = ["saved_sample", "Saved sample", "saved sample", "not live"];
const HANG_BUDGET_MS = 18_000;
const TICK_BUDGET_MS = 17_000;
const STORM_PATH_HITS = 8;
const BROWSER_FAULTS = new Set(["ok", "429", "hang", "empty"]);

interface Cell {
  surface: string;
  channel: "http" | "mcp" | "chat" | "browser";
  fault: string;
  status: number;
  ms: number;
  freshness: string;
  liveFigures: boolean;
  attribution: boolean;
  disclaimer: boolean;
  violations: string[];
  notes: string;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function freshnessFromUnknown(value: unknown, depth = 0): string {
  if (depth > 6 || !record(value)) return "";
  if (typeof value.dataFreshness === "string") return value.dataFreshness;
  if (typeof value.freshness === "string") return value.freshness;
  if (typeof value.live === "boolean") return value.live ? "live" : "not_live";
  if (typeof value.attribution === "string" && value.attribution.toLowerCase().startsWith("saved sample")) {
    return "saved_sample";
  }
  for (const nested of [value.props, value.spec, value.data, record(value.patch) ? value.patch.value : null]) {
    const found = freshnessFromUnknown(nested, depth + 1);
    if (found) return found;
  }
  if (record(value.elements)) {
    for (const el of Object.values(value.elements)) {
      const found = freshnessFromUnknown(el, depth + 1);
      if (found) return found;
    }
  }
  if (Array.isArray(value.modes)) {
    for (const mode of value.modes) {
      const found = freshnessFromUnknown(mode, depth + 1);
      if (found) return found;
    }
  }
  return "";
}

function freshnessOf(value: unknown): string {
  return freshnessFromUnknown(value);
}

function hasAttribution(text: string): boolean {
  return text.includes(ATTRIBUTION_NEEDLE) || text.includes("Data by CoinGecko") || text.includes("Powered by CoinGecko");
}

function hasDisclaimer(text: string): boolean {
  return text.includes(DISCLAIMER_NEEDLE) || text.includes("App-computed");
}

function looksSample(text: string, freshness: string): boolean {
  if (freshness === "saved_sample" || freshness === "partly_saved") return true;
  return SAMPLE_NEEDLES.some((needle) => text.includes(needle));
}

export function liveFiguresIn(payload: unknown, text: string, freshness: string, fault: string, surface: string): boolean {
  if (fault === "ok") return false;
  if (freshness === "saved_sample" || freshness === "partly_saved" || freshness === "not_live") return false;
  if (looksSample(text, freshness)) return false;
  if (record(payload) && payload.live === false) return false;
  if (record(payload) && payload.live === true && surface.includes("quote")) return true;
  if (record(payload) && payload.found === false) return false;
  if (freshness === "live") {
    // Honest empty live (0 rows, no dollar figures outside static rule copy) is allowed; invented live numbers are not.
    if (fault === "empty") {
      if (record(payload) && Array.isArray(payload.rows) && payload.rows.length > 0) return true;
      const checked = record(payload) && typeof payload.flagRules === "string"
        ? asText({ ...payload, flagRules: undefined })
        : text;
      if (!/\$\d/.test(checked)) return false;
    }
    return true;
  }
  if (/\bLive\b/.test(text) && /\$\d/.test(text)) return true;
  return false;
}

async function timedFetch(url: string, init: RequestInit, budgetMs: number): Promise<{ status: number; ms: number; text: string; json: unknown }> {
  const started = Date.now();
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(budgetMs) });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: response.status, ms: Date.now() - started, text, json: parsed };
  } catch (error) {
    const ms = Date.now() - started;
    const name = error instanceof Error ? error.name : "error";
    const message = error instanceof Error ? error.message : String(error);
    return { status: 0, ms, text: `${name}: ${message}`, json: null };
  }
}

function parseChat(body: string): { freshness: string; text: string; json: unknown } {
  const chunks: unknown[] = [];
  let text = "";
  for (const block of body.replace(/\r\n?/g, "\n").split("\n\n")) {
    const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
    if (!data || data === "[DONE]") continue;
    try {
      chunks.push(JSON.parse(data));
    } catch {
      /* ignore a truncated last event */
    }
  }
  const interesting: unknown[] = [];
  for (const event of chunks) {
    if (!record(event)) continue;
    if (event.type === "text-delta" && typeof event.delta === "string") text += event.delta;
    if (typeof event.type === "string" && event.type.startsWith("data-") && event.data !== undefined) {
      interesting.push(event.data);
      text += ` ${asText(event.data)}`;
    }
  }
  const first = interesting.find((item) => freshnessOf(item));
  return { freshness: freshnessOf(first) || freshnessOf(interesting[0]), text, json: first ?? interesting[0] ?? null };
}

function mcpPayload(json: unknown): Record<string, unknown> | null {
  if (!record(json) || !record(json.result)) return record(json) ? json : null;
  const result = json.result;
  if (record(result.structuredContent)) return result.structuredContent;
  const content = result.content;
  if (Array.isArray(content) && record(content[0]) && typeof content[0].text === "string") {
    try {
      const parsed: unknown = JSON.parse(content[0].text);
      return record(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return result;
}

function judge(cell: Omit<Cell, "violations">, fault: string): Cell {
  const violations: string[] = [];
  if (cell.status === 500) violations.push("HTTP 500");
  if (cell.status === 0) violations.push("no response");
  const budget = cell.surface.includes("scout/tick") ? TICK_BUDGET_MS : HANG_BUDGET_MS;
  if (cell.ms > budget) violations.push(`hung ${cell.ms}ms > ${budget}ms`);
  if (cell.liveFigures) violations.push("figures shown as live");
  const skipAttribution =
    cell.surface.includes("quote") ||
    cell.surface.includes("tick") ||
    cell.surface.includes("help") ||
    cell.surface.includes("first-screen");
  if (!skipAttribution && cell.status > 0 && cell.status < 500 && !cell.attribution && fault !== "ok") {
    violations.push("missing CoinGecko attribution");
  }
  return { ...cell, violations };
}

async function setMode(origin: string, mode: string): Promise<void> {
  const response = await fetch(`${origin}/_control`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  if (!response.ok) throw new Error(`fault control ${response.status}`);
}

async function resetStats(origin: string): Promise<void> {
  await fetch(`${origin}/_stats`, { method: "DELETE" });
}

async function readStats(origin: string): Promise<{ total: number; byPath: Record<string, number>; byMode: Record<string, number> }> {
  const response = await fetch(`${origin}/_stats`);
  return (await response.json()) as { total: number; byPath: Record<string, number>; byMode: Record<string, number> };
}

function overlayEnv(port: number, faultOrigin: string): NodeJS.ProcessEnv {
  const env = keylessEnv(port);
  env.COINGECKO_API_KEY = DUMMY_CG_KEY;
  env.COINGECKO_PRO_API_KEY = DUMMY_CG_KEY;
  env.COINGECKO_PRO_BASE_URL = `${faultOrigin}/api/v3`;
  env.JUPITER_V1_URL = `${faultOrigin}/swap/v1`;
  env.JUPITER_V1_ONLY = "1";
  env.JUPITER_V2_URL = `${faultOrigin}/swap/v2`;
  env.SOLANA_RPC_URL = faultOrigin;
  env.SOLANA_RPC_FALLBACK_URL = "";
  env.NEXT_PUBLIC_SOLANA_RPC_URL = "";
  env.SOLANA_RPC_ONLY = "1";
  env.CRON_SECRET = DUMMY_CRON;
  env.AI_GATEWAY_API_KEY = "";
  env.VERCEL_OIDC_TOKEN = "";
  return env;
}

async function startApp(port: number, env: NodeJS.ProcessEnv): Promise<{ base: string; child: ChildProcess; stop: () => Promise<void> }> {
  await ensureKeylessBuild(env);
  const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const log: string[] = [];
  const child = spawn(process.execPath, ["--no-env-file", nextBin, "start", "-H", KEYLESS_HOST, "-p", String(port)], {
    env,
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk: Buffer) => log.push(chunk.toString("utf8"));
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  const base = `http://${KEYLESS_HOST}:${port}`;
  await waitForServer(base, child, log);
  return { base, child, stop: () => stopServer(child) };
}

function chatBody(text: string) {
  return JSON.stringify({
    messages: [{ role: "user", parts: [{ type: "text", text }] }],
    room: "solana-trenches",
  });
}

function mcpBody(name: string, args: Record<string, unknown>) {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
}

function cellFreshness(json: unknown, text: string, status: number): string {
  const direct = freshnessOf(json);
  if (direct) return direct;
  if (looksSample(text, "")) return "saved_sample";
  if (hasAttribution(text)) return "labelled";
  return status ? String(status) : "none";
}

async function attachStorm(cell: Cell, faultOrigin: string): Promise<Cell> {
  const stats = await readStats(faultOrigin);
  const storms = stormViolations(stats);
  if (storms.length) cell.violations.push(...storms);
  return cell;
}

async function probeHttp(
  base: string,
  faultOrigin: string,
  fault: string,
  surface: string,
  path: string,
  init: RequestInit,
  budgetMs = HANG_BUDGET_MS,
): Promise<Cell> {
  await resetStats(faultOrigin);
  const result = await timedFetch(`${base}${path}`, init, budgetMs);
  const text = result.text;
  const json = result.json;
  const freshness = cellFreshness(json, text, result.status);
  const attribution = hasAttribution(text);
  const disclaimer = hasDisclaimer(text);
  const liveFigures = liveFiguresIn(json, text, freshness, fault, surface);
  const notes = json && record(json) && typeof json.error === "string" ? json.error.slice(0, 80) : "";
  return attachStorm(judge({
    surface,
    channel: surface.startsWith("mcp:") ? "mcp" : surface.startsWith("chat:") ? "chat" : "http",
    fault,
    status: result.status,
    ms: result.ms,
    freshness,
    liveFigures,
    attribution,
    disclaimer,
    notes,
  }, fault), faultOrigin);
}

async function probeChat(base: string, faultOrigin: string, fault: string, surface: string, prompt: string): Promise<Cell> {
  await resetStats(faultOrigin);
  const result = await timedFetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: chatBody(prompt),
  }, HANG_BUDGET_MS);
  const parsed = parseChat(result.text);
  const freshness = parsed.freshness || cellFreshness(parsed.json, parsed.text + result.text, result.status);
  const liveFigures = liveFiguresIn(parsed.json, parsed.text, freshness, fault, surface);
  return attachStorm(judge({
    surface,
    channel: "chat",
    fault,
    status: result.status,
    ms: result.ms,
    freshness,
    liveFigures,
    attribution: hasAttribution(parsed.text) || hasAttribution(result.text),
    disclaimer: hasDisclaimer(parsed.text) || hasDisclaimer(result.text),
    notes: parsed.freshness,
  }, fault), faultOrigin);
}

async function probeMcp(base: string, faultOrigin: string, fault: string, surface: string, name: string, args: Record<string, unknown>): Promise<Cell> {
  await resetStats(faultOrigin);
  const result = await timedFetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: mcpBody(name, args),
  }, HANG_BUDGET_MS);
  const payload = mcpPayload(result.json);
  const text = asText(payload ?? result.text);
  const freshness = cellFreshness(payload, text, result.status);
  return attachStorm(judge({
    surface,
    channel: "mcp",
    fault,
    status: result.status,
    ms: result.ms,
    freshness,
    liveFigures: liveFiguresIn(payload, text, freshness, fault, surface),
    attribution: hasAttribution(text),
    disclaimer: hasDisclaimer(text),
    notes: payload && typeof payload.status === "string" ? payload.status : "",
  }, fault), faultOrigin);
}

async function driveHttp(base: string, faultOrigin: string, fault: string): Promise<Cell[]> {
  const get = (surface: string, path: string, budget = HANG_BUDGET_MS) =>
    probeHttp(base, faultOrigin, fault, surface, path, { method: "GET" }, budget);
  const cells: Cell[] = [];
  cells.push(await get("quote/seed", "/api/quote/seed?feeBps=200"));
  cells.push(await probeHttp(base, faultOrigin, fault, "scout/tick", "/api/scout/tick", {
    method: "GET",
    headers: { authorization: `Bearer ${DUMMY_CRON}` },
  }, TICK_BUDGET_MS));
  cells.push(await get("chart", "/api/chart?coinId=solana"));
  cells.push(await get("rwa", "/api/rwa/circle-internet-group"));
  cells.push(await get("rwa-overview", "/api/rwa/overview"));
  cells.push(await get("feeds/unified", "/api/feeds/unified"));
  cells.push(await get("alpha/feed", "/api/alpha/feed"));
  cells.push(await get("cg-live/rwa-trades", "/api/cg-live/rwa/circle-internet-group/trades"));
  cells.push(await probeMcp(base, faultOrigin, fault, "mcp:anonl_scan_pools:new", "anonl_scan_pools", { mode: "new" }));
  cells.push(await probeMcp(base, faultOrigin, fault, "mcp:anonl_scan_pools:trending", "anonl_scan_pools", { mode: "trending" }));
  cells.push(await probeMcp(base, faultOrigin, fault, "mcp:anonl_token_dossier", "anonl_token_dossier", { mint: WIF }));
  cells.push(await probeMcp(base, faultOrigin, fault, "mcp:anonl_scout_log", "anonl_scout_log", { mode: "new" }));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/scan", "/scan new solana pools"));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/scan trending", "/scan trending"));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/token", `/token ${WIF}`));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/scout", "/scout"));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/rwa", "/rwa CRCL"));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:/chart", "/chart SOL 7d"));
  cells.push(await probeChat(base, faultOrigin, fault, "chat:help", "/help"));
  return cells;
}

async function driveBrowser(base: string, fault: string, shotDir: string | undefined): Promise<Cell[]> {
  if (process.env.FAULT_SKIP_BROWSER === "1" || !BROWSER_FAULTS.has(fault)) return [];
  const cells: Cell[] = [];
  try {
    const { launch } = await import("./qa/browser.mjs");
    const browser = await launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      page.setDefaultTimeout(fault === "hang" ? 20_000 : 15_000);
      const errors: string[] = [];
      page.on("pageerror", (error: Error) => errors.push(error.message));
      const started = Date.now();
      await page.goto(base, { waitUntil: "domcontentloaded" });
      const composer = page.getByRole("textbox", { name: /slash command/ });
      await composer.waitFor();
      await page.getByRole("region", { name: "Latest from the scout" }).waitFor();
      const body = await page.locator("body").innerText();
      const stripSample = body.includes("Saved sample");
      const liveQuote = body.includes("Live Jupiter quote") || body.includes("Live quote from Jupiter");
      cells.push(judge({
        surface: "browser:first-screen",
        channel: "browser",
        fault,
        status: 200,
        ms: Date.now() - started,
        freshness: stripSample ? "saved_sample" : "unknown",
        liveFigures: fault !== "ok" && liveQuote,
        attribution: hasAttribution(body),
        disclaimer: hasDisclaimer(body) || body.includes("App-computed"),
        notes: `console=${errors.length}; stripSample=${stripSample}; liveQuote=${liveQuote}`,
      }, fault));

      async function command(label: string, text: string, expectSample: boolean) {
        const feed = page.getByRole("region", { name: "Chat messages" });
        const n = await feed.locator("article").count();
        await composer.fill(text);
        await page.getByRole("button", { name: "Send", exact: true }).click();
        const assistant = feed.locator("article").nth(n + 1);
        try {
          await assistant.waitFor();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          cells.push(judge({
            surface: `browser:${label}`,
            channel: "browser",
            fault,
            status: 0,
            ms: 0,
            freshness: "",
            liveFigures: false,
            attribution: true,
            disclaimer: true,
            notes: `assistant missing: ${message.slice(0, 120)}`,
          }, fault));
          return;
        }
        const card = assistant.locator("section").first();
        const hasCard = await card.waitFor({ timeout: 8_000 }).then(() => true).catch(() => false);
        const html = hasCard ? await card.innerText() : await assistant.innerText();
        const sample = /saved sample|not live|partly saved|partly live/i.test(html);
        const unavailable = /no token data|not found|unavailable|no pool/i.test(html);
        if (shotDir && expectSample && sample && (fault === "429" || fault === "hang")) {
          await mkdir(shotDir, { recursive: true });
          await page.screenshot({
            path: join(shotDir, `fault-${fault}-${label}.png`),
            fullPage: true,
          });
        }
        const cgLink = hasCard ? await card.getByRole("link", { name: /CoinGecko/ }).count().catch(() => 0) : 0;
        cells.push(judge({
          surface: `browser:${label}`,
          channel: "browser",
          fault,
          status: 200,
          ms: 0,
          freshness: sample ? "saved_sample" : unavailable ? "unavailable" : /Live/.test(html) ? "live" : "",
          liveFigures: fault !== "ok" && /Live/.test(html) && !sample && !unavailable && /\$\d/.test(html),
          attribution: hasAttribution(html) || cgLink > 0 || unavailable,
          disclaimer: hasDisclaimer(html),
          notes: hasCard ? errors.slice(-2).join("; ") : "text-only assistant (no card section)",
        }, fault));
      }

      await command("scan", "/scan new solana pools", true);
      await command("token", `/token ${WIF}`, true);
      await command("scout", "/scout", true);
      await command("rwa", "/rwa CRCL", true);
      await command("chart", "/chart SOL 7d", true);
    } finally {
      await browser.close();
    }
    return cells;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (cells.length > 0) {
      cells.push(judge({
        surface: "browser:error",
        channel: "browser",
        fault,
        status: 0,
        ms: 0,
        freshness: "",
        liveFigures: false,
        attribution: true,
        disclaimer: true,
        notes: message.slice(0, 160),
      }, fault));
      return cells;
    }
    return [judge({
      surface: "browser:launch",
      channel: "browser",
      fault,
      status: 0,
      ms: 0,
      freshness: "",
      liveFigures: false,
      attribution: true,
      disclaimer: true,
      notes: message.slice(0, 160),
    }, fault)];
  }
}

function stormViolations(stats: { byPath: Record<string, number> }): string[] {
  const hits = Object.entries(stats.byPath).filter(([, n]) => n >= STORM_PATH_HITS);
  return hits.map(([path, n]) => `retry-storm ${path} x${n}`);
}

function markdown(cells: Cell[], notes: string[]): string {
  const faults = [...new Set(cells.map((c) => c.fault))];
  const surfaces = [...new Set(cells.map((c) => c.surface))];
  const header = `| surface | ${faults.join(" | ")} |`;
  const sep = `| --- | ${faults.map(() => "---").join(" | ")} |`;
  const rows = surfaces.map((surface) => {
    const cols = faults.map((fault) => {
      const cell = cells.find((c) => c.surface === surface && c.fault === fault);
      if (!cell) return "—";
      const mark = cell.violations.length ? "FAIL" : "ok";
      const fresh = cell.freshness || "n/a";
      return `${mark} ${cell.status}/${cell.ms}ms ${fresh}`;
    });
    return `| ${surface} | ${cols.join(" | ")} |`;
  });
  const failed = cells.filter((c) => c.violations.length);
  return `# Fault drill

Production \`next start\` against \`scripts/qa/fault-upstream.mjs\` (dummy CoinGecko key, \`bun --no-env-file\`).
Product name: **AnOnL.fun**. Figures from the stand-in are **fault-injected**, not live market data.

## Existing coverage (unit tests, before this drill)

| Surface | Already tested |
| --- | --- |
| \`/scan\` both modes + \`anonl_scan_pools\` | 429, 5xx, missing key → \`saved_sample\`; failure cache; GT score; empty-ish mocks |
| Token dossier \`/token\` + \`anonl_token_dossier\` | 429 global breaker, optional 5xx as missing, \`saved_sample\` WIF capture, malformed pools |
| \`/scout\` + \`anonl_scout_log\` | \`not_live\` when the scan is a sample; 60s shared cache |
| Scout tick \`/api/scout/tick\` | keyless \`saved_sample\`; cron auth. **Hang budget added in this PR.** |
| \`/rwa\` + \`/api/cg-live/...\` | \`runWithFallback\` 429/5xx; cg-live 503/429 budget; tape keyless note |
| \`/chart\` | empty/failed live series → labelled sample; 503 on throw |
| Swap card / Jupiter quote | \`live: false\` when hosts fail; 2.5s seed budget |
| \`/api/feeds/unified\` | fallback + attribution; catch-all was 500 on unexpected throw |
| \`/api/alpha/feed\` | 2.5s \`getJson\` timeout; catch → saved items |
| First-screen scout strip | no CoinGecko call (stored log or labelled sample) |
| MCP \`tools/call\` | error-echo, rate limit, sample freshness on keyless |
| Deterministic chat | no gateway → sample cards with labels |

## Matrix (surface × fault)

HTTP status / milliseconds / freshness. \`ok\` = no rule broken. Stand-in modes: 429+Retry-After, 500, 20s hang, connection reset, truncated JSON, 200 empty \`data\`, 401/403 not on plan.

${header}
${sep}
${rows.join("\n")}

## Rule violations

${failed.length === 0 ? "None." : failed.map((c) => `- **${c.fault} / ${c.surface}**: ${c.violations.join("; ")} (${c.notes})`).join("\n")}

## Fixes in this PR (before → after)

- CoinGecko Pro host was hard-coded; \`COINGECKO_PRO_BASE_URL\` overrides it only for a loopback HTTP URL parsed with \`new URL\` (\`http://127.0.0.1[:port]\`, \`http://localhost[:port]\`, \`http://[::1][:port]\`). Any other host, including \`http://127.0.0.1.evil.com\` and \`http://localhost@evil.com\`, is ignored so the real Pro key is not redirected. These names are not in \`.env.example\`.
- Jupiter hang could fail over to public hosts; \`JUPITER_V1_ONLY=1\` pins the stand-in only when \`JUPITER_V1_URL\` is loopback. \`JUPITER_V2_URL\` replaces the v2 build host only when loopback. \`JUPITER_V1_URL\` without \`_ONLY\` is unchanged.
- \`SOLANA_RPC_ONLY=1\` skips public mainnet RPC only when every configured RPC URL is loopback; otherwise the public mainnet fallback stays.
- \`cgFetchJson\` now remembers 401/403 the same way as 429/5xx (retry-storm).
- Scout tick sequential SDK hangs are capped at 15s and return labelled \`saved_sample\` / \`not_live\` with the real \`coingeckoCalls\` so far, \`budgetExceeded: true\`, and no invented \`storageBackend\`. A healthy keyed tick is ~14 CoinGecko requests in ~0.96 s, so 15 s is far from normal operation.
- Live CoinGecko news/trending payloads that are not lists no longer throw.
- Empty live RWA markets fall back to the labelled sample instead of live zeros.
- CoinGecko SDK \`maxRetries\` is 0 so a 429 Retry-After or hung socket fails once (before: wait Retry-After 12s and retry, doubling hangs past 18s). One immediate retry of our own covers a thrown network error or a 502/503/504 that returned in under 2s; never 429, 401/403, or a timeout.
- Empty RWA \`getID\` (\`{data:[]}\` / missing id+name) throws in the live loader and serves a labelled sample instead of Zod 500.
- When the RWA primary is a saved sample, skip live token-markets, quote logos, and the Solana tape so sample-then-fan-out cannot stack 12s timeouts.

## Not exercised

- Real CoinGecko / Jupiter / public RPC (stand-in only).
- On-chain sends, x402 settlement, Board writes, deploys, social posts.
- x4o2 FOMO/Pump/StonkFun hosts (still public; alpha/unified may be \`partly_saved\` when those answer).
- Browser cells only on ok/429/hang/empty. Chrome skipped when \`FAULT_SKIP_BROWSER=1\`.
- Hang is 20s at the stand-in; the app aborts at 10–12s (CoinGecko) or 2.5s (seed quote).
- Screenshots under \`docs/qa/fault-injected/\` (if \`FAULT_SCREENSHOT_DIR\` is set) are **fault-injected**, not live market data. They only capture 429/hang cards that already show a saved-sample label.
- Empty \`{data:[]}\` megafilter is an honest live 0-row scan (no invented figures). Empty RWA \`getID\` is a labelled sample; charts that also return \`{data:[]}\` make the card \`partly_saved\`.
- Browser cells are not run for 500 / reset / malformed / 401 / 403.

## Fault-injected screenshots

Caption: **fault-injected stand-in, not live CoinGecko/Jupiter data.** Each shot is a 429 or hang card after the saved-sample label is visible.

- \`docs/qa/fault-injected/fault-429-scan.png\` — \`/scan\` under 429
- \`docs/qa/fault-injected/fault-429-token.png\` — \`/token\` under 429
- \`docs/qa/fault-injected/fault-429-scout.png\` — \`/scout\` under 429
- \`docs/qa/fault-injected/fault-429-rwa.png\` — \`/rwa\` under 429
- \`docs/qa/fault-injected/fault-429-chart.png\` — \`/chart\` under 429
- \`docs/qa/fault-injected/fault-hang-scan.png\` — \`/scan\` under a 20s upstream hang
- \`docs/qa/fault-injected/fault-hang-token.png\` — \`/token\` under hang
- \`docs/qa/fault-injected/fault-hang-scout.png\` — \`/scout\` under hang
- \`docs/qa/fault-injected/fault-hang-rwa.png\` — \`/rwa\` under hang
- \`docs/qa/fault-injected/fault-hang-chart.png\` — \`/chart\` under hang

## Run notes

${notes.map((n) => `- ${n}`).join("\n")}
`;
}

async function main(): Promise<void> {
  const cells: Cell[] = [];
  const notes: string[] = [];
  let stopApp: (() => Promise<void>) | undefined;
  let stopFault: (() => Promise<void>) | undefined;

  try {
    const faultPort = await allocateLoopbackPort();
    const upstream = createFaultUpstream();
    const { origin: faultOrigin } = await upstream.listen(faultPort);
    stopFault = () => upstream.close();
    notes.push(`Fault stand-in ${faultOrigin} (dummy key, no .env).`);
    notes.push("COINGECKO_PRO_BASE_URL, JUPITER_V2_URL, JUPITER_V1_ONLY, and SOLANA_RPC_ONLY are honored only for loopback HTTP URLs parsed with new URL (http://127.0.0.1, http://localhost, http://[::1], optional port). Look-alikes such as http://127.0.0.1.evil.com and http://localhost@evil.com are ignored. JUPITER_V1_URL without _ONLY is unchanged. These names are not in .env.example.");
    notes.push("Healthy keyed tick: 14 CoinGecko requests in 0.96 s. The 15 s tick budget is far from normal operation. A budget timeout reports the real coingeckoCalls so far, budgetExceeded: true, and omits storageBackend.");
    console.log(`fault-upstream ${faultOrigin}`);

    const appPort = await allocateLoopbackPort();
    if (appPort === 3000) throw new Error("refusing port 3000");
    const env = overlayEnv(appPort, faultOrigin);
    notes.push(`Production next start 127.0.0.1:${appPort}.`);

    const shotDir = process.env.FAULT_SCREENSHOT_DIR;
    let failed = false;

    const selected = (process.env.FAULT_ONLY ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => FAULT_MODES.includes(item));
    const modes = selected.length > 0 ? selected : FAULT_MODES;
    for (const fault of modes) {
      console.log(`\n== fault ${fault} ==`);
      await setMode(faultOrigin, fault);
      await resetStats(faultOrigin);
      if (stopApp) await stopApp();
      const app = await startApp(appPort, env);
      stopApp = app.stop;
      const batch = await driveHttp(app.base, faultOrigin, fault);
      const browser = await driveBrowser(app.base, fault, shotDir);
      for (const cell of [...batch, ...browser]) {
        cells.push(cell);
        const flag = cell.violations.length ? "FAIL" : "ok";
        console.log(`  ${flag} ${cell.surface} ${cell.status} ${cell.ms}ms ${cell.freshness} ${cell.violations.join(",")}`);
        if (cell.violations.length) failed = true;
      }
      notes.push(`${fault}: cells=${batch.length + browser.length}`);
    }

    const doc = markdown(cells, notes);
    await mkdir("docs/qa", { recursive: true });
    await writeFile("docs/qa/FAULT_DRILL.md", doc);
    await writeFile("docs/qa/fault-drill-last-run.json", JSON.stringify({ cells, notes }, null, 2));
    console.log("\nwrote docs/qa/FAULT_DRILL.md");
    if (failed) {
      console.error("fault drill failed");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "qa:faults failed");
    process.exitCode = 1;
  } finally {
    await stopApp?.();
    await stopFault?.();
  }
}

if (import.meta.main) {
  await main();
}
