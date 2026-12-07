#!/usr/bin/env bun
/**
 * Free-text sweep of AnOnL.fun's deterministic chat router.
 *
 * By default, boots a keyless production server from an existing `next build` via
 * `scripts/keyless-server.ts` (no `.env*` loading, all runtime secrets blanked).
 * Pass `--base http://127.0.0.1:<port>` to run the same suite against an already-running
 * local server (for example, a keyed build with COINGECKO_API_KEY only).
 * Never targets https://anonl.fun.
 *
 * Prints a table of intent, cards, first 200 chars of reply, and PASS/FAIL,
 * and exits non-zero on any mismatch.
 */
import { writeFile } from "node:fs/promises";
import { detectChatIntent } from "../src/lib/ai/intent";
import { allocateLoopbackPort, startKeylessProductionServer } from "./keyless-server";
import {
  evaluateCaseOutcome,
  FREE_TEXT_CASES,
  HELD_OUT_CASES,
  parseChatSseStream,
  type FreeTextCase,
} from "./freetext-cases";

interface SweepRow {
  set: "tuned" | "held-out";
  id: number;
  group: string;
  prompt: string;
  expectedIntent: string;
  expectedCard: string;
  expectedReplyKind: string;
  actualIntent: string;
  actualCards: string[];
  freshness: string;
  replyPreview: string;
  pass: boolean;
  failures: string[];
}

function parseArgs(argv: string[]): { base: string | null; jsonOut: string | null; only: "all" | "tuned" | "held-out" } {
  let base: string | null = null;
  let jsonOut: string | null = null;
  let only: "all" | "tuned" | "held-out" = "all";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base" && argv[i + 1]) {
      base = argv[++i];
    } else if (arg === "--json" && argv[i + 1]) {
      jsonOut = argv[++i];
    } else if (arg === "--only" && (argv[i + 1] === "tuned" || argv[i + 1] === "held-out")) {
      only = argv[++i] as "tuned" | "held-out";
    }
  }
  return { base, jsonOut, only };
}

function assertLoopback(url: string): string {
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
    throw new Error(`Refusing non-loopback target: ${parsed.origin}`);
  }
  return parsed.origin;
}

function cardFreshness(cards: Array<{ type: string; props: Record<string, unknown> }>): string {
  if (cards.length === 0) return "—";
  const props = cards[0].props;
  if (typeof props.dataFreshness === "string") return props.dataFreshness;
  if (typeof props.attribution === "string") {
    const lower = props.attribution.toLowerCase();
    if (lower.includes("saved sample")) return "saved_sample";
    if (lower.includes("partly saved")) return "partly_saved";
    return "live";
  }
  if (typeof props.estimatedOutUi === "string") {
    const lower = props.estimatedOutUi.toLowerCase();
    if (lower.includes("live jupiter")) return "live_jupiter";
    if (lower.includes("saved-sample")) return "saved_sample";
    return "preview";
  }
  return "n/a";
}

function oneLine(text: string, limit = 200): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > limit ? `${compact.slice(0, limit - 1)}…` : compact;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

async function runCase(base: string, set: "tuned" | "held-out", tc: FreeTextCase): Promise<SweepRow> {
  const intent = detectChatIntent(tc.prompt, tc.room);
  const expectedIntent = typeof tc.expectedIntent === "string" ? tc.expectedIntent : tc.expectedIntent.join("|");
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ id: `ft-${tc.id}`, role: "user", parts: [{ type: "text", text: tc.prompt }] }],
      room: tc.room ?? "solana-trenches",
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    return {
      set,
      id: tc.id,
      group: tc.group,
      prompt: tc.prompt,
      expectedIntent,
      expectedCard: tc.expectedCard ?? `text:${tc.expectedReplyKind}`,
      expectedReplyKind: tc.expectedReplyKind,
      actualIntent: intent.kind,
      actualCards: [],
      freshness: "—",
      replyPreview: `HTTP ${res.status}`,
      pass: false,
      failures: [`HTTP ${res.status}`],
    };
  }

  const stream = parseChatSseStream(await res.text());
  const failures = evaluateCaseOutcome(tc, { intentKind: intent.kind, stream });
  return {
    set,
    id: tc.id,
    group: tc.group,
    prompt: tc.prompt,
    expectedIntent,
    expectedCard: tc.expectedCard ?? `text:${tc.expectedReplyKind}`,
    expectedReplyKind: tc.expectedReplyKind,
    actualIntent: intent.kind,
    actualCards: stream.cards.map((c) => c.type),
    freshness: cardFreshness(stream.cards),
    replyPreview: oneLine(stream.replyText, 200),
    pass: failures.length === 0,
    failures,
  };
}

