import type { ChartCardProps } from "@/contracts/cards";
import { containsLiveClaim } from "./ground-gateway-text";
import { isSampleChart } from "./sample-labels";

/**
 * The "market read": two to four short sentences about a chart, computed only from the ChartCard's
 * own props (`currentPriceUsd`, `changePct`, `timeframe`, `points`). Client- and server-safe, no
 * I/O. Every figure the prose holds is listed in `figures`, so a test (and the model-prose check
 * below) can tie each number on screen back to the card. A "why" read is laid out in short
 * paragraphs, and any headlines sit on their own lines (title, source, age): those lines are
 * CoinGecko news rows, not chart figures.
 */

export const APP_COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field.";

/** A CoinGecko news headline named beside a "why" read. Context only, never a cause. */
export interface ChartHeadline {
  title: string;
  source: string;
  /** When the article was posted (ms since epoch); its age is shown when known. */
  postedAt?: number;
}

export interface ChartReadContext {
  /** The visitor asked why the price moved: say what the data shows and that causes are unknown. */
  why?: boolean;
  /** Headlines already fetched for this coin; null or empty when there are none to name. */
  headlines?: readonly ChartHeadline[] | null;
  /** The time headline ages are counted from; defaults to now. */
  now?: number;
}

export type ChartReadFigure =
  | { kind: "usd"; value: number; text: string }
  | { kind: "pct"; value: number; text: string; role: PctRole }
  | { kind: "count"; value: number; text: string };

/** What a percentage in the read measures; a model sentence may not reuse one for something else. */
export type PctRole = "change" | "position" | "range" | "distance" | "threshold";

export interface ChartRead {
  /** Price, change, range and one observation. */
  facts: string;
  /** The honest "why" sentence; empty unless `why` was asked. */
  why: string;
  /** A label line, then one line per headline (title, source, age); empty when there are none to name. */
  headlines: string;
  /** Says which statements are app-computed; ends with the exact AGENTS.md disclaimer. */
  disclaimer: string;
  /**
   * The deterministic read as shown: `facts` and `disclaimer` in one paragraph, or for a "why"
   * question `facts`, `why`, `headlines` and `disclaimer` as paragraphs with a blank line between.
   */
  text: string;
  figures: ChartReadFigure[];
  direction: "up" | "down" | "unchanged";
  sample: boolean;
}

const HOUR_MS = 3_600_000;
/** A window whose high is under 1% above its low is called flat. */
export const FLAT_RANGE_PCT = 1;
/** "Most of the move" needs a net change of at least this size. */
const MIN_MOVE_PCT = 1;

/** The card's own price format (`formatUsd` in CardChrome), without exponent notation. */
export function formatReadUsd(value: number): string {
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) {
    const decimals = Math.min(12, Math.max(4, 3 - Math.floor(Math.log10(abs))));
    return `$${value.toFixed(decimals)}`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: abs < 1 ? 4 : 2,
  }).format(value);
}

function parseUsd(text: string): number {
  return Number(text.replace(/[$,]/g, ""));
}

/** "40 min ago", "5h ago", "2d ago": how long before `now` a headline was posted. */
function headlineAge(postedAt: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - postedAt) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/** "6 hours", "3 days", or "hour" when under 90 minutes. */
function duration(ms: number): { text: string; count: number | null } {
  const hours = Math.round(ms / HOUR_MS);
  if (hours <= 1) return { text: "hour", count: null };
  if (hours < 48) return { text: `${hours} hours`, count: hours };
  const days = Math.round(hours / 24);
  return { text: `${days} days`, count: days };
}

