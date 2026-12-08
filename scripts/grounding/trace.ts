/**
 * Grounding audit: classify each reader-visible figure against the data its answer was built on.
 *
 * Classes:
 * - traced: equals a value in the upstream payload (CoinGecko or Jupiter, recorded by the audit's
 *   loopback proxy) after the app's display rounding, directly or through a field of the answer's
 *   own structured payload that itself equals an upstream value.
 * - app_computed: an app-computed figure (a declared computed field, a rule constant, a count of
 *   the app's own flags or findings, or an age between two timestamps in the data).
 * - saved_sample: equals a value in the repository's saved samples (and no upstream value).
 * - untraced: none of the above.
 *
 * A figure that is app-computed or saved sample must also carry its label; see `checkLabels`.
 */
import { YEARLESS_YEAR, type Figure, type FigureUnit } from "./figures";

export type LeafSource = "upstream" | "sample" | "payload" | "request";

export interface Leaf {
  source: LeafSource;
  /** Where the value came from: a recorded upstream URL path, a sample module, or a response part. */
  ref: string;
  /** JSON path inside that document. */
  path: string;
  kind: "number" | "datetime";
  value: number;
  /** Payload leaves only: the leaf is the length of an array (path ends in ".length"). */
  isLength?: boolean;
}

export interface RuleConstant {
  name: string;
  value: number;
  unit: FigureUnit;
}

export type FigureClass = "traced" | "app_computed" | "saved_sample" | "untraced";

export interface Classification {
  class: FigureClass;
  /** Short evidence string, e.g. "upstream onchain/pools/megafilter data[0].attributes.reserve_in_usd". */
  evidence: string;
  /**
   * Traced only: the match rests on the value alone, the value is low-precision (an integer under
   * 1,000 or two significant digits or fewer) and the field names are unrelated, so it may be chance.
   */
  weak?: boolean;
}

