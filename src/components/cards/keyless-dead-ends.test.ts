import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChartCardProps } from "@/contracts/cards";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import type { PoolScanCardProps } from "@/lib/ai/pool-scan-card";
import { ChartCard, isTimeframeUnavailableInSample } from "./ChartCard";
import { PoolScanCard, SAVED_DOSSIER_SAMPLE_MINT } from "./PoolScanCard";

const SAMPLE_ROW: PoolScanCardProps["rows"][number] = {
  pair: "ACR / SOL",
  dexName: "Raydium",
  poolAddress: "Pool111111111111111111111111111111111111111",
  tokenSymbol: "ACR",
  tokenMint: "381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump",
  poolCreatedAt: "2026-12-05T17:00:00.000Z",
  liquidityUsd: 120_000,
  volume24hUsd: 45_000,
  mintAuthority: "revoked",
  freezeAuthority: "revoked",
  top10HoldersPct: 18,
  holdersCount: 412,
  riskTag: "no_flags",
  flags: [],
  swapSymbol: null,
};

const BASE_SCAN: PoolScanCardProps = {
  title: "Newest Solana pools",
  mode: "new",
  network: "solana",
  checksUsed: "good_gt_score",
  dataFreshness: "saved_sample",
  asOf: "2026-12-05T18:30:00.000Z",
  rows: [SAMPLE_ROW],
  note: "Saved pool snapshot",
  attribution: "Data by CoinGecko API",
  computedDisclaimer: "App-computed — not a CoinGecko field.",
};

const BASE_CHART: ChartCardProps = {
  title: "Circle Internet Group (CRCL)",
  coinId: "circle-internet-group",
  symbol: "CRCL",
  timeframe: "30d",
  currentPriceUsd: 41.2,
  changePct: 2.5,
  points: [
    { ts: 1_760_000_000_000, price: 40.0 },
    { ts: 1_762_592_000_000, price: 41.2 },
  ],
  attribution: "Saved sample · Data by CoinGecko API",
};

