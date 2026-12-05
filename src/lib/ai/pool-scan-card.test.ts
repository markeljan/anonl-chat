import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PoolScanCard, formatPoolAge } from "@/components/cards/PoolScanCard";
import type { PoolScanCardProps, PoolScanRow } from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";

const baseRow: PoolScanRow = {
  pair: "BONK / SOL", dexName: "Raydium", poolAddress: null, tokenSymbol: "BONK",
  tokenMint: SWAP_ASSETS.BONK.mint, poolCreatedAt: "2026-12-05T09:00:00Z",
  liquidityUsd: 84_210, volume24hUsd: 412_890, mintAuthority: "revoked", freezeAuthority: "unknown",
  top10HoldersPct: 31.4, holdersCount: 1250, riskTag: "caution", flags: ["Freeze authority not reported revoked"], swapSymbol: "BONK",
};

const card = (rows: PoolScanRow[], dataFreshness: PoolScanCardProps["dataFreshness"] = "live"): PoolScanCardProps => ({
  title: "Newest Solana pools", mode: "new", network: "solana", checksUsed: "good_gt_score", dataFreshness,
  asOf: "2026-12-05T12:00:00.000Z", rows, note: "Not investment advice.",
  attribution: dataFreshness === "saved_sample" ? "Data by CoinGecko API · saved sample" : "Data by CoinGecko API",
  computedDisclaimer: "App-computed — not a CoinGecko field.",
});

test("renders safety facts, CoinGecko attribution link and the app-computed disclaimer", () => {
  const html = renderToStaticMarkup(createElement(PoolScanCard, { ...card([baseRow]), onBuildBlink: () => {} }));
  expect(html).toContain("Data by CoinGecko API");
  expect(html).toContain('href="https://www.coingecko.com"');
  expect(html).toContain("App-computed — not a CoinGecko field.");
  expect(html).toContain("Revoked");
  expect(html).toContain("Not reported");
  expect(html).toContain("31.4%");
  expect(html).toContain("1,250");
  // The per-row tag disclaimer is visible text (not only a tooltip), starting with the asterisk.
  expect(html).toContain("* Risk tags: App-computed — not a CoinGecko field.");
  expect(html).toContain("under 100 holders");
  expect(html).toContain("age 3h");
  expect(html).toContain("Build BONK Blink");
});

test("hides the swap button when the mint is not on the verified Blink path", () => {
  const copycat = { ...baseRow, tokenMint: "TestMintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
  const html = renderToStaticMarkup(createElement(PoolScanCard, { ...card([copycat, { ...baseRow, swapSymbol: null }]), onBuildBlink: () => {} }));
  expect(html).not.toContain("Blink</button>");
});

test("a zero-flag row is neutral and factual, not an endorsement", () => {
  const html = renderToStaticMarkup(createElement(PoolScanCard, card([{ ...baseRow, freezeAuthority: "revoked", riskTag: "no_flags", flags: [] }])));
  expect(html).toContain("0 of 6 flags*");
  expect(html).not.toContain("Fewer red flags");
  expect(html).not.toContain("lucide-shield-check");
  expect(html).not.toMatch(/border-emerald-400\/40 bg-emerald-500\/10 text-emerald-200[^"]*"[^>]*title="App-computed/);
  expect(html).toContain("Zero flags is not a safety rating");
});

test("the live subtitle wraps instead of truncating at narrow widths", () => {
  const html = renderToStaticMarkup(createElement(PoolScanCard, card([baseRow])));
  expect(html).toMatch(/<p class="mt-0\.5 text-xs text-slate-300 break-words">CoinGecko onchain · checks=good_gt_score · as of/);
});

test("missing live amounts read n/a, never $0", () => {
  const html = renderToStaticMarkup(createElement(PoolScanCard, card([{ ...baseRow, liquidityUsd: null, volume24hUsd: null }])));
  expect(html).toContain("n/a");
  expect(html).not.toContain("$0");
});

test("labels a recorded saved sample as not live and shows its capture time and figures", () => {
  const html = renderToStaticMarkup(
    createElement(PoolScanCard, {
      ...card([baseRow], "saved_sample"),
      asOf: "2026-12-05T18:30:30Z",
      title: "Solana pools · saved sample",
    }),
  );
  expect(html).toContain("Saved sample · not live");
  expect(html).toContain("Saved scan capture from 2026-12-05 18:30 UTC");
  expect(html).toContain("$84.2K");
  expect(html).toContain("1 of 6 flags");
  expect(html).not.toContain("Newest Solana pools");
});

test("missing amounts on a saved sample still read sample, never $0", () => {
  const html = renderToStaticMarkup(
    createElement(PoolScanCard, {
      ...card([{ ...baseRow, liquidityUsd: null, volume24hUsd: null, poolCreatedAt: null }], "saved_sample"),
      asOf: "2026-12-05T18:30:30Z",
    }),
  );
  expect(html).toContain(">sample<");
  expect(html).toContain("age: sample");
  expect(html).not.toContain("$0");
});

test("formats pool age relative to the scan time", () => {
  expect(formatPoolAge("2026-12-05T11:30:00Z", "2026-12-05T12:00:00Z")).toBe("30m");
  expect(formatPoolAge("2026-12-01T12:00:00Z", "2026-12-05T12:00:00Z")).toBe("4d");
  expect(formatPoolAge("2022-12-25T00:00:00Z", "2026-12-04T20:00:00Z")).toBe("3y");
  expect(formatPoolAge(null, "2026-12-05T12:00:00Z")).toBe("—");
});
