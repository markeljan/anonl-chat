/**
 * Grounding audit: turn one answer (its visible text, cards and the data it was built on) into a
 * classified list of figures and findings. Pure apart from card rendering; the runner does the I/O.
 */
import { extractFigures, maskIdentifiers, type Figure, type IgnoredToken } from "./figures";
import {
  CLAIM_WORDS,
  COMPUTED_LABEL,
  SAVED_LABEL,
  classifyFigure,
  collectLeaves,
  liveClaims,
  payloadProvenance,
  type FigureClass,
  type Leaf,
  type TraceContext,
} from "./trace";

export interface Surface {
  /** "text" (chat reply prose), "card:<Type>", "mcp" (tool result JSON) or "scout" (CLI output). */
  id: string;
  text: string;
  /** MCP only: the structured result whose numeric fields are themselves shown to the agent. */
  json?: unknown;
}

export interface Answer {
  caseId: string;
  note: string;
  request: string;
  /** The text the user sent (chat prompt or tool arguments): numbers in it are echoed, not looked up. */
  requestText?: string;
  surfaces: Surface[];
  /** The data the answer was built on and sent with it: data parts, card props, tool results. */
  payloads: Array<{ ref: string; doc: unknown }>;
  expectNoFigures?: boolean;
  error?: string;
}

export type ReportClass = FigureClass | "app_computed_unlabelled" | "saved_sample_unlabelled";

export interface ClassifiedFigure {
  surface: string;
  raw: string;
  context: string;
  class: ReportClass;
  evidence: string;
  /** Traced by value alone on a low-precision value with unrelated field names: may be chance. */
  weak?: boolean;
}

export interface Finding {
  kind: "untraced" | "missing_label" | "live_claim_over_saved" | "claim_word" | "figure_on_no_data_answer" | "identity_mismatch" | "error";
  surface: string;
  detail: string;
}

export interface AnswerReport {
  caseId: string;
  note: string;
  request: string;
  freshness: string[];
  figures: ClassifiedFigure[];
  ignored: IgnoredToken[];
  findings: Finding[];
}

const FRESHNESS_KEYS = new Set(["dataFreshness", "freshness", "tokenListFreshness", "marketCapFreshness"]);

function freshnessValues(doc: unknown, out = new Set<string>()): Set<string> {
  if (!doc || typeof doc !== "object") return out;
  for (const [key, value] of Object.entries(doc as Record<string, unknown>)) {
    if (FRESHNESS_KEYS.has(key) && typeof value === "string") out.add(value);
    else if (value && typeof value === "object") freshnessValues(value, out);
  }
  return out;
}

/** String leaves of a JSON document, for figures inside notes, flags and labels. */
function stringLeaves(doc: unknown, path = "", out: Array<{ path: string; text: string }> = []) {
  if (typeof doc === "string") out.push({ path, text: doc });
  else if (Array.isArray(doc)) doc.forEach((child, i) => stringLeaves(child, `${path}[${i}]`, out));
  else if (doc && typeof doc === "object") {
    for (const [key, child] of Object.entries(doc as Record<string, unknown>)) stringLeaves(child, path ? `${path}.${key}` : key, out);
  }
  return out;
}

/** Fields that hold identifiers, links or free text chosen by a token deployer, not figures. */
const NON_FIGURE_STRING_FIELDS =
  /(?:^|\.)(?:requestedMint|mint|tokenMint|poolAddress|address|txHash|txSignature|cardId|blinkUrl|explorerUrl|url|href|websites\[\d+\]|twitterHandle|telegramHandle|discordUrl|chatCommand|endpoint|inputMint|outputMint|id|itemId|launchId|submissionId|cid|creatorHandle|pair|name|symbol|tokenSymbol|label|pool|dexName|title|rule|candleTimeframe|asOf|createdAt|poolCreatedAt|timestamp|t|firstSeenAt|lastCheckedAt|lastScanAt|watchingSince|holdersUpdatedAt|updatedAt|at)$/;

/** Numeric MCP fields that are not figures (protocol plumbing). */
const NON_FIGURE_NUMBER_FIELDS = /(?:^|\.)(?:jsonrpc|id)$/;

const NEGATION = /\b(?:not|never|no|nothing|neither|isn't|aren't|doesn't|don't|without)\b/i;

export function claimSentences(text: string): string[] {
  return maskIdentifiers(text)
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => {
      CLAIM_WORDS.lastIndex = 0;
      const match = CLAIM_WORDS.exec(sentence);
      if (!match) return false;
      return !NEGATION.test(sentence.slice(0, match.index));
    })
    .map((s) => s.trim());
}

