import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER } from "@/lib/ai/pool-scan-card";
import {
  DOSSIER_UNTRUSTED_TEXT,
  HOLDERS_TRADERS_COMPUTED_NOTE,
  TokenDossierCardPropsSchema,
  type TokenDossierCardProps,
} from "@/lib/ai/token-dossier-card";
import {
  TOKEN_SEARCH_IDENTITY_NOTE,
  TOKEN_SEARCH_RANKING_RULE,
  TOKEN_SEARCH_UNTRUSTED_TEXT,
  TokenSearchCardPropsSchema,
  type TokenSearchCardProps,
} from "@/lib/ai/token-search-card";
import { TokenDossierCard } from "./TokenDossierCard";
import { TokenSearchCard } from "./TokenSearchCard";

const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const POPCAT_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

const LIVE_SEARCH_PROPS: TokenSearchCardProps = TokenSearchCardPropsSchema.parse({
  title: "Token search · popcat",
  network: "solana",
  query: "popcat",
  dataFreshness: "live",
  asOf: "2026-12-08T05:00:00Z",
  candidates: [
    {
      mint: POPCAT_MINT,
      symbol: "POPCAT",
      name: "Popcat",
      coingeckoCoinId: "popcat",
      poolAddress: "FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo",
      poolName: "POPCAT / SOL",
      dexId: "raydium",
      liquidityUsd: 1_963_009,
      volume24hUsd: 820_000,
      poolCreatedAt: "2023-12-12T22:00:11Z",
      poolsInResults: 17,
      liquidityUnbacked: false,
      sameTickerCount: 3,
    },
  ],
  totalCandidates: 5,
  identityNote: TOKEN_SEARCH_IDENTITY_NOTE,
  rankingRule: TOKEN_SEARCH_RANKING_RULE,
  untrustedText: { fields: [...TOKEN_SEARCH_UNTRUSTED_TEXT.fields], note: TOKEN_SEARCH_UNTRUSTED_TEXT.note },
  note: "3 different tokens in these search results use the same ticker.",
  attribution: "Data by CoinGecko API",
  computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
});

const LIVE_DOSSIER_PROPS: TokenDossierCardProps = TokenDossierCardPropsSchema.parse({
  title: "Token dossier · WIF",
  network: "solana",
  requestedMint: WIF_MINT,
  mint: WIF_MINT,
  symbol: "WIF",
  name: "dogwifhat",
  dataFreshness: "live",
  asOf: "2026-12-08T05:00:00Z",
  pool: {
    address: "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKbdvxPmACc7f",
    name: "WIF / SOL",
    dexName: "Raydium",
    createdAt: "2023-11-20T00:00:00Z",
    priceUsd: 0.124,
    liquidityUsd: 4_200_000,
    volume24hUsd: 950_000,
    fdvUsd: 124_000_000,
    priceChange24hPct: 2.5,
  },
  candleTimeframe: "1h",
  candles: [
    { t: 1796702400, o: 0.12, h: 0.126, l: 0.119, c: 0.124, v: 40_000 },
    { t: 1796706000, o: 0.124, h: 0.128, l: 0.122, c: 0.125, v: 55_000 },
  ],
  trades: [
    { side: "buy", volumeUsd: 1200, priceUsd: 0.124, timestamp: "2026-12-08T04:58:00Z", txHash: "tx1" },
  ],
  mintAuthority: "revoked",
  freezeAuthority: "revoked",
  top10HoldersPct: 24.5,
  holdersCount: 195_000,
  gtScore: 91,
  gtScoreStatus: "meets_floor",
  gtScoreNote: null,
  socials: { websites: [], twitterHandle: null, telegramHandle: null, discordUrl: null },
  riskTag: "no_flags",
  flags: [],
  flagChecks: POOL_FLAG_CHECKS,
  missing: [],
  poolPick: { skipped: 0, rule: "Deepest backed pool" },
  holdersTraders: {
    holders: [
      {
        rank: 1,
        address: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1",
        label: "Raydium Authority V4",
        sharePct: 6.25,
        valueUsd: 7_750_000,
        realizedPnlUsd: null,
        unrealizedPnlUsd: null,
      },
    ],
    holdersUpdatedAt: "2026-12-08T04:55:00Z",
    traders: [
      {
        address: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
        label: null,
        realizedPnlUsd: 42_500,
        unrealizedPnlUsd: null,
        tokenBalance: 1000,
        buyCount: 4,
        sellCount: 2,
      },
    ],
    holdersTrend: [
      { t: "2026-12-07T05:00:00Z", count: 194_000 },
      { t: "2026-12-08T05:00:00Z", count: 195_000 },
    ],
    status: { holders: "ok", topTraders: "ok", holdersChart: "ok" },
    computed: { holderChangePct: 0.52, holderChangeWindowMinutes: 1440, note: HOLDERS_TRADERS_COMPUTED_NOTE },
  },
  partial: false,
  untrustedText: { fields: [...DOSSIER_UNTRUSTED_TEXT.fields], note: DOSSIER_UNTRUSTED_TEXT.note },
  swapSymbol: "WIF",
  note: "Live CoinGecko onchain dossier.",
  attribution: "Data by CoinGecko API",
  computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
});

// Tailwind slate-500 (#62748e) against dark CardShell (bg-slate-950/95, #030719) is 4.20:1
// and against inner panels (bg-slate-900/60, #0a1124) is 3.94:1 — both fail WCAG 2.1 AA (4.5:1).
describe("live token cards meet WCAG AA text contrast on dark card surfaces", () => {
  test("TokenSearchCard renders no low-contrast slate-500 text", () => {
    const html = renderToStaticMarkup(createElement(TokenSearchCard, { ...LIVE_SEARCH_PROPS, onInspectToken: () => {} }));
    expect(html).not.toMatch(/\btext-slate-500\b/);
  });

  test("TokenDossierCard (including candles, trades, and live holders/traders) renders no low-contrast slate-500 text", () => {
    const html = renderToStaticMarkup(createElement(TokenDossierCard, LIVE_DOSSIER_PROPS));
    expect(html).toContain("Holders and traders");
    expect(html).toContain("Top holders");
    expect(html).toContain("Top traders");
    expect(html).not.toMatch(/\btext-slate-500\b/);
  });
});