describe("PoolScanCard keyless vs live inspect controls", () => {
  test("saved-sample rows with liveLookups=no_key disable Inspect and offer a labelled WIF shortcut", () => {
    const html = renderToStaticMarkup(
      createElement(PoolScanCard, {
        ...BASE_SCAN,
        liveLookups: "no_key",
        onInspectToken: () => {},
        onOpenScoutLog: () => {},
      }),
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain("Inspect · needs live CoinGecko data");
    expect(html).toContain("Inspect · needs live CoinGecko data (ACR token dossier)");
    expect(html).toContain("Only WIF (a different token, not these rows) has a saved sample dossier.");
    expect(html).toContain("Open saved WIF dossier sample (different token)");
    expect(html).toContain("Open scout log (saved sample)");
    // Disabled button keeps a 40px tap target class for mobile viewports.
    const inspectMatch = html.match(/<button[^>]*Inspect · needs live CoinGecko data \(ACR token dossier\)[^>]*>/);
    expect(inspectMatch?.[0]).toContain("min-h-10");
  });

  test("saved-sample row matching the saved WIF dossier mint keeps Inspect enabled even with no_key", () => {
    const wifRow = { ...SAMPLE_ROW, pair: "WIF / SOL", tokenSymbol: "WIF", tokenMint: SAVED_DOSSIER_SAMPLE_MINT };
    const html = renderToStaticMarkup(
      createElement(PoolScanCard, {
        ...BASE_SCAN,
        liveLookups: "no_key",
        rows: [wifRow],
        onInspectToken: () => {},
      }),
    );
    expect(html).toContain('aria-label="Inspect WIF token dossier"');
    expect(html).not.toContain("Inspect · needs live CoinGecko data");
  });

  test("saved-sample card on a keyed server (liveLookups=available) keeps Inspect enabled and omits the WIF shortcut", () => {
    const html = renderToStaticMarkup(
      createElement(PoolScanCard, {
        ...BASE_SCAN,
        liveLookups: "available",
        onInspectToken: () => {},
        onOpenScoutLog: () => {},
      }),
    );
    expect(html).toContain('aria-label="Inspect ACR token dossier"');
    expect(html).not.toContain("Inspect · needs live CoinGecko data");
    expect(html).not.toContain("Open saved WIF dossier sample");
    expect(html).not.toContain("Only WIF (a different token");
    expect(html).toContain("Open scout log (saved sample)");
  });

  test("saved-sample card with liveLookups absent (legacy/external cards) keeps Inspect enabled", () => {
    const html = renderToStaticMarkup(
      createElement(PoolScanCard, {
        ...BASE_SCAN,
        onInspectToken: () => {},
        onOpenScoutLog: () => {},
      }),
    );
    expect(html).toContain('aria-label="Inspect ACR token dossier"');
    expect(html).not.toContain("Inspect · needs live CoinGecko data");
    expect(html).not.toContain("Open saved WIF dossier sample");
    expect(html).not.toContain("Only WIF (a different token");
  });

  test("live scan card keeps row Inspect enabled and omits the saved WIF shortcut", () => {
    const html = renderToStaticMarkup(
      createElement(PoolScanCard, {
        ...BASE_SCAN,
        dataFreshness: "live",
        liveLookups: "available",
        onInspectToken: () => {},
        onOpenScoutLog: () => {},
      }),
    );
    expect(html).toContain('aria-label="Inspect ACR token dossier"');
    expect(html).not.toContain("Inspect · needs live CoinGecko data");
    expect(html).not.toContain("Open saved WIF dossier sample");
    expect(html).toContain(">Open scout log<");
    expect(html).not.toContain("Open scout log (saved sample)");
  });
});

describe("ChartCard 90d timeframe gating on saved RWA samples vs live/crypto", () => {
  test("isTimeframeUnavailableInSample disables 90d only for saved-sample RWA coins", () => {
    for (const asset of RWA_TRACKED_ASSETS) {
      expect(isTimeframeUnavailableInSample(asset.id, "90d", true)).toBe(true);
      expect(isTimeframeUnavailableInSample(asset.id, "30d", true)).toBe(false);
      expect(isTimeframeUnavailableInSample(asset.id, "7d", true)).toBe(false);
      expect(isTimeframeUnavailableInSample(asset.id, "24h", true)).toBe(false);
      expect(isTimeframeUnavailableInSample(asset.id, "90d", false)).toBe(false);
    }
    expect(isTimeframeUnavailableInSample("solana", "90d", true)).toBe(false);
    expect(isTimeframeUnavailableInSample("dogwifcoin", "90d", true)).toBe(false);
  });

  test("saved-sample RWA ChartCard disables the 90d tab with accessible label and 40px target", () => {
    const html = renderToStaticMarkup(createElement(ChartCard, BASE_CHART));
    const tab90d = html.match(/<button[^>]*90d — needs live CoinGecko data[^>]*>/);
    expect(tab90d).not.toBeNull();
    expect(tab90d?.[0]).toContain('disabled=""');
    expect(tab90d?.[0]).toContain("min-h-10");
    expect(tab90d?.[0]).toContain("min-w-10");
    expect(html).toContain("Saved RWA samples span 30d; 90d needs live CoinGecko data.");
  });

  test("live RWA ChartCard and saved-sample SOL ChartCard keep 90d enabled", () => {
    const liveRwaHtml = renderToStaticMarkup(
      createElement(ChartCard, { ...BASE_CHART, attribution: "Data by CoinGecko API" }),
    );
    expect(liveRwaHtml).not.toContain("90d — needs live CoinGecko data");
    expect(liveRwaHtml).not.toContain('disabled=""');

    const sampleSolHtml = renderToStaticMarkup(
      createElement(ChartCard, {
        ...BASE_CHART,
        title: "Solana (SOL)",
        coinId: "solana",
        symbol: "SOL",
      }),
    );
    expect(sampleSolHtml).not.toContain("90d — needs live CoinGecko data");
    expect(sampleSolHtml).not.toContain("Saved RWA samples span 30d");
  });
});
