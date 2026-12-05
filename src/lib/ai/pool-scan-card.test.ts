import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PoolScanCard, formatPoolAge } from "@/components/cards/PoolScanCard";
import type { PoolScanCardProps, PoolScanRow } from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";

const baseRow: PoolScanRow = {
  pair: "BONK / SOL", dexName: "Raydium", poolAddress: null, tokenSymbol: "BONK",
  tokenMint: SWAP_ASSETS.BONK.mint, poolCreatedAt: "2026-12-05T09:00:00Z",
  liquidityUsd: 84_210, volume24hUsd: 412_890, mintAuthority: "revoked", freezeAuthority: "active",
  top10HoldersPct: 31.4, holdersCount: 100, riskTag: "caution", flags: ["Freeze authority not revoked"], swapSymbol: "BONK",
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
  expect(html).toContain("Not revoked");
  expect(html).toContain("31.4%");
  expect(html).toContain("age 3h");
  expect(html).toContain("Build BONK Blink");
});

test("hides the swap button when the mint is not on the verified Blink path", () => {
  const copycat = { ...baseRow, tokenMint: "TestMintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
  const html = renderToStaticMarkup(createElement(PoolScanCard, { ...card([copycat, { ...baseRow, swapSymbol: null }]), onBuildBlink: () => {} }));
  expect(html).not.toContain("Blink</button>");
});

test("labels a saved sample as not live", () => {
  const html = renderToStaticMarkup(createElement(PoolScanCard, card([baseRow], "saved_sample")));
  expect(html).toContain("Saved sample · not live");
});

test("formats pool age relative to the scan time", () => {
  expect(formatPoolAge("2026-12-05T11:30:00Z", "2026-12-05T12:00:00Z")).toBe("30m");
  expect(formatPoolAge("2026-12-01T12:00:00Z", "2026-12-05T12:00:00Z")).toBe("4d");
  expect(formatPoolAge("2022-12-25T00:00:00Z", "2026-12-04T20:00:00Z")).toBe("3y");
  expect(formatPoolAge(null, "2026-12-05T12:00:00Z")).toBe("—");
});
