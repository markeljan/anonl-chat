import type { RwaBreakdownCardProps } from "@/contracts/cards";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";

const SAVED_SAMPLE_ATTRIBUTION = "Data by CoinGecko API · saved sample";

/** Card props cannot carry dataFreshness (frozen contract); infer live from attribution. */
export function isLiveRwaAttribution(attribution: string): boolean {
  const lower = attribution.toLowerCase();
  return !lower.includes("saved sample") && !lower.includes("partly saved");
}

/** Mint-availability copy. The word "live" is reserved for dataFreshness === live. */
export function rwaSolanaMintAvailabilityCopy(count: number, attribution: string): string {
  if (isLiveRwaAttribution(attribution)) return `${count} live on Solana`;
  return `${count} with a Solana mint`;
}

/** Desk prose for an RWA card. Saved-sample attribution is named in the first sentence. */
export function rwaBreakdownSummary(props: RwaBreakdownCardProps): string {
  const priceLabel = props.priceUsd != null ? `$${props.priceUsd.toFixed(2)}` : "N/A";
  const core = `Loaded tokenized RWA telemetry for ${props.name} (${props.symbol}) at ${priceLabel} across ${props.issuerCount} issuers (${rwaSolanaMintAvailabilityCopy(props.solanaIssuerCount, props.attribution)}), including app-computed NYSE regular vs off-hours attribution.`;
  if (isLiveRwaAttribution(props.attribution)) return core;
  return `Saved sample, not live data. ${core}`;
}

/**
 * Client-safe RWA card fixtures matching `src/lib/coingecko/sample-fallback.ts`
 * `RWA_SAMPLE_PRESETS` (issuer counts, Solana mint flags, names, caps).
 */
export const SAMPLE_RWA_CARDS = {
  "circle-internet-group": {
    assetId: "circle-internet-group",
    name: "Circle",
    symbol: "CRCL",
    priceUsd: 142.85,
    change24hPct: 6.41,
    totalMarketCapUsd: 78_500_000,
    issuerCount: 3,
    solanaIssuerCount: 1,
    topIssuers: [
      { issuer: "Backed Finance (xStocks)", symbol: "CRCLX", marketCapUsd: 42_855_000, hasSolanaMint: true },
      { issuer: "Ondo Finance", symbol: "CRCLON", marketCapUsd: 29_445_000, hasSolanaMint: false },
      { issuer: "Dinari", symbol: "CRCLX", marketCapUsd: 6_200_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 1.42,
    nyseOffHoursPct: 2.43,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  nvidia: {
    assetId: "nvidia",
    name: "NVIDIA",
    symbol: "NVDA",
    priceUsd: 138.4,
    change24hPct: 3.18,
    totalMarketCapUsd: 112_400_000,
    issuerCount: 2,
    solanaIssuerCount: 1,
    topIssuers: [
      { issuer: "Backed Finance (xStocks)", symbol: "NVDAX", marketCapUsd: 68_200_000, hasSolanaMint: true },
      { issuer: "Ondo Finance", symbol: "NVDAON", marketCapUsd: 44_200_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 1.15,
    nyseOffHoursPct: 1.26,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  tesla: {
    assetId: "tesla",
    name: "Tesla",
    symbol: "TSLA",
    priceUsd: 356.2,
    change24hPct: 4.82,
    totalMarketCapUsd: 64_100_000,
    issuerCount: 2,
    solanaIssuerCount: 1,
    topIssuers: [
      { issuer: "Backed Finance (xStocks)", symbol: "TSLAX", marketCapUsd: 41_600_000, hasSolanaMint: true },
      { issuer: "Ondo Finance", symbol: "TSLAON", marketCapUsd: 22_500_000, hasSolanaMint: false },
    ],
    nyseRegularPct: -1.64,
    nyseOffHoursPct: 0.46,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  "spdr-s-p-500-etf-trust": {
    assetId: "spdr-s-p-500-etf-trust",
    name: "S&P 500",
    symbol: "SPY",
    priceUsd: 604.15,
    change24hPct: 0.72,
    totalMarketCapUsd: 92_800_000,
    issuerCount: 2,
    solanaIssuerCount: 1,
    topIssuers: [
      { issuer: "Backed Finance (xStocks)", symbol: "SPYX", marketCapUsd: 54_800_000, hasSolanaMint: true },
      { issuer: "Ondo Finance", symbol: "SPYON", marketCapUsd: 38_000_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.51,
    nyseOffHoursPct: 0.21,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  "invesco-qqq-etf": {
    assetId: "invesco-qqq-etf",
    name: "Nasdaq 100",
    symbol: "QQQ",
    priceUsd: 521.9,
    change24hPct: 1.15,
    totalMarketCapUsd: 48_600_000,
    issuerCount: 2,
    solanaIssuerCount: 1,
    topIssuers: [
      { issuer: "Backed Finance (xStocks)", symbol: "QQQX", marketCapUsd: 31_200_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "QQQD", marketCapUsd: 17_400_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.68,
    nyseOffHoursPct: 0.47,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  gold: {
    assetId: "gold",
    name: "Gold",
    symbol: "XAU",
    priceUsd: 2648.5,
    change24hPct: 0.48,
    totalMarketCapUsd: 1_410_000_000,
    issuerCount: 2,
    solanaIssuerCount: 0,
    topIssuers: [
      { issuer: "Tether", symbol: "XAUT", marketCapUsd: 785_000_000, hasSolanaMint: false },
      { issuer: "Paxos", symbol: "PAXG", marketCapUsd: 625_000_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.19,
    nyseOffHoursPct: 0.25,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
};

/** Preserve missing prices and session returns as gaps when switching between assets. */
export function rwaSnapshotCard(data: RwaAnalyticsSnapshot): RwaBreakdownCardProps {
  return {
    assetId: data.assetId,
    name: data.name,
    symbol: data.symbol,
    priceUsd: data.priceUsd,
    change24hPct: data.change24hPct,
    totalMarketCapUsd: data.totalMarketCapUsd,
    issuerCount: data.issuerCount,
    solanaIssuerCount: data.solTokens.length,
    topIssuers: [...data.tokens]
      .sort((a, b) => b.marketCapUsd - a.marketCapUsd)
      .slice(0, 5)
      .map((token) => ({
        issuer: token.issuer,
        symbol: token.symbol,
        marketCapUsd: token.marketCapUsd,
        hasSolanaMint: Boolean(token.solanaMint),
      })),
    nyseRegularPct: data.nyseSplit?.regularSessionReturnPct ?? null,
    nyseOffHoursPct: data.nyseSplit?.offHoursReturnPct ?? null,
    attribution: data.dataFreshness === "live"
      ? "Data by CoinGecko API"
      : data.dataFreshness === "partly_saved"
        ? "Data by CoinGecko API · partly saved"
        : "Data by CoinGecko API · saved sample",
  };
}
