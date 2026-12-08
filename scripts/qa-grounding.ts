#!/usr/bin/env bun
/**
 * Grounding audit (`bun run qa:grounding`): does every figure an answer shows come from the data
 * the answer was built on?
 *
 * It sends a fixed list of chat prompts, MCP tool calls and one scout CLI cycle (scripts/grounding/
 * cases.ts) to a running AnOnL.fun build, renders each card the way the chat does, and classifies
 * every figure a reader sees as traced, app-computed, saved sample or untraced (scripts/grounding/
 * trace.ts). Upstream data is recorded by a loopback proxy the app's CoinGecko and Jupiter calls go
 * through (COINGECKO_PRO_BASE_URL / JUPITER_* accept loopback URLs only).
 *
 *   bun run qa:grounding                       # boots a keyless `next start` (needs `bun run build`)
 *   bun run qa:grounding -- --base http://127.0.0.1:3651 --record-port 3652
 *       # a server you started with the env the audit prints for --record-port
 *   options: --json <file>  write the full report; --md <file>  write the summary table;
 *            --dump-upstream <file>  write the recorded upstream bodies (never headers or keys)
 *
 * Exit code 1 on any untraced figure, a computed or saved figure without its label, a live claim
 * over saved data, a trend/reason/advice word, a figure on an answer that should have none, or a
 * request that failed. The model path (AI Gateway) is never used: no gateway credential is passed.
 */
import { writeFileSync } from "node:fs";
import { startRecorder, type Recorder } from "./grounding/recorder";
import { allocateLoopbackPort, keylessEnv, ensureKeylessBuild, waitForServer, stopServer, KEYLESS_HOST } from "./keyless-server";
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { AUDIT_CASES, type AuditCase, type Dynamic } from "./grounding/cases";
import { auditAnswer, countClasses, countWeak, CLASS_ORDER, type Answer, type AnswerReport } from "./grounding/audit";
import { collectLeaves, type Leaf } from "./grounding/trace";
import type { JupiterFault } from "./grounding/recorder";
import { chartIdentityFindings, COMPUTED_COUNTS, COMPUTED_PATHS, RULE_CONSTANTS, sampleEstimateLeaves, sampleLeaves } from "./grounding/sources";
import { isRenderableCard, renderCardText } from "./grounding/render";
import { createScoutState, formatCycle, runScoutCycle, type ScoutContext } from "@/lib/agents/scout-agent";

interface Options {
  base: string | null;
  recordPort: number | null;
  json: string | null;
  md: string | null;
  /** Write every recorded upstream body (no headers) to this file, for review or a saved-sample capture. */
  dumpUpstream: string | null;
  /** Fault drill: Jupiter refuses connections or answers 502/429 (keyless self-started server only). */
  jupiterFault: JupiterFault | null;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { base: null, recordPort: null, json: null, md: null, dumpUpstream: null, jupiterFault: null };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split("=", 2);
    const value = () => inline ?? argv[++i];
    if (flag === "--base") opts.base = value().replace(/\/+$/, "");
    else if (flag === "--record-port") opts.recordPort = Number(value());
    else if (flag === "--json") opts.json = value();
    else if (flag === "--md") opts.md = value();
    else if (flag === "--dump-upstream") opts.dumpUpstream = value();
    else if (flag === "--jupiter-fault") {
      const fault = value();
      if (fault !== "refused" && fault !== "502" && fault !== "429") throw new Error("--jupiter-fault must be refused, 502 or 429");
      opts.jupiterFault = fault;
    }
    else if (flag === "--") continue;
    else throw new Error(`unknown option ${argv[i]}`);
  }
  if (opts.base) {
    const host = new URL(opts.base).hostname;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) throw new Error("--base must be a loopback URL; the audit never targets a deployment");
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Chat: parse the UI message stream into prose, data parts and the json-render spec.
// ---------------------------------------------------------------------------

