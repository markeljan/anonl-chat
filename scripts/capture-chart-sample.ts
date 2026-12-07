#!/usr/bin/env bun
/**
 * Record the keyless chart sample (src/lib/ai/sample-chart-series.json) from real CoinGecko data.
 *
 * Point a running local server that has a CoinGecko key at the grounding audit's recording proxy
 * (COINGECKO_PRO_BASE_URL=http://127.0.0.1:<record-port>/api/v3), then:
 *   bun --no-env-file scripts/capture-chart-sample.ts --base http://127.0.0.1:3651 --record-port 3652
 * It asks the app for each sample crypto coin's 90-day chart and saves the recorded CoinGecko
 * `coins/{id}/market_chart` prices, thinned (hourly for the last 7 days, 6-hourly before). The key
 * stays in the server; this script never sees or prints it. Coins already in the file are kept as
 * recorded; pass --all to record every coin again.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { startRecorder } from "./grounding/recorder";
import { CAPTURED_CHART_COIN_IDS, thinRecordedSeries } from "@/lib/ai/sample-chart";

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const base = (arg("--base") ?? "").replace(/\/+$/, "");
const recordPort = Number(arg("--record-port"));
const out = arg("--out") ?? "src/lib/ai/sample-chart-series.json";
if (!/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(base) || !recordPort) {
  console.error("usage: --base http://127.0.0.1:<port> --record-port <port> [--out <file>]");
  process.exit(2);
}

const previous = existsSync(out) && !args.includes("--all")
  ? (JSON.parse(readFileSync(out, "utf8")) as { capturedAt?: Record<string, string> | string; series: Record<string, Array<[number, number]>> })
  : null;
const series: Record<string, Array<[number, number]>> = { ...(previous?.series ?? {}) };
const capturedAt: Record<string, string> =
  typeof previous?.capturedAt === "object" ? { ...previous.capturedAt } : {};
for (const [id, s] of Object.entries(series)) capturedAt[id] ??= new Date(s[s.length - 1][0]).toISOString();
const recorder = await startRecorder(recordPort);
try {
  for (const coinId of CAPTURED_CHART_COIN_IDS) {
    if (series[coinId]) continue;
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(`${base}/api/chart?coinId=${coinId}&timeframe=90d`);
      if (res.status === 429) {
        const wait = Number(res.headers.get("retry-after") ?? "30");
        console.log(`${coinId}: rate limited, waiting ${wait}s`);
        await Bun.sleep((wait + 1) * 1000);
        continue;
      }
      const body = (await res.json()) as { attribution?: string };
      const recorded = recorder.records.findLast((r) => r.path.startsWith(`/coins/${coinId}/market_chart`) && r.status === 200);
      const prices = (recorded?.body as { prices?: Array<[number, number]> } | null)?.prices;
      if ((!prices || prices.length < 2) && body.attribution && !/saved sample/i.test(body.attribution)) {
        // Served from the app's 60-second cache, so nothing went upstream: wait it out and ask again.
        console.log(`${coinId}: served from the app cache, waiting 61s`);
        await Bun.sleep(61_000);
        continue;
      }
      if (!prices || prices.length < 2) throw new Error(`${coinId}: no recorded market_chart (${res.status} ${body.attribution ?? ""})`);
      series[coinId] = thinRecordedSeries(prices);
      capturedAt[coinId] = new Date(prices[prices.length - 1][0]).toISOString();
      console.log(`${coinId}: ${prices.length} points recorded, ${series[coinId].length} kept`);
      break;
    }
    if (!series[coinId]) throw new Error(`${coinId}: gave up after rate limits`);
  }
  writeFileSync(out, `${JSON.stringify({ source: "CoinGecko /coins/{id}/market_chart?vs_currency=usd&days=90", capturedAt, series })}\n`);
  console.log(`wrote ${out} (${Object.keys(series).length} coins)`);
} finally {
  await recorder.close();
}