export function chartMarketRead(chart: ChartCardProps, context: ChartReadContext = {}): ChartRead {
  const sample = isSampleChart(chart);
  const figures: ChartReadFigure[] = [];
  const usd = (value: number) => {
    const text = formatReadUsd(value);
    figures.push({ kind: "usd", value: parseUsd(text), text });
    return text;
  };
  const pct = (value: number, role: PctRole, decimals = 2) => {
    const text = `${Math.abs(value).toFixed(decimals)}%`;
    figures.push({ kind: "pct", value: Number(Math.abs(value).toFixed(decimals)), text, role });
    return text;
  };
  const span = (ms: number) => {
    const d = duration(ms);
    if (d.count !== null) figures.push({ kind: "count", value: d.count, text: String(d.count) });
    return d.text;
  };

  const points = chart.points
    .filter((p) => Number.isFinite(p.ts) && Number.isFinite(p.price) && p.price > 0)
    .slice()
    .sort((a, b) => a.ts - b.ts);
  const change = Number(chart.changePct.toFixed(2));
  const direction: ChartRead["direction"] = change > 0 ? "up" : change < 0 ? "down" : "unchanged";
  const moved = direction === "unchanged" ? `unchanged (${pct(0, "change")})` : `${direction} ${pct(change, "change")}`;
  const window = sample ? "recorded window" : "window";

  const sentences: string[] = [];
  if (sample) {
    sentences.push(
      `The initial chart for ${chart.title} uses a saved sample, not live data: its recorded ${chart.timeframe} window ends at ${usd(chart.currentPriceUsd)}, ${moved} from its start.`,
    );
  } else {
    sentences.push(
      `${chart.title} is at ${usd(chart.currentPriceUsd)}, ${moved} over the initial ${chart.timeframe} chart window (CoinGecko market history).`,
    );
  }

  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    let low = first;
    let high = first;
    for (const p of points) {
      // The latest of equal highs and lows, so "set N hours before its end" is the nearest one.
      if (p.price <= low.price) low = p;
      if (p.price >= high.price) high = p;
    }
    const rangePct = ((high.price - low.price) / low.price) * 100;
    if (high.price === low.price) {
      sentences.push(`Every point in the ${window} is at the same price.`);
    } else {
      const position = Math.round(((last.price - low.price) / (high.price - low.price)) * 100);
      sentences.push(
        `The ${window}'s low is ${usd(low.price)} and its high ${usd(high.price)}; ${sample ? "it ends" : "the price is"} ${pct(position, "position", 0)} of the way up that range.`,
      );

      const net = last.price - first.price;
      const netPct = (net / first.price) * 100;
      const total = last.ts - first.ts;
      let observation: string | null = null;
      if (rangePct < FLAT_RANGE_PCT) {
        observation = `Flat: the whole range is ${pct(rangePct, "range")} wide, under ${FLAT_RANGE_PCT}%.`;
        figures.push({ kind: "pct", value: FLAT_RANGE_PCT, text: `${FLAT_RANGE_PCT}%`, role: "threshold" });
      } else if (Math.abs(netPct) >= MIN_MOVE_PCT && Math.abs(net) >= 0.5 * (high.price - low.price) && total > 0) {
        // Trend-like window: where did the net move happen?
        let lateFrom = -1;
        for (let i = points.length - 2; i >= 0; i--) {
          if ((last.price - points[i].price) / net >= 0.5) {
            lateFrom = i;
            break;
          }
        }
        let earlyTo = -1;
        for (let i = 1; i < points.length; i++) {
          if ((points[i].price - first.price) / net >= 0.5) {
            earlyTo = i;
            break;
          }
        }
        if (lateFrom >= 0 && last.ts - points[lateFrom].ts <= total / 3) {
          const d = last.ts - points[lateFrom].ts;
          observation =
            duration(d).count === null
              ? `More than half of that move came in the window's last hour.`
              : `More than half of that move came in the window's last ${span(d)}.`;
        } else if (earlyTo >= 0 && points[earlyTo].ts - first.ts <= total / 3) {
          const d = points[earlyTo].ts - first.ts;
          observation =
            duration(d).count === null
              ? `More than half of that move came in the window's first hour.`
              : `More than half of that move came in the window's first ${span(d)}.`;
        }
      }
      const ends = sample ? "It ends" : "It is";
      if (!observation) {
        if (last.price >= high.price) observation = `The ${window} ends at its high.`;
        else if (last.price <= low.price) observation = `The ${window} ends at its low.`;
        else if (direction === "down") {
          const d = last.ts - low.ts;
          const when = duration(d).count === null ? "in the window's last hour" : `${span(d)} before the window's end`;
          observation = `${ends} ${pct(((last.price - low.price) / low.price) * 100, "distance")} above that low, set ${when}.`;
        } else {
          const d = last.ts - high.ts;
          const when = duration(d).count === null ? "in the window's last hour" : `${span(d)} before the window's end`;
          observation = `${ends} ${pct(((high.price - last.price) / high.price) * 100, "distance")} below that high, set ${when}.`;
        }
      }
      sentences.push(observation);
    }
  }

  let why = "";
  let headlines = "";
  if (context.why) {
    why = sample
      ? "Why the price moved is not in this data: the app shows recorded prices, not causes."
      : "Why it moved is not in this data: the app shows prices, not causes.";
    const named = sample ? [] : (context.headlines ?? []).slice(0, 2);
    if (named.length > 0) {
      const now = context.now ?? Date.now();
      headlines = [
        "Recent CoinGecko headlines for this coin (context, not the cause):",
        ...named.map((h) =>
          [`“${h.title}”`, h.source, ...(h.postedAt === undefined ? [] : [headlineAge(h.postedAt, now)])].join(" · "),
        ),
      ].join("\n");
    }
  }

  const facts = sentences.join(" ");
  const disclaimer = `Change, range and timing: ${APP_COMPUTED_DISCLAIMER}`;
  return {
    facts,
    why,
    headlines,
    disclaimer,
    // A "why" read has more to say: short paragraphs instead of one block of six sentences.
    text: context.why ? [facts, why, headlines, disclaimer].filter(Boolean).join("\n\n") : `${facts} ${disclaimer}`,
    figures,
    direction,
    sample,
  };
}