interface SpecShape {
  root?: string;
  elements: Record<string, { type: string; props: unknown }>;
}

function applyPatch(spec: SpecShape, patch: { op: string; path: string; value?: unknown }) {
  const parts = patch.path.split("/").slice(1).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (parts.length === 0) return;
  let target: Record<string, unknown> = spec as unknown as Record<string, unknown>;
  for (const key of parts.slice(0, -1)) {
    if (typeof target[key] !== "object" || target[key] === null) target[key] = {};
    target = target[key] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  if (patch.op === "remove") delete target[last];
  else if (Array.isArray(target) && last === "-") (target as unknown[]).push(patch.value);
  else target[last] = patch.value;
}

async function chatAnswer(base: string, c: Extract<AuditCase, { kind: "chat" }>, dyn: Dynamic): Promise<Answer> {
  const prompt = typeof c.prompt === "function" ? c.prompt(dyn) : c.prompt;
  const answer: Answer = { caseId: c.id, note: c.note, request: `chat ${c.room ? `#${c.room} ` : ""}"${prompt}"`, requestText: prompt, surfaces: [], payloads: [], expectNoFigures: c.expectNoFigures };
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: prompt }] }], room: c.room ?? "solana-trenches" }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    answer.error = `HTTP ${res.status}`;
    return answer;
  }
  const raw = await res.text();
  let text = "";
  const spec: SpecShape = { elements: {} };
  let source = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    let chunk: { type: string; delta?: string; data?: unknown };
    try {
      chunk = JSON.parse(line.slice(6));
    } catch {
      continue;
    }
    if (chunk.type === "text-delta") text += chunk.delta ?? "";
    else if (chunk.type === "data-spec") {
      const d = chunk.data as { type?: string; patch?: { op: string; path: string; value?: unknown } };
      if (d?.patch) applyPatch(spec, d.patch);
    } else if (chunk.type === "data-chat-source") source = String(chunk.data);
    else if (chunk.type.startsWith("data-") && chunk.data && typeof chunk.data === "object") {
      answer.payloads.push({ ref: chunk.type, doc: chunk.data });
    }
  }
  if (source !== "deterministic") answer.error = `expected the deterministic reply, got chat-source "${source}" (an AI Gateway credential is set?)`;
  answer.surfaces.push({ id: "text", text });
  for (const [key, element] of Object.entries(spec.elements)) {
    if (!isRenderableCard(element.type)) continue;
    answer.payloads.push({ ref: `spec ${key} ${element.type}`, doc: element.props });
    answer.surfaces.push({ id: `card:${element.type}`, text: renderCardText(element.type, element.props) });
  }
  // A dossier-unavailable stub (CardStack with a title and subtitle only) is visible too.
  for (const element of Object.values(spec.elements)) {
    if (element.type === "CardStack") {
      const props = element.props as { title?: string; subtitle?: string };
      const stub = [props.title, props.subtitle].filter(Boolean).join(" · ");
      if (stub && Object.values(spec.elements).length === 1) answer.surfaces.push({ id: "card:CardStack", text: stub });
    }
  }
  return answer;
}

// ---------------------------------------------------------------------------
// MCP and scout
// ---------------------------------------------------------------------------

async function mcpAnswer(base: string, c: Extract<AuditCase, { kind: "mcp" }>, dyn: Dynamic): Promise<Answer> {
  const args = typeof c.args === "function" ? c.args(dyn) : c.args;
  const answer: Answer = { caseId: c.id, note: c.note, request: `mcp ${c.tool} ${JSON.stringify(args)}`, requestText: Object.values(args).map(String).join(" "), surfaces: [], payloads: [], expectNoFigures: c.expectNoFigures };
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: c.tool, arguments: args } }),
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => null)) as { result?: { structuredContent?: unknown; content?: Array<{ text?: string }> }; error?: unknown } | null;
  const structured = body?.result?.structuredContent;
  if (!res.ok || structured === undefined) {
    answer.error = `HTTP ${res.status} ${body?.error ? JSON.stringify(body.error) : "no structuredContent"}`;
    return answer;
  }
  answer.payloads.push({ ref: `mcp ${c.tool}`, doc: structured });
  answer.surfaces.push({ id: "mcp", text: body?.result?.content?.map((p) => p.text ?? "").join("\n") ?? "", json: structured });
  return answer;
}