export function auditAnswer(
  answer: Answer,
  ctxBase: Omit<TraceContext, "payload">,
  /** Saved-sample values derived from this answer's payload (e.g. a swap estimate from saved prices). */
  derivedSample: (doc: unknown, ref: string) => Leaf[] = () => [],
): AnswerReport {
  const report: AnswerReport = {
    caseId: answer.caseId,
    note: answer.note,
    request: answer.request,
    freshness: [],
    figures: [],
    ignored: [],
    findings: [],
  };
  if (answer.error) {
    report.findings.push({ kind: "error", surface: "-", detail: answer.error });
    return report;
  }
  const payload: Leaf[] = answer.payloads.flatMap((p) => collectLeaves(p.doc, "payload", p.ref, { lengths: true }));
  const freshness = new Set<string>();
  for (const p of answer.payloads) freshnessValues(p.doc, freshness);
  report.freshness = [...freshness].sort();
  const answerSaved =
    [...freshness].some((f) => f !== "live") ||
    answer.payloads.some((p) => stringLeaves(p.doc).some(({ text }) => SAVED_LABEL.test(text)));
  const request: Leaf[] = answer.requestText
    ? extractFigures(answer.requestText).figures.filter((f) => f.unit !== "datetime").map((f) => ({ source: "request", ref: "request", path: f.raw, kind: "number", value: f.unit === "duration" ? f.value : f.value }))
    : [];
  const derived = answer.payloads.flatMap((p) => derivedSample(p.doc, p.ref));
  const ctx: TraceContext = { ...ctxBase, payload, answerSaved, request, sample: [...ctxBase.sample, ...derived] };
  const allText = answer.surfaces.map((s) => s.text).join("\n");

  for (const surface of answer.surfaces) {
    // A card must carry its own labels; prose is read with the cards of the same answer.
    const labelScope = surface.id === "text" ? allText : surface.text;
    const computedLabelled = COMPUTED_LABEL.test(labelScope);
    const savedLabelled = SAVED_LABEL.test(labelScope);

    const figures: Array<{ figure: Pick<Figure, "raw" | "context">; cls: ReturnType<typeof classifyFigure> }> = [];
    if (surface.json !== undefined) {
      for (const leaf of collectLeaves(surface.json, "payload", surface.id)) {
        if (leaf.kind !== "number" || NON_FIGURE_NUMBER_FIELDS.test(leaf.path)) continue;
        const prov = payloadProvenance(leaf, ctx);
        figures.push({
          figure: { raw: String(leaf.value), context: leaf.path },
          cls: { class: prov.class === "unsourced" ? "untraced" : prov.class, evidence: prov.evidence, ...(prov.weak ? { weak: true } : {}) },
        });
      }
      for (const { path, text } of stringLeaves(surface.json)) {
        if (NON_FIGURE_STRING_FIELDS.test(path)) continue;
        const extracted = extractFigures(text);
        report.ignored.push(...extracted.ignored);
        for (const figure of extracted.figures) figures.push({ figure: { raw: figure.raw, context: `${path}: ${figure.context}` }, cls: classifyFigure(figure, ctx) });
      }
    } else {
      const extracted = extractFigures(surface.text);
      report.ignored.push(...extracted.ignored);
      for (const figure of extracted.figures) figures.push({ figure, cls: classifyFigure(figure, ctx) });
    }

    let savedFigures = 0;
    for (const { figure, cls } of figures) {
      let cl: ReportClass = cls.class;
      if (cl === "app_computed" && !computedLabelled) cl = "app_computed_unlabelled";
      if (cl === "saved_sample") {
        savedFigures += 1;
        if (!savedLabelled) cl = "saved_sample_unlabelled";
      }
      report.figures.push({ surface: surface.id, raw: figure.raw, context: figure.context, class: cl, evidence: cls.evidence, ...(cls.weak ? { weak: true } : {}) });
      if (cl === "untraced") report.findings.push({ kind: "untraced", surface: surface.id, detail: `${figure.raw} (${figure.context}): ${cls.evidence}` });
      if (cl === "app_computed_unlabelled" || cl === "saved_sample_unlabelled") {
        report.findings.push({ kind: "missing_label", surface: surface.id, detail: `${figure.raw} (${figure.context}) is ${cls.class} (${cls.evidence}) without its label` });
      }
    }

    const notLive = [...freshness].some((f) => f !== "live");
    if (savedFigures > 0 || (notLive && !freshness.has("live"))) {
      const texts = surface.json !== undefined ? stringLeaves(surface.json).map((l) => l.text) : [surface.text];
      for (const claim of texts.flatMap((t) => liveClaims(t))) {
        report.findings.push({ kind: "live_claim_over_saved", surface: surface.id, detail: claim });
      }
    }
    if (surface.json === undefined) {
      for (const sentence of claimSentences(surface.text)) report.findings.push({ kind: "claim_word", surface: surface.id, detail: sentence });
    }
  }

  if (answer.expectNoFigures && report.figures.length > 0) {
    report.findings.push({
      kind: "figure_on_no_data_answer",
      surface: [...new Set(report.figures.map((f) => f.surface))].join(", "),
      detail: `${report.figures.length} figure(s) shown: ${report.figures.slice(0, 6).map((f) => f.raw).join(", ")}${report.figures.length > 6 ? ", …" : ""}`,
    });
  }
  return report;
}

export const CLASS_ORDER: ReportClass[] = [
  "traced",
  "app_computed",
  "saved_sample",
  "untraced",
  "app_computed_unlabelled",
  "saved_sample_unlabelled",
];

/** Traced figures whose match rests on a low-precision value alone (reported, not failed). */
export function countWeak(reports: AnswerReport[]): number {
  return reports.reduce((n, r) => n + r.figures.filter((f) => f.weak).length, 0);
}

export function countClasses(reports: AnswerReport[]): Record<ReportClass, number> {
  const counts = Object.fromEntries(CLASS_ORDER.map((c) => [c, 0])) as Record<ReportClass, number>;
  for (const r of reports) for (const f of r.figures) counts[f.class] += 1;
  return counts;
}