/** "why is sol moving", "what's driving btc", "how come wif dumped": a question about causes. */
export function isWhyAsk(text: string): boolean {
  return /\bwhy\b|\bhow come\b|\bwhat(?:'s|’s| is| was)? (?:driving|moving|behind|causing|happening|going on)\b|\bwhat happened\b|\breason\b/i.test(
    text,
  );
}

/**
 * What a model is told before it writes about a live chart: the same facts the deterministic read
 * uses, as the only figures it may write. Its sentences are then checked by `groundedModelRead`.
 *
 * The chat route no longer calls either: a chart question is answered by the server's own read at
 * once (`isChartReadAsk` in the chat route), because sentences held to these rules can only
 * restate the read. Both stay, with their tests, as the guard any model-written chart text must
 * pass before it is shown.
 */
export function chartReadBrief(chart: ChartCardProps, read: ChartRead): string {
  return [
    `Server facts for this reply, from getChartData for ${chart.symbol} (${chart.timeframe}): ${read.facts}`,
    `Before you call getChartData with symbolOrCoinId "${chart.symbol}" and timeframe "${chart.timeframe}", write 2 or 3 short plain sentences that answer the user's question from these facts.`,
    "Copy every figure exactly as written above and use no other number. State no cause, no forecast and no advice, and do not call the data live or real-time.",
    "A sentence that breaks these rules is removed by the server.",
  ].join(" ");
}

const NUMBER_TOKEN = /([$€£¥]\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%|[\p{L}]+)?/gu;
const SCALE_WORD = /^\s?(?:thousand|million|billion|trillion|bps|basis points|percent|pct|x|k|m|b)\b/i;
/** A stated cause: the data holds prices, never reasons. */
const CAUSE_CLAIM =
  /\b(?:because|due to|driven by|thanks to|caus\w+|as a result|result of|on the back of|amid|after|following|fuell?ed|sparked|triggered|owing to|on news|reasons?|in response)\b/i;