export interface TraceContext {
  payload: Leaf[];
  upstream: Leaf[];
  /** Numbers the user typed in the request (an amount, a timeframe): echoed, not looked up. */
  request?: Leaf[];
  sample: Leaf[];
  constants: RuleConstant[];
  /** Payload paths the app computes by design (declared computed fields). */
  computedPaths: RegExp[];
  /** Array paths whose length is an app-computed count (flags, findings), not a count of returned items. */
  computedCounts: RegExp[];
  /** Audit clock, for ages measured against "now". */
  nowMs: number;
  /**
   * The answer says it was built on saved data (a non-live dataFreshness or a saved-sample label in
   * its payload). Only then is a match against the saved samples evidence; otherwise it is chance.
   */
  answerSaved?: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const NUMERIC_STRING = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;
/** Integer strings this long are token base units (e.g. Jupiter outAmount); decimals are tried too. */
const BASE_UNIT_DECIMALS = [5, 6, 8, 9];

/** Every numeric and timestamp value in a JSON document, with its path. */
export function collectLeaves(doc: unknown, source: LeafSource, ref: string, opts: { lengths?: boolean } = {}): Leaf[] {
  const out: Leaf[] = [];
  const walk = (node: unknown, path: string) => {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) return;
      out.push({ source, ref, path, kind: "number", value: node });
      // Unix timestamps in seconds or milliseconds are also datetimes.
      if (node >= 1e9 && node < 2.5e9) out.push({ source, ref, path, kind: "datetime", value: node * 1000 });
      else if (node >= 1e12 && node < 2.5e12) out.push({ source, ref, path, kind: "datetime", value: node });
      return;
    }
    if (typeof node === "string") {
      const s = node.trim();
      if (NUMERIC_STRING.test(s)) {
        const n = Number(s);
        if (Number.isFinite(n)) {
          out.push({ source, ref, path, kind: "number", value: n });
          if (/^\d{7,}$/.test(s)) {
            for (const d of BASE_UNIT_DECIMALS) out.push({ source, ref, path: `${path}/1e${d}`, kind: "number", value: n / 10 ** d });
          }
        }
      } else if (ISO_DATE.test(s)) {
        const ms = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(" ", "T")}Z`);
        if (Number.isFinite(ms)) out.push({ source, ref, path, kind: "datetime", value: ms });
      }
      return;
    }
    if (Array.isArray(node)) {
      if (opts.lengths) out.push({ source, ref, path: `${path}.length`, kind: "number", value: node.length, isLength: true });
      node.forEach((child, i) => walk(child, `${path}[${i}]`));
      return;
    }
    if (typeof node === "object") {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) walk(child, path ? `${path}.${key}` : key);
    }
  };
  walk(doc, "");
  return out;
}

const EPS = 1e-9;

/** True when `value`, shown with the figure's precision, reads as the figure (rounded or truncated). */
export function displays(figure: Pick<Figure, "value" | "ulp" | "unit">, value: number): boolean {
  const shown = figure.value;
  const tol = EPS * Math.max(1, Math.abs(shown));
  if (Math.abs(value - shown) <= figure.ulp / 2 + tol) return true;
  // Truncation (Math.floor, slice): same sign, |value| in [|shown|, |shown| + ulp).
  if (shown !== 0 && Math.sign(value) !== Math.sign(shown)) return false;
  const diff = Math.abs(value) - Math.abs(shown);
  return diff >= -tol && diff < figure.ulp - tol;
}

function matchesNumber(figure: Figure, leaf: Leaf): boolean {
  if (leaf.kind !== "number") return false;
  if (displays(figure, leaf.value)) return true;
  // A ratio field shown as a percentage (0.25 → "25%").
  return figure.unit === "pct" && !leaf.isLength && displays(figure, leaf.value * 100);
}

function matchesDatetime(figure: Figure, leaf: Leaf): boolean {
  if (leaf.kind !== "datetime" || figure.unit !== "datetime") return false;
  let leafValue = leaf.value;
  if (figure.partial === "time_of_day") leafValue = leaf.value % 86_400_000;
  else if (figure.partial === "yearless") {
    const d = new Date(leaf.value);
    leafValue = Date.UTC(YEARLESS_YEAR, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }
  // Shown times are truncated (ISO slice) or rounded to the shown precision.
  return Math.floor(leafValue / figure.ulp) === Math.floor(figure.value / figure.ulp) ||
    Math.round(leafValue / figure.ulp) === Math.round(figure.value / figure.ulp);
}

function matches(figure: Figure, leaf: Leaf): boolean {
  if (figure.unit === "datetime") return matchesDatetime(figure, leaf);
  if (figure.unit === "duration") return false;
  return matchesNumber(figure, leaf);
}

/** An integer under 1,000 or a value with two significant digits or fewer: easy to match by chance. */
export function isWeakValue(value: number): boolean {
  if (Number.isInteger(value) && Math.abs(value) < 1000) return true;
  const digits = Math.abs(value).toPrecision(15).replace(/e.*$/, "").replace(".", "").replace(/^0+/, "").replace(/0+$/, "");
  return digits.length <= 2;
}

const NAME_STOP = new Set(["usd", "pct", "value", "data", "attributes", "the", "in", "of", "to", "id", "length", "h24", "h6", "h1", "m5", "m15", "m30", "ui"]);

function nameTokens(path: string): Set<string> {
  const keys = path.replace(/\[\d*\]/g, "").replace(/\/1e\d+$/, "").split(".").slice(-2).join(" ");
  return new Set(
    keys
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[^a-z]+/)
      .map((t) => t.replace(/s$/, ""))
      .filter((t) => t.length > 1 && !NAME_STOP.has(t)),
  );
}

/** The payload field and the upstream field share a name word (holdersCount ~ holders.count). */
export function relatedNames(a: string, b: string): boolean {
  const ta = nameTokens(a);
  for (const t of nameTokens(b)) if (ta.has(t)) return true;
  return false;
}

function sameValue(a: Leaf, b: Leaf): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "datetime") return Math.abs(a.value - b.value) < 1_000;
  return Math.abs(a.value - b.value) <= 1e-6 * Math.max(1e-12, Math.abs(a.value), Math.abs(b.value));
}

function describe(leaf: Leaf): string {
  return `${leaf.source} ${leaf.ref}${leaf.path ? ` ${leaf.path}` : ""}`;
}

/** Times the app records itself (when it scanned, first saw a pool, last checked): its own clock, not upstream data. */
const APP_CLOCK_PATHS = /(?:^|\.)(?:asOf|lastScanAt|watchingSince|firstSeenAt|lastCheckedAt|followCheckedAt|updatedAt|checkedAt|seenAt|at)$/;

type Provenance = { class: Exclude<FigureClass, "untraced"> | "unsourced"; evidence: string; weak?: boolean };

const RANK: Record<Provenance["class"], number> = { traced: 0, saved_sample: 1, app_computed: 2, unsourced: 3 };

/** Where a value in the answer's own payload came from. */
export function payloadProvenance(leaf: Leaf, ctx: TraceContext): Provenance {
  const bare = leaf.path.replace(/\[\d+\]/g, "[]");
  if (leaf.isLength) {
    return ctx.computedCounts.some((re) => re.test(bare))
      ? { class: "app_computed", evidence: `count of app-computed ${bare}` }
      : { class: "traced", evidence: `count of returned items ${bare}` };
  }
  if (ctx.computedPaths.some((re) => re.test(bare))) return { class: "app_computed", evidence: `computed field ${bare}` };
  const req = ctx.request?.find((r) => sameValue(r, leaf));
  if (req) return { class: "traced", evidence: `${bare} = the request (${req.path})` };
  const related = ctx.upstream.find((u) => sameValue(u, leaf) && relatedNames(leaf.path, u.path));
  if (related) return { class: "traced", evidence: `${bare} = ${describe(related)}` };
  const up = ctx.upstream.find((u) => sameValue(u, leaf));
  if (up) return { class: "traced", evidence: `${bare} = ${describe(up)}`, weak: leaf.kind === "number" && isWeakValue(leaf.value) };
  const sample = ctx.answerSaved ? ctx.sample.find((s) => sameValue(s, leaf)) : undefined;
  if (sample) return { class: "saved_sample", evidence: `${bare} = ${describe(sample)}` };
  if (leaf.kind === "datetime" && APP_CLOCK_PATHS.test(bare)) return { class: "app_computed", evidence: `app clock ${bare}` };
  return { class: "unsourced", evidence: `payload ${leaf.ref} ${bare} has no upstream or sample source` };
}

function constantMatch(figure: Figure, constants: RuleConstant[], exact = false): RuleConstant | undefined {
  return constants.find((c) => {
    if (c.unit !== figure.unit) return false;
    if (exact) return Math.abs(c.value - figure.value) <= EPS * Math.max(1, Math.abs(c.value));
    if (figure.unit === "duration") return Math.abs(c.value - figure.value) < 1;
    if (figure.unit === "datetime") return !figure.partial && Math.floor(c.value / figure.ulp) === Math.floor(figure.value / figure.ulp);
    return displays(figure, c.value);
  });
}

/**
 * An age (formatted with floor, as formatPoolAge and followAge do) from a timestamp to one of the
 * answer's own payload timestamps (its scan time) or to now. The earlier timestamp may come from
 * the payload or the upstream data (a pool's pool_created_at).
 */
function ageMatch(figure: Figure, payload: Leaf[], upstream: Leaf[], nowMs: number): string | null {
  if (figure.unit !== "duration") return null;
  const unitMs = figure.ulp * 1000;
  const shown = Math.round(figure.value / figure.ulp);
  const ends = [...new Set(payload.filter((l) => l.kind === "datetime").map((l) => l.value))];
  const starts = [...new Set([...payload, ...upstream].filter((l) => l.kind === "datetime").map((l) => l.value))];
  // formatPoolAge shows at least "1m"; every other unit is floored.
  const fits = (ms: number) => ms >= 0 && (Math.floor(ms / unitMs) === shown || (shown === 1 && unitMs === 60_000 && ms < unitMs));
  for (const end of ends) {
    for (const start of starts) {
      if (start !== end && fits(end - start)) return `age between ${new Date(start).toISOString()} and ${new Date(end).toISOString()}`;
    }
  }
  // "N ago" against the audit clock (a few minutes of slack for the run itself).
  for (const start of starts) {
    for (const slack of [0, 60_000, 120_000, 300_000]) {
      if (fits(nowMs - slack - start)) return `age of ${new Date(start).toISOString()} at request time`;
    }
  }
  return null;
}

const DURATION_FIELD_SECONDS: Array<[RegExp, number]> = [
  [/Ms$/, 0.001],
  [/(?:Seconds|Secs)$/i, 1],
  [/Minutes$/i, 60],
  [/Hours$/i, 3600],
  [/Days$/i, 86_400],
];

/**
 * A shown duration that is a payload field in the unit its name gives, rounded or truncated to the
 * shown unit ("16m" from computed.holderChangeWindowMinutes = 16). Its class is the field's own.
 */
function durationFieldMatch(figure: Figure, ctx: TraceContext): Classification | null {
  if (figure.unit !== "duration") return null;
  for (const leaf of ctx.payload) {
    if (leaf.kind !== "number" || leaf.isLength) continue;
    const name = leaf.path.split(".").pop() ?? "";
    const scale = DURATION_FIELD_SECONDS.find(([re]) => re.test(name))?.[1];
    if (!scale) continue;
    const seconds = leaf.value * scale;
    const shown = Math.round(figure.value / figure.ulp);
    if (Math.round(seconds / figure.ulp) !== shown && Math.floor(seconds / figure.ulp) !== shown) continue;
    const prov = payloadProvenance(leaf, ctx);
    if (prov.class === "unsourced") continue;
    return { class: prov.class as FigureClass, evidence: `${prov.evidence} (${name}, shown in ${figure.raw.replace(/^[\d.]+\s?/, "")})` };
  }
  return null;
}

export function classifyFigure(figure: Figure, ctx: TraceContext): Classification {
  let unsourced: string | null = null;
  if (figure.unit !== "duration") {
    // The closest value wins ("1 of 6 flags" is flags.length = 1, not a 0.5% share rounded up);
    // among equally close values, the better-sourced one.
    const candidates = ctx.payload
      .filter((leaf) => matches(figure, leaf))
      .map((leaf) => ({ error: figure.unit === "datetime" ? 0 : Math.abs(leaf.value - figure.value), prov: payloadProvenance(leaf, ctx) }));
    const sourced = candidates.filter((c) => c.prov.class !== "unsourced");
    sourced.sort((a, b) => a.error - b.error || RANK[a.prov.class] - RANK[b.prov.class]);
    const best = sourced[0]?.prov;
    // A rule constant shown exactly ("below the 75 …") beats a data value that only rounds to it.
    const exactConstant = sourced[0] && sourced[0].error > 0 ? constantMatch(figure, ctx.constants, true) : undefined;
    if (exactConstant) return { class: "app_computed", evidence: `rule constant ${exactConstant.name}` };
    if (best) return { class: best.class as FigureClass, evidence: best.evidence, ...(best.weak ? { weak: true } : {}) };
    if (candidates[0]) unsourced = candidates[0].prov.evidence;
  }
  const constant = constantMatch(figure, ctx.constants);
  if (constant) return { class: "app_computed", evidence: `rule constant ${constant.name}` };
  if (figure.unit !== "duration") {
    const req = ctx.request?.find((leaf) => matches(figure, leaf));
    if (req) return { class: "traced", evidence: `the request (${req.path})` };
    const up = ctx.upstream.find((leaf) => matches(figure, leaf));
    if (up) {
      const sig = figure.unit === "datetime" ? 3 : Math.abs(figure.value / figure.ulp) >= 100 ? 3 : 2;
      return { class: "traced", evidence: describe(up), ...(sig < 3 ? { weak: true } : {}) };
    }
    if (ctx.answerSaved) {
      const sample = ctx.sample.find((leaf) => matches(figure, leaf));
      if (sample) return { class: "saved_sample", evidence: describe(sample) };
    }
  }
  // A duration field named for its unit ("holderChangeWindowMinutes", "retryAfterSeconds").
  const durationField = durationFieldMatch(figure, ctx);
  if (durationField) return durationField;
  // Ages are measured between timestamps of the answer's own payload, or from one of them to now.
  const age = ageMatch(figure, ctx.payload, ctx.upstream, ctx.nowMs);
  if (age) return { class: "app_computed", evidence: age };
  return { class: "untraced", evidence: unsourced ?? "no matching value in the payload, upstream data or saved samples" };
}

export const COMPUTED_LABEL = /app-computed/i;
export const SAVED_LABEL = /saved[ -]sample|saved scan|saved .{0,40}capture|not live|partly saved|partly_saved|saved_sample|illustrative sample/i;

/**
 * Sentences that claim live data. A sentence that negates it ("not live", "not a live look",
 * "Live CoinGecko data is unavailable") or talks about live scans in general is not a claim.
 */
export function liveClaims(text: string): string[] {
  return text
    .split(/(?<=[.!?:;\n])\s+|\s·\s/)
    .filter((sentence) => /\blive\b/i.test(sentence))
    .filter((sentence) => {
      const at = sentence.search(/\blive\b/i);
      const before = sentence.slice(0, at);
      const after = sentence.slice(at);
      if (/\b(?:not|no|never|without|nothing|only|until|when|if|unless|needs?|requires?)\b[^.]{0,40}$/i.test(before)) return false;
      if (/^live\b[^.]{0,80}\b(?:unavailable|is not|isn't|missing|failed|cannot|not available)\b/i.test(after)) return false;
      return !/\b(?:first|last|later|two|next|previous) live\b|\blive scans?\b|\blive (?:look|data) (?:is|was) (?:needed|required)\b/i.test(sentence);
    })
    .map((sentence) => sentence.trim());
}

/** Words that state a trend, a reason or advice; the deterministic replies should state none. */
export const CLAIM_WORDS =
  /\b(?:safe(?:ly)?|surg(?:e|ing)|pump(?:ing|ed)?(?!-fun\b)|dump(?:ing|ed)?|moon(?:ing)?|rall(?:y|ying)|crash(?:ing|ed)?|bullish|bearish|uptrend|downtrend|momentum|because|due to|will (?:rise|fall|go)|should (?:buy|sell)|buy now|sell now|undervalued|overvalued|guaranteed|risk-free)\b/gi;
