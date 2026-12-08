import type { ChartCardProps } from "@/contracts/cards";
import rwaHourly from "@/lib/coingecko/sample-rwa-hourly.json";
import capturedCharts from "./sample-chart-series.json";

/**
 * Keyless chart sample: a recorded CoinGecko market_chart series per sample coin
 * (sample-chart-series.json, written by scripts/capture-chart-sample.ts). Without live data the
 * chart shows these recorded prices for the requested window, never a generated series.
 */

/**
 * Coins whose CoinGecko market_chart is recorded in sample-chart-series.json. The tokenized RWA
 * assets use the recorded hourly tokenized prices in sample-rwa-hourly.json instead.
 */
export const CAPTURED_CHART_COIN_IDS = [
  "solana",
  "bitcoin",
  "ethereum",
  "bonk",
  "jupiter-exchange-solana",
  "dogwifcoin",
  "usd-coin",
  "pyth-network",
  "jito-governance-token",
  "render-token",
] as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Keep hourly points for the last 7 days and one point per 6 hours before that; always keep the ends. */
export function thinRecordedSeries(prices: ReadonlyArray<[number, number]>): Array<[number, number]> {
  if (prices.length <= 2) return prices.map(([t, p]) => [t, p]);
  const end = prices[prices.length - 1][0];
  const kept: Array<[number, number]> = [];
  let lastKept = -Infinity;
  prices.forEach(([t, p], i) => {
    const step = end - t <= 7 * DAY_MS ? HOUR_MS : 6 * HOUR_MS;
    if (i === 0 || i === prices.length - 1 || t - lastKept >= step - 60_000) {
      kept.push([t, Number(p.toPrecision(8))]);
      lastKept = t;
    }
  });
  return kept;
}

const TIMEFRAME_DAYS: Record<ChartCardProps["timeframe"], number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 };

/**
 * The recorded points inside the window ending at the capture's last point, thinned to about 33
 * points like the live path. Null when the coin has no recorded series (or under two points).
 */
export function recordedWindow(
  series: ReadonlyArray<[number, number]> | undefined,
  timeframe: ChartCardProps["timeframe"],
): { points: ChartCardProps["points"]; currentPriceUsd: number; changePct: number } | null {
  if (!series || series.length < 2) return null;
  const end = series[series.length - 1][0];
  const inWindow = series.filter(([t]) => t >= end - TIMEFRAME_DAYS[timeframe] * DAY_MS);
  if (inWindow.length < 2) return null;
  const step = Math.max(1, Math.floor(inWindow.length / 32));
  const sampled = inWindow.filter((_, i, arr) => i === 0 || i === arr.length - 1 || i % step === 0);
  const first = sampled[0][1];
  const last = sampled[sampled.length - 1][1];
  return {
    points: sampled.map(([ts, price]) => ({ ts, price })),
    currentPriceUsd: last,
    // App-computed, as on the live path: first vs last recorded point of the window.
    changePct: first > 0 ? Number((((last - first) / first) * 100).toFixed(2)) : 0,
  };
}


const RWA_HOURLY = rwaHourly as unknown as Record<string, { tokenized_prices?: Array<[number, number]> }>;
const CAPTURED = capturedCharts.series as unknown as Record<string, Array<[number, number]>>;

/** The recorded price series behind a coin's keyless chart, or undefined when none was recorded. */
export function sampleChartSeries(coinId: string): ReadonlyArray<[number, number]> | undefined {
  return CAPTURED[coinId] ?? RWA_HOURLY[coinId]?.tokenized_prices;
}

/** The longest chart window the recorded series covers, up to the requested one. */
export function coveredTimeframe(
  series: ReadonlyArray<[number, number]>,
  requested: ChartCardProps["timeframe"],
): ChartCardProps["timeframe"] {
  const spanDays = (series[series.length - 1][0] - series[0][0]) / DAY_MS;
  const order: ChartCardProps["timeframe"][] = ["24h", "7d", "30d", "90d"];
  const fits = order.filter((tf) => TIMEFRAME_DAYS[tf] <= spanDays + 0.5);
  if (fits.includes(requested)) return requested;
  return fits[fits.length - 1] ?? "24h";
}

/** No live chart and no recorded series for this coin: say so, with no figure. */
export function chartUnavailableReply(symbol: string): string {
  return `No live CoinGecko chart for ${symbol} right now and no recorded series to show instead, so no chart or price is shown.`;
}