async function scoutAnswer(base: string, c: Extract<AuditCase, { kind: "scout" }>): Promise<Answer> {
  const answer: Answer = { caseId: c.id, note: c.note, request: `agent:scout --once --mode ${c.mode} --no-state (dry-run, in process)`, surfaces: [], payloads: [] };
  const lines: string[] = [];
  const ctx: ScoutContext = {
    base,
    mode: c.mode,
    post: false,
    // Record what the scout read (its data) alongside what it printed.
    fetch: async (input, init) => {
      const res = await fetch(input, init);
      const copy = res.clone();
      const json = await copy.json().catch(() => null);
      const structured = (json as { result?: { structuredContent?: unknown } } | null)?.result?.structuredContent;
      const doc = structured !== undefined ? structured : json;
      if (doc !== null && doc !== undefined) answer.payloads.push({ ref: `scout fetch ${String(input).replace(base, "")}`, doc });
      return res;
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => lines.push(line),
  };
  const result = await runScoutCycle(ctx, createScoutState({}));
  answer.payloads.push({ ref: "scout cycle result", doc: { diff: result.diff ?? null } });
  answer.surfaces.push({ id: "scout", text: [...lines, formatCycle(result, ctx)].join("\n") });
  if (!result.ok) answer.error = `scout cycle failed: ${result.error ?? "unknown"}`;
  return answer;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function summaryTable(reports: AnswerReport[]): string {
  const header = `| Case | Freshness | ${CLASS_ORDER.join(" | ")} | traced by value only | Findings |`;
  const sep = `|${" --- |".repeat(CLASS_ORDER.length + 4)}`;
  const rows = reports.map((r) => {
    const counts = countClasses([r]);
    return `| ${r.caseId} | ${r.freshness.join(", ") || "—"} | ${CLASS_ORDER.map((c) => counts[c]).join(" | ")} | ${countWeak([r])} | ${r.findings.length} |`;
  });
  const total = countClasses(reports);
  rows.push(`| **total** | | ${CLASS_ORDER.map((c) => `**${total[c]}**`).join(" | ")} | **${countWeak(reports)}** | **${reports.reduce((n, r) => n + r.findings.length, 0)}** |`);
  return [header, sep, ...rows].join("\n");
}

function findingsList(reports: AnswerReport[]): string {
  const lines: string[] = [];
  for (const r of reports) for (const f of r.findings) lines.push(`- \`${r.caseId}\` ${f.kind} [${f.surface}] ${f.detail}`);
  return lines.length ? lines.join("\n") : "- none";
}

async function startServer(recorder: Recorder): Promise<{ base: string; child: ChildProcess }> {
  const port = await allocateLoopbackPort();
  const env = { ...keylessEnv(port), ...recorder.appEnv };
  await ensureKeylessBuild(env);
  const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const log: string[] = [];
  const child = spawn(process.execPath, ["--no-env-file", nextBin, "start", "-H", KEYLESS_HOST, "-p", String(port)], {
    env,
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (c: Buffer) => log.push(c.toString("utf8")));
  child.stderr?.on("data", (c: Buffer) => log.push(c.toString("utf8")));
  const base = `http://${KEYLESS_HOST}:${port}`;
  await waitForServer(base, child, log);
  return { base, child };
}

const opts = parseArgs(process.argv.slice(2));
let recorder: Recorder | null = null;
let child: ChildProcess | undefined;
try {
  if (opts.base) {
    if (opts.jupiterFault) throw new Error("--jupiter-fault needs the audit's own server (no --base)");
    if (opts.recordPort) recorder = await startRecorder(opts.recordPort);
  } else {
    recorder = await startRecorder(0, { jupiterFault: opts.jupiterFault ?? undefined });
    const started = await startServer(recorder);
    child = started.child;
    opts.base = started.base;
  }
  const base = opts.base as string;
  if (recorder) console.log(`recording upstream calls on ${recorder.origin} (server env: ${Object.entries(recorder.appEnv).map(([k, v]) => `${k}=${v}`).join(" ")})`);
  else console.log("no --record-port: upstream payloads are not recorded, so live figures cannot be traced");
  console.log(`AnOnL.fun grounding audit — ${base}`);

  const samples = sampleLeaves();
  const upstream: Leaf[] = [];
  let recorded = 0;
  const syncUpstream = () => {
    if (!recorder) return;
    for (; recorded < recorder.records.length; recorded++) {
      const r = recorder.records[recorded];
      if (r.status >= 200 && r.status < 300) upstream.push(...collectLeaves(r.body, "upstream", `${r.upstream} ${r.path.split("?")[0]}`, { lengths: true }));
    }
  };

  const dyn: Dynamic = { scanMint: null };
  const reports: AnswerReport[] = [];
  for (const c of AUDIT_CASES) {
    let answer: Answer;
    try {
      answer = c.kind === "chat" ? await chatAnswer(base, c, dyn) : c.kind === "mcp" ? await mcpAnswer(base, c, dyn) : await scoutAnswer(base, c);
    } catch (error) {
      answer = { caseId: c.id, note: c.note, request: c.id, surfaces: [], payloads: [], error: error instanceof Error ? error.message : String(error) };
    }
    if (c.id === "chat-scan-new") {
      const scan = answer.payloads.find((p) => p.ref === "data-pool-scan")?.doc as { rows?: Array<{ tokenMint: string | null }> } | undefined;
      dyn.scanMint = scan?.rows?.find((row) => row.tokenMint)?.tokenMint ?? null;
    }
    syncUpstream();
    const report = auditAnswer(answer, {
      upstream,
      sample: samples,
      constants: RULE_CONSTANTS,
      computedPaths: COMPUTED_PATHS,
      computedCounts: COMPUTED_COUNTS,
      nowMs: Date.now(),
    }, sampleEstimateLeaves);
    for (const p of answer.payloads) {
      for (const detail of chartIdentityFindings(p.doc, p.ref)) report.findings.push({ kind: "identity_mismatch", surface: p.ref, detail });
    }
    reports.push(report);
    const counts = countClasses([report]);
    console.log(`${report.findings.length ? "FAIL" : "ok  "} ${c.id.padEnd(28)} ${report.freshness.join(",").padEnd(22)} ${CLASS_ORDER.map((k) => `${k}=${counts[k]}`).join(" ")} value_only=${countWeak([report])}`);
  }

  const upstreamCalls = recorder?.records.length ?? 0;
  const table = summaryTable(reports);
  const findings = findingsList(reports);
  console.log(`\n${table}\n\nFindings:\n${findings}\n\nupstream calls recorded: ${upstreamCalls}`);
  const failed = reports.some((r) => r.findings.length > 0);
  if (opts.json) {
    writeFileSync(opts.json, `${JSON.stringify({ base, at: new Date().toISOString(), upstreamCalls, upstreamPaths: recorder?.records.map((r) => `${r.status} ${r.upstream} ${r.path}`) ?? [], reports }, null, 2)}\n`);
  }
  if (opts.md) writeFileSync(opts.md, `${table}\n\nFindings:\n\n${findings}\n`);
  if (opts.dumpUpstream && recorder) writeFileSync(opts.dumpUpstream, `${JSON.stringify(recorder.records)}\n`);
  if (failed) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "grounding audit failed");
  process.exitCode = 1;
} finally {
  await stopServer(child);
  await recorder?.close();
}