/** Advice, forecasts and superlatives the points cannot support. */
const ADVICE_OR_FORECAST =
  /\b(?:will|won't|going to|gonna|expect\w*|should|could|might|may|likely|predict\w*|forecast\w*|target\w*|buy\w*|sell\w*|hold\w*|bullish|bearish|recommend\w*|opportunit\w+|undervalued|overvalued|moon\w*|pump\w*|dump\w*|soon|tomorrow|next (?:hour|day|week|month|year)|upside|downside|breakout|support|resistance|all[- ]time|record|ath|ever)\b/i;
const UP_WORDS = /\b(?:up|rose|risen|rising|gain\w*|climb\w*|higher|rall\w+|surg\w+|jump\w*|increase\w*|green)\b/i;
const DOWN_WORDS = /\b(?:down|fell|fall\w*|drop\w*|declin\w+|lost|loss\w*|lower|slid\w*|slump\w*|decrease\w*|red)\b/i;

function sentenceIsGrounded(sentence: string, chart: ChartCardProps, read: ChartRead): { ok: boolean; marketFigure: boolean } {
  const fail = { ok: false, marketFigure: false };
  if (containsLiveClaim(sentence) || CAUSE_CLAIM.test(sentence) || ADVICE_OR_FORECAST.test(sentence)) return fail;
  // A direction word against the window's own change is a false statement around a true figure.
  // ("of the way up the range" is the read's own position phrase, not a direction.)
  const moves = sentence.replace(/\bof the way up\b/gi, " ");
  if (read.direction !== "down" && DOWN_WORDS.test(moves) && !UP_WORDS.test(moves)) return fail;
  if (read.direction !== "up" && UP_WORDS.test(moves) && !DOWN_WORDS.test(moves)) return fail;

  const moveWord = UP_WORDS.test(moves) || DOWN_WORDS.test(moves);
  let marketFigure = false;
  const timeframeCount = Number.parseInt(chart.timeframe, 10);
  for (const match of sentence.matchAll(NUMBER_TOKEN)) {
    const [whole, currency, digits, suffix] = match;
    const value = Number(digits.replace(/,/g, ""));
    const after = sentence.slice((match.index ?? 0) + whole.length);
    if (SCALE_WORD.test(after)) return fail;
    const before = sentence.slice(0, match.index ?? 0);
    // A digit inside a word, mint or path (`v2`, `Token-2022`) is not a figure the facts hold.
    if (/[\p{L}\p{N}_./]$/u.test(before)) return fail;
    if (currency) {
      if (currency.trim() !== "$" || suffix) return fail;
      if (!read.figures.some((f) => f.kind === "usd" && f.value === value)) return fail;
      marketFigure = true;
    } else if (suffix?.trim() === "%") {
      // A percentage keeps its meaning: beside a move word only the change or a distance from the
      // high or low; the position in the range only in a sentence about the range.
      const roles = read.figures.flatMap((f) => (f.kind === "pct" && f.value === value ? [f.role] : []));
      const fits = roles.some((role) =>
        role === "position"
          ? !moveWord && /\b(?:range|way|between|low|high)\b/i.test(sentence)
          : role === "change" || role === "distance" || !moveWord,
      );
      if (!fits) return fail;
      marketFigure = true;
    } else if (suffix) {
      // Letters glued to a number: only the chart's own timeframe ("24h", "7d").
      if (`${digits}${suffix}`.toLowerCase() !== chart.timeframe) return fail;
    } else if (value !== timeframeCount && !read.figures.some((f) => f.kind === "count" && f.value === value)) {
      return fail;
    }
  }
  return { ok: true, marketFigure };
}

const MAX_MODEL_SENTENCES = 3;
const MAX_MODEL_SENTENCE_CHARS = 280;

/**
 * The model's own sentences about a live chart, kept only when every number in them is one of the
 * read's figures (same value, same unit) and they state no cause, forecast, advice or "live"
 * claim. Null when nothing usable is left: the caller then shows the deterministic read. A saved
 * sample always gets the deterministic read, which says it is a sample.
 */
export function groundedModelRead(prose: string, chart: ChartCardProps, read: ChartRead): string | null {
  if (read.sample) return null;
  const sentences = prose
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[\p{Lu}“"'(])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const kept: string[] = [];
  let marketFigure = false;
  for (const sentence of sentences) {
    if (sentence.length > MAX_MODEL_SENTENCE_CHARS || !/[.!?]$/.test(sentence)) continue;
    // Only plain prose: no markup, links or code a sentence check cannot read.
    if (/[<>`*_#[\]{}|\\]|https?:/i.test(sentence)) continue;
    const verdict = sentenceIsGrounded(sentence, chart, read);
    if (!verdict.ok) continue;
    kept.push(sentence);
    marketFigure ||= verdict.marketFigure;
    if (kept.length === MAX_MODEL_SENTENCES) break;
  }
  // A read has to read the data: at least one price or percentage from the card.
  return marketFigure ? kept.join(" ") : null;
}
