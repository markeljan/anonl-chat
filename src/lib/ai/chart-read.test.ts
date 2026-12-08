/**
 * The market read: the words a chart reply carries, computed only from the ChartCard's own props.
 * Covers a rising, a falling and a flat series, the saved-sample wording, that every number in the
 * text is derived from the card's props, the "why" phrasing, and the check that decides which of a
 * model's own sentences may be shown.
 */
import { describe, expect, test } from "bun:test";
import type { ChartCardProps } from "@/contracts/cards";
import { formatUsd } from "@/components/cards/CardChrome";
import { CHART_LIVE_ATTRIBUTION, CHART_SAMPLE_ATTRIBUTION } from "./sample-labels";
import {
  APP_COMPUTED_DISCLAIMER,
  chartMarketRead,
  chartReadBrief,
  formatReadUsd,
  groundedModelRead,
  isWhyAsk,
} from "./chart-read";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 7, 0, 0, 0);

function chart(prices: number[], over: Partial<ChartCardProps> = {}): ChartCardProps {
  const first = prices[0];
  const last = prices[prices.length - 1];
  return {
    title: "Solana (SOL)",
    symbol: "SOL",
    coinId: "solana",
    timeframe: "24h",
    currentPriceUsd: last,
    changePct: Number((((last - first) / first) * 100).toFixed(2)),
    points: prices.map((price, i) => ({ ts: T0 + i * HOUR, price })),
    attribution: CHART_LIVE_ATTRIBUTION,
    ...over,
  };
}

/** 24 flat hours at 100, then +10 in the last four. */
const RISING = chart([...Array<number>(21).fill(100), 102.5, 105, 107.5, 110]);
/** −10 in the first three hours, then flat. */
const FALLING = chart([100, 96, 93, 90, ...Array<number>(21).fill(90)]);
/** Down on the window, with the low in the middle and a partial rebound. */
const REBOUND = chart([100, 99, 97, 94, 92, 90, 88, 86, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 95, 96, 96, 97, 97, 97]);
/** A stablecoin-like window: the high is 0.3% above the low. */
const FLAT = chart([1, 1.001, 0.999, 1.0005, 1.002, 1.0001, 0.9995, 1.0002]);

/**
 * Every figure the read may hold, derived here from the props alone (not from `read.figures`):
 * price, change, low, high, position, the flat threshold, and for the observation the distance of
 * the last point from the high and low and the whole hours or days between any point and either end.
 */