const args = parseArgs(process.argv.slice(2));
let stop: (() => Promise<void>) | undefined;

try {
  let base: string;
  let modeLabel: string;
  if (args.base) {
    base = assertLoopback(args.base);
    modeLabel = `external (${base})`;
  } else {
    const port = await allocateLoopbackPort();
    const server = await startKeylessProductionServer(port);
    base = server.base;
    stop = server.stop;
    modeLabel = `keyless (${base})`;
  }

  const selected: Array<{ set: "tuned" | "held-out"; tc: FreeTextCase }> = [
    ...(args.only === "held-out" ? [] : FREE_TEXT_CASES.map((tc) => ({ set: "tuned" as const, tc }))),
    ...(args.only === "tuned" ? [] : HELD_OUT_CASES.map((tc) => ({ set: "held-out" as const, tc }))),
  ];

  console.log(`AnOnL.fun free-text chat sweep — ${modeLabel} — ${selected.length} questions\n`);

  const rows: SweepRow[] = [];
  for (const { set, tc } of selected) {
    rows.push(await runCase(base, set, tc));
  }

  console.log("| Set | # | Group | Prompt | Intent | Cards | Status | First 200 chars of reply |");
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const row of rows) {
    const cards = row.actualCards.length > 0 ? row.actualCards.join(", ") : "(none)";
    const status = row.pass ? "PASS" : `FAIL: ${row.failures.join("; ")}`;
    console.log(
      `| ${row.set} | ${row.id} | ${cell(row.group)} | ${cell(oneLine(row.prompt, 72))} | ${row.actualIntent} | ${cell(cards)} | ${cell(status)} | ${cell(row.replyPreview)} |`,
    );
  }

  const passed = rows.filter((r) => r.pass).length;
  const failed = rows.length - passed;
  const tunedRows = rows.filter((r) => r.set === "tuned");
  const heldOutRows = rows.filter((r) => r.set === "held-out");
  const tunedPassed = tunedRows.filter((r) => r.pass).length;
  const heldOutPassed = heldOutRows.filter((r) => r.pass).length;

  const byGroup = new Map<string, { pass: number; total: number }>();
  for (const row of rows) {
    const entry = byGroup.get(row.group) ?? { pass: 0, total: 0 };
    entry.total += 1;
    if (row.pass) entry.pass += 1;
    byGroup.set(row.group, entry);
  }

  console.log("\nGroup summary:");
  for (const [group, stats] of byGroup) {
    console.log(`  - ${group}: ${stats.pass}/${stats.total}`);
  }
  if (tunedRows.length > 0) console.log(`\nTuned set: ${tunedPassed}/${tunedRows.length} passed.`);
  if (heldOutRows.length > 0) console.log(`Held-out set: ${heldOutPassed}/${heldOutRows.length} passed.`);
  console.log(`Total: ${passed}/${rows.length} passed, ${failed} failed.`);

  if (args.jsonOut) {
    await writeFile(
      args.jsonOut,
      JSON.stringify(
        {
          mode: modeLabel,
          recordedAt: new Date().toISOString(),
          total: rows.length,
          passed,
          failed,
          tuned: { passed: tunedPassed, total: tunedRows.length },
          heldOut: { passed: heldOutPassed, total: heldOutRows.length },
          byGroup: Object.fromEntries(byGroup),
          rows,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log(`Wrote JSON results to ${args.jsonOut}`);
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "qa:freetext failed");
  process.exitCode = 1;
} finally {
  await stop?.();
}
