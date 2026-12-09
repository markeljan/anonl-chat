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
import { isServerAnsweredFreeText } from "../src/lib/ai/free-text-path";
import { detectChatIntent } from "../src/lib/ai/intent";
import { resolveChatFollowUp } from "../src/lib/ai/follow-up";
import { allocateLoopbackPort, startKeylessProductionServer } from "./keyless-server";
import {
  evaluateCaseOutcome,
  FOLLOW_UP_CASES,
  FREE_TEXT_CASES,
  parseChatSseStream,
  ROUND_2_REGRESSION_CASES,
  ROUND_3_HUNT_CASES,
  SERVER_PATH_CASES,
  TOKEN_SEARCH_CASES,
  type FreeTextCase,
} from "./freetext-cases";

type CaseSet = "tuned" | "round-2" | "round-3" | "token-search" | "server-path" | "follow-ups";

interface SweepRow {
  set: CaseSet;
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

function parseArgs(argv: string[]): { base: string | null; jsonOut: string | null; only: "all" | CaseSet } {
  let base: string | null = null;
  let jsonOut: string | null = null;
  let only: "all" | CaseSet = "all";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base" && argv[i + 1]) {
      base = argv[++i];
    } else if (arg === "--json" && argv[i + 1]) {
      jsonOut = argv[++i];
    } else if (arg === "--only" && (argv[i + 1] === "tuned" || argv[i + 1] === "round-2" || argv[i + 1] === "round-3" || argv[i + 1] === "token-search" || argv[i + 1] === "server-path" || argv[i + 1] === "follow-ups")) {
      only = argv[++i] as CaseSet;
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

async function fetchChatWithRetry(
  base: string,
  tc: FreeTextCase,
): Promise<Response> {
  const payload = JSON.stringify({
    messages: [
      ...(tc.history ?? []).map((turn, index) => ({ id: `ft-${tc.id}-h${index}`, ...turn })),
      { id: `ft-${tc.id}`, role: "user", parts: [{ type: "text", text: tc.prompt }] },
    ],
    room: tc.room ?? "solana-trenches",
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      signal: AbortSignal.timeout(25_000),
    });
    if (res.status !== 429 || attempt === 1) return res;
    const retryAfterSec = Math.min(65, Math.max(1, Number(res.headers.get("retry-after") ?? "60")));
    console.error(`[qa:freetext] Hit chat rate limit at case #${tc.id}; waiting ${retryAfterSec}s (Retry-After)…`);
    await Bun.sleep(retryAfterSec * 1_000 + 250);
  }
  throw new Error("unreachable");
}

async function runCase(base: string, set: CaseSet, tc: FreeTextCase): Promise<SweepRow> {
  const intent = detectChatIntent(tc.prompt, tc.room);
  const expectedIntent = typeof tc.expectedIntent === "string" ? tc.expectedIntent : tc.expectedIntent.join("|");
  const res = await fetchChatWithRetry(base, tc);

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
  if (tc.answeredBy) {
    // The routing rule the chat route applies when model credentials are on.
    const followUp = resolveChatFollowUp(tc.prompt, intent, tc.history ?? []);
    const answeredBy = isServerAnsweredFreeText(intent, tc.prompt, followUp) ? "server" : "model";
    if (answeredBy !== tc.answeredBy) failures.push(`answered by ${answeredBy} (expected ${tc.answeredBy})`);
  }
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

  const selected: Array<{ set: CaseSet; tc: FreeTextCase }> = [
    ...(args.only === "all" || args.only === "tuned" ? FREE_TEXT_CASES.map((tc) => ({ set: "tuned" as const, tc })) : []),
    ...(args.only === "all" || args.only === "round-2"
      ? ROUND_2_REGRESSION_CASES.map((tc) => ({ set: "round-2" as const, tc }))
      : []),
    ...(args.only === "all" || args.only === "round-3"
      ? ROUND_3_HUNT_CASES.map((tc) => ({ set: "round-3" as const, tc }))
      : []),
    ...(args.only === "all" || args.only === "token-search"
      ? TOKEN_SEARCH_CASES.map((tc) => ({ set: "token-search" as const, tc }))
      : []),
    ...(args.only === "all" || args.only === "server-path"
      ? SERVER_PATH_CASES.map((tc) => ({ set: "server-path" as const, tc }))
      : []),
    ...(args.only === "all" || args.only === "follow-ups"
      ? FOLLOW_UP_CASES.map((tc) => ({ set: "follow-ups" as const, tc }))
      : []),
  ];

  console.log(`AnOnL.fun free-text chat sweep — ${modeLabel} — ${selected.length} questions\n`);

  const rows: SweepRow[] = [];
  let sentToCurrentServer = 0;
  for (const { set, tc } of selected) {
    // Stay under the 200/min local direct-bucket chat rate limit when we own the server.
    if (!args.base && sentToCurrentServer >= 180) {
      await stop?.();
      const port = await allocateLoopbackPort();
      const restarted = await startKeylessProductionServer(port);
      base = restarted.base;
      stop = restarted.stop;
      sentToCurrentServer = 0;
    }
    rows.push(await runCase(base, set, tc));
    sentToCurrentServer += 1;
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
  const round2Rows = rows.filter((r) => r.set === "round-2");
  const round3Rows = rows.filter((r) => r.set === "round-3");
  const tunedPassed = tunedRows.filter((r) => r.pass).length;
  const round2Passed = round2Rows.filter((r) => r.pass).length;
  const round3Passed = round3Rows.filter((r) => r.pass).length;
  const searchRows = rows.filter((r) => r.set === "token-search");
  const searchPassed = searchRows.filter((r) => r.pass).length;
  const pathRows = rows.filter((r) => r.set === "server-path");
  const pathPassed = pathRows.filter((r) => r.pass).length;

  const followRows = rows.filter((r) => r.set === "follow-ups");
  const followPassed = followRows.filter((r) => r.pass).length;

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
  if (tunedRows.length > 0) console.log(`\nTuned regression set: ${tunedPassed}/${tunedRows.length} passed.`);
  if (round2Rows.length > 0) console.log(`Round-2 regression set: ${round2Passed}/${round2Rows.length} passed.`);
  if (round3Rows.length > 0) console.log(`Round-3 (Q6–Q9 + hunt) set: ${round3Passed}/${round3Rows.length} passed.`);
  if (searchRows.length > 0) console.log(`Token name/ticker search set: ${searchPassed}/${searchRows.length} passed.`);
  if (pathRows.length > 0) console.log(`Server-answered vs model-path set: ${pathPassed}/${pathRows.length} passed.`);
  if (followRows.length > 0) console.log(`Follow-ups, wallet help and agent sign-up set: ${followPassed}/${followRows.length} passed.`);
  console.log(`Regression suite total: ${passed}/${rows.length} passed, ${failed} failed (post-fix regression check, not unseen accuracy).`);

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
          round2: { passed: round2Passed, total: round2Rows.length },
          round3: { passed: round3Passed, total: round3Rows.length },
          tokenSearch: { passed: searchPassed, total: searchRows.length },
          serverPath: { passed: pathPassed, total: pathRows.length },
          followUps: { passed: followPassed, total: followRows.length },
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