function derivedFigures(props: ChartCardProps): Set<string> {
  const prices = props.points.map((p) => p.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const last = props.points[props.points.length - 1];
  const first = props.points[0];
  const allowed = new Set<string>([
    formatUsd(props.currentPriceUsd),
    `${Math.abs(props.changePct).toFixed(2)}%`,
    formatUsd(low),
    formatUsd(high),
    `${Math.round(((last.price - low) / (high - low)) * 100)}%`,
    `${(((high - low) / low) * 100).toFixed(2)}%`,
    `${(((last.price - low) / low) * 100).toFixed(2)}%`,
    `${(((high - last.price) / high) * 100).toFixed(2)}%`,
    "1%",
  ]);
  for (const p of props.points) {
    for (const ms of [last.ts - p.ts, p.ts - first.ts]) {
      const hours = Math.round(ms / HOUR);
      allowed.add(String(hours));
      allowed.add(String(Math.round(hours / 24)));
    }
  }
  return allowed;
}

/** Each number in the text with its `$` or `%`, after the title and the timeframe token are taken out. */
function numbersIn(text: string, props: ChartCardProps): string[] {
  return text.replace(props.title, "").replaceAll(props.timeframe, "").match(/\$?\d[\d,]*(?:\.\d+)?%?/g) ?? [];
}

function expectAllNumbersDerived(props: ChartCardProps, text: string) {
  const allowed = derivedFigures(props);
  const numbers = numbersIn(text, props);
  expect(numbers.length).toBeGreaterThan(3);
  for (const number of numbers) expect(allowed.has(number) ? "derived" : `not derived: ${number}`).toBe("derived");
}

describe("the deterministic read", () => {
  test("rising: price, change over the window, low and high, position, and where the move came", () => {
    const read = chartMarketRead(RISING);
    expect(read.direction).toBe("up");
    expect(read.sample).toBe(false);
    expect(read.text).toBe(
      "Solana (SOL) is at $110.00, up 10.00% over the initial 24h chart window (CoinGecko market history). " +
        "The window's low is $100.00 and its high $110.00; the price is 100% of the way up that range. " +
        "More than half of that move came in the window's last 2 hours. " +
        "Change, range and timing: App-computed — not a CoinGecko field.",
    );
  });

  test("falling: the same shape with the fall and where it came", () => {
    const read = chartMarketRead(FALLING);
    expect(read.direction).toBe("down");
    expect(read.text).toBe(
      "Solana (SOL) is at $90.00, down 10.00% over the initial 24h chart window (CoinGecko market history). " +
        "The window's low is $90.00 and its high $100.00; the price is 0% of the way up that range. " +
        "More than half of that move came in the window's first 2 hours. " +
        "Change, range and timing: App-computed — not a CoinGecko field.",
    );
  });

  test("falling with a rebound: how far above the low, and when the low was set", () => {
    const read = chartMarketRead(REBOUND);
    expect(read.facts).toBe(
      "Solana (SOL) is at $97.00, down 3.00% over the initial 24h chart window (CoinGecko market history). " +
        "The window's low is $85.00 and its high $100.00; the price is 80% of the way up that range. " +
        "It is 14.12% above that low, set 16 hours before the window's end.",
    );
  });

  test("flat: says so, with the width of the range", () => {
    const read = chartMarketRead(FLAT);
    expect(read.facts).toContain("Flat: the whole range is 0.30% wide, under 1%.");
    expect(read.facts).toContain("up 0.02% over the initial 24h chart window");
  });

  test("an unchanged window and a single-price window still read plainly", () => {
    expect(chartMarketRead(chart([5, 6, 4, 5])).facts).toContain("unchanged (0.00%)");
    expect(chartMarketRead(chart([5, 5, 5])).facts).toContain("Every point in the window is at the same price.");
    // Fewer than two points: price and change only, no invented range.
    const one = chartMarketRead(chart([5], { changePct: 0 }));
    expect(one.facts).toBe("Solana (SOL) is at $5.00, unchanged (0.00%) over the initial 24h chart window (CoinGecko market history).");
  });

  test("the read is two to four sentences plus the app-computed line, which is the exact AGENTS.md text", () => {
    for (const props of [RISING, FALLING, REBOUND, FLAT]) {
      const read = chartMarketRead(props);
      const sentences = read.facts.split(/(?<=[.])\s+(?=[A-Z])/);
      expect(sentences.length).toBeGreaterThanOrEqual(2);
      expect(sentences.length).toBeLessThanOrEqual(4);
      expect(read.text.endsWith(APP_COMPUTED_DISCLAIMER)).toBe(true);
      expect(APP_COMPUTED_DISCLAIMER).toBe("App-computed — not a CoinGecko field.");
    }
  });

  test.each([
    ["rising", RISING],
    ["falling", FALLING],
    ["rebound", REBOUND],
    ["flat", FLAT],
    ["sub-cent prices", chart([0.000001679, 0.0000021, 0.000002211, 0.0000019, 0.000001954], { title: "Bonk (BONK)", symbol: "BONK", coinId: "bonk" })],
    ["a 90d window in days", chart([120, 118, 110, 100, 90, 70, 62, 60], { timeframe: "90d", points: [120, 118, 110, 100, 90, 70, 62, 60].map((price, i) => ({ ts: T0 + i * 12 * 24 * HOUR, price })) })],
    ["saved sample", chart([62, 61.5, 60, 59.99, 60.79], { attribution: CHART_SAMPLE_ATTRIBUTION })],
  ] as Array<[string, ChartCardProps]>)("%s: every number in the text is a value derived from the card's props", (_name, props) => {
    const read = chartMarketRead(props);
    expectAllNumbersDerived(props, read.text);
    // …and each is listed in `figures`, which is what the model-prose check allows.
    for (const number of numbersIn(read.text, props)) {
      const value = Number(number.replace(/[$,%]/g, ""));
      expect(read.figures.some((f) => f.value === value)).toBe(true);
    }
  });

  test("prices are written as the card writes them", () => {
    for (const value of [110, 59.99, 1234.5, 0.1227, 0.999, 0.9999, 0.004321, 73.64]) {
      expect(formatReadUsd(value)).toBe(formatUsd(value));
    }
    // Sub-cent prices keep four significant digits and never use exponent notation.
    expect(formatReadUsd(0.000001954)).toBe("$0.000001954");
    expect(formatReadUsd(0.00000001234)).toBe("$0.00000001234");
  });
});

describe("a saved sample", () => {
  const SAMPLE = chart([62, 61.5, 60, 59.99, 60.79], { attribution: CHART_SAMPLE_ATTRIBUTION });

  test("says it is a saved sample, not live, and speaks of a recorded window", () => {
    const read = chartMarketRead(SAMPLE, { why: true, headlines: [{ title: "Solana jumps", source: "CoinDesk" }] });
    expect(read.sample).toBe(true);
    expect(read.text.startsWith("The initial chart for Solana (SOL) uses a saved sample, not live data: its recorded 24h window ends at $60.79, down 1.95% from its start.")).toBe(true);
    expect(read.text).toContain("The recorded window's low is $59.99 and its high $62.00; it ends 40% of the way up that range.");
    expect(read.text).toContain("Why the price moved is not in this data: the app shows recorded prices, not causes.");
    expect(read.text.endsWith(APP_COMPUTED_DISCLAIMER)).toBe(true);
  });

  test("carries no present-tense or today language, no CoinGecko-live credit and no headline", () => {
    const read = chartMarketRead(SAMPLE, { why: true, headlines: [{ title: "Solana jumps", source: "CoinDesk" }] });
    expect(read.text).not.toMatch(/\b(today|now|currently|is at|right now|this (?:hour|morning|week)|live(?! data))\b/i);
    expect(read.text).not.toContain("CoinGecko market history");
    expect(read.text).not.toContain("Solana jumps");
    expect(read.text).not.toContain("headlines");
  });
});

describe('a "why is it moving" question', () => {
  test("isWhyAsk: questions about causes, not plain price asks", () => {
    for (const ask of ["why is sol moving today", "Why is SOL down this week?", "what's driving btc", "what is behind the wif move", "how come bonk dumped", "what happened to jup"]) {
      expect(isWhyAsk(ask)).toBe(true);
    }
    for (const ask of ["how is bonk doing this week", "should I buy WIF", "sol price", "/chart SOL"]) {
      expect(isWhyAsk(ask)).toBe(false);
    }
  });

  const CAUSAL = /\b(because|due to|driven by|thanks to|caused by|as a result|on the back of|amid|after|following|sparked|triggered)\b/i;

  test("says what the data shows and that the app does not know causes; never asserts one", () => {
    for (const props of [RISING, FALLING, REBOUND, FLAT]) {
      const read = chartMarketRead(props, { why: true });
      expect(read.why).toBe("Why it moved is not in this data: the app shows prices, not causes.");
      expect(read.text).toContain(read.why);
      expect(read.text).not.toMatch(CAUSAL);
    }
    // Not asked: no why sentence at all, and the read stays one paragraph.
    expect(chartMarketRead(RISING).why).toBe("");
    expect(chartMarketRead(RISING).text).not.toContain("\n");
  });

  test("at most two headlines, each on its own line with source and age, named as context and not as the cause", () => {
    const now = Date.UTC(2026, 11, 8, 12);
    const headlines = [
      { title: "Solana ETF decision delayed", source: "CoinDesk", postedAt: now - 3 * 3_600_000 },
      { title: "Validators ship client update", source: "The Block" },
      { title: "A third story", source: "Decrypt", postedAt: now },
    ];
    const read = chartMarketRead(FALLING, { why: true, headlines, now });
    expect(read.why).toBe("Why it moved is not in this data: the app shows prices, not causes.");
    // A label line, then title, source and age; a headline without a known time shows no age.
    expect(read.headlines).toBe(
      "Recent CoinGecko headlines for this coin (context, not the cause):\n" +
        "“Solana ETF decision delayed” · CoinDesk · 3h ago\n" +
        "“Validators ship client update” · The Block",
    );
    // Short paragraphs: facts, the why sentence, the headline lines, the disclaimer.
    expect(read.text).toBe([read.facts, read.why, read.headlines, read.disclaimer].join("\n\n"));
    expect(read.text).not.toContain("A third story");
    // Outside the headlines' own words, nothing causal is said.
    expect(read.text.replace(/“[^”]*”/g, "")).not.toMatch(CAUSAL);
    // Headlines are never offered without the why question.
    expect(chartMarketRead(FALLING, { headlines }).text).not.toContain("CoinDesk");
  });
});

describe("the shape of a why read", () => {
  const now = Date.UTC(2026, 11, 8, 12);
  const at = (msAgo: number) => chartMarketRead(RISING, { why: true, now, headlines: [{ title: "T", source: "S", postedAt: now - msAgo }] }).headlines.split("\n")[1];

  test("headline age: just now, minutes, hours, days; never negative", () => {
    expect(at(20_000)).toBe("“T” · S · just now");
    expect(at(-5 * 60_000)).toBe("“T” · S · just now");
    expect(at(40 * 60_000)).toBe("“T” · S · 40 min ago");
    expect(at(5 * 3_600_000)).toBe("“T” · S · 5h ago");
    expect(at(47 * 3_600_000)).toBe("“T” · S · 47h ago");
    expect(at(72 * 3_600_000)).toBe("“T” · S · 3d ago");
  });

  test("at most four prose sentences, and no number in the prose outside the read's figures", () => {
    for (const props of [RISING, FALLING, REBOUND, FLAT]) {
      const headlines = [{ title: "Token jumps 77.7% to $9,999", source: "CoinDesk", postedAt: now - 7 * 3_600_000 }];
      const read = chartMarketRead(props, { why: true, headlines, now });
      const paragraphs = read.text.split("\n\n");
      expect(paragraphs).toEqual([read.facts, read.why, read.headlines, read.disclaimer]);
      expect(`${read.facts} ${read.why}`.split(/(?<=[.!?])\s+(?=\p{Lu})/u).length).toBeLessThanOrEqual(4);
      // Prose only: the headline lines are CoinGecko news rows (title, source, age), not chart figures.
      const allowed = new Set([...read.figures.map((f) => f.text.replace(/[$,%]/g, "")), String(Number.parseInt(props.timeframe, 10))]);
      const numbers = `${read.facts} ${read.why} ${read.disclaimer}`.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
      expect(numbers.length).toBeGreaterThan(0);
      for (const n of numbers) expect(allowed.has(n.replace(/,/g, ""))).toBe(true);
      // The headline's own digits never leak into the prose paragraphs.
      expect(`${read.facts} ${read.why} ${read.disclaimer}`).not.toMatch(/77\.7|9,999/);
    }
  });
});

describe("the model's own sentences are shown only when every figure is the card's", () => {
  const read = chartMarketRead(REBOUND);
  const keep = (prose: string) => groundedModelRead(prose, REBOUND, read);

  test("sentences that use the read's figures, in any wording, are kept", () => {
    // "after" can introduce a cause, so a sentence with it is refused.
    expect(keep("SOL sits at $97.00 after a soft day, off 3.00% on the window.")).toBeNull();
    const noLive = "SOL is at $97.00, a 3.00% slide on the 24h window. It bottomed at $85.00 about 16 hours before the end of the window and sits 80% of the way up the range.";
    expect(keep(noLive)).toBe(noLive);
  });

  test.each([
    ["an invented price", "SOL is at $97.00 and was $142.50 last month."],
    ["a rounded price", "SOL is at $96, down 3.00%."],
    ["an invented percentage", "SOL is at $97.00, down 12.4% on the window."],
    ["a figure with a scale word", "SOL is at $97.00 million in volume."],
    ["a multiple", "SOL is at $97.00 and could 10x."],
    ["a bare count the facts do not hold", "SOL is at $97.00, the low came 5 hours before the end."],
    ["another currency", "SOL is at €97.00, down 3.00%."],
    ["a figure in a word or path", "SOL is at $97.00 on Token-2022 rails."],
    ["a stated cause", "SOL is down 3.00% because whales sold."],
    ["a soft cause", "SOL is down 3.00% amid ETF outflows."],
    ["a forecast", "SOL is at $97.00 and will recover."],
    ["advice", "SOL is at $97.00, a good level to buy."],
    ["a live claim", "SOL is trading live at $97.00."],
    ["the wrong direction", "SOL is up 3.00% on the window."],
    ["a card percentage used for something else", "SOL is down 80% on the window."],
    ["a superlative", "SOL is at $97.00, near its all-time high."],
    ["markup", "SOL is at **$97.00**, down 3.00%."],
  ])("%s is not shown", (_name, prose) => {
    expect(keep(prose)).toBeNull();
  });

  test("a bad sentence is dropped and a good one beside it is kept", () => {
    expect(keep("SOL is at $97.00, down 3.00% on the window. It fell because whales sold $5,000,000.")).toBe(
      "SOL is at $97.00, down 3.00% on the window.",
    );
  });

  test("prose with no price or percentage from the card is not a read", () => {
    expect(keep("Here is the SOL chart you asked for.")).toBeNull();
    expect(keep("")).toBeNull();
  });

  test("the same value written with fewer decimals is the same figure", () => {
    expect(keep("SOL is at $97, down 3% on the window.")).toBe("SOL is at $97, down 3% on the window.");
  });

  test("at most three sentences are kept", () => {
    const four = "SOL is at $97.00. The low is $85.00. The high is $100.00. It is down 3.00%.";
    expect(keep(four)).toBe("SOL is at $97.00. The low is $85.00. The high is $100.00.");
  });

  test("a saved sample never takes model sentences: its read is the server's, which says it is a sample", () => {
    const sample = chart([62, 61.5, 60, 59.99, 60.79], { attribution: CHART_SAMPLE_ATTRIBUTION });
    expect(groundedModelRead("SOL ends at $60.79, down 1.95%.", sample, chartMarketRead(sample))).toBeNull();
  });

  test("the brief hands the model the read's facts and the rules its sentences are checked by", () => {
    const brief = chartReadBrief(REBOUND, read);
    expect(brief).toContain(read.facts);
    expect(brief).toContain('symbolOrCoinId "SOL" and timeframe "24h"');
    expect(brief).toContain("use no other number");
    expect(brief).toContain("no cause, no forecast and no advice");
  });
});
