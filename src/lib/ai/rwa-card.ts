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
    name: "Circle Internet Group",
    symbol: "CRCL",
    priceUsd: 41.029,
    change24hPct: -9.0693,
    totalMarketCapUsd: 260468491,
    issuerCount: 11,
    solanaIssuerCount: 4,
    topIssuers: [
      {
        issuer: "BTech Holdings Limited",
        symbol: "CRCLB",
        marketCapUsd: 103722561,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "CRCLX",
        marketCapUsd: 85572844,
        hasSolanaMint: true,
      },
      {
        issuer: "Ondo Finance",
        symbol: "CRCLON",
        marketCapUsd: 55932860,
        hasSolanaMint: true,
      },
      {
        issuer: "Robinhood Assets (Jersey) Limited",
        symbol: "CRCL",
        marketCapUsd: 7213308,
        hasSolanaMint: false,
      },
      {
        issuer: "Reality",
        symbol: "RCRCL",
        marketCapUsd: 6584041,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "WCRCLX",
        marketCapUsd: 1237629,
        hasSolanaMint: false,
      },
      {
        issuer: "Coinbase",
        symbol: "CRCLC",
        marketCapUsd: 161461,
        hasSolanaMint: false,
      },
      {
        issuer: "Securitize",
        symbol: "CRCL",
        marketCapUsd: 27714,
        hasSolanaMint: true,
      },
      {
        issuer: "Dinari",
        symbol: "CRCL",
        marketCapUsd: 13529,
        hasSolanaMint: false,
      },
      {
        issuer: "Anchored Capital Ltd (BVI)",
        symbol: "ACRCL",
        marketCapUsd: 534,
        hasSolanaMint: false,
      },
      {
        issuer: "Stove Finance",
        symbol: "CRCLS",
        marketCapUsd: 489,
        hasSolanaMint: false,
      },
      {
        issuer: "Backpack Securities",
        symbol: "CRCL",
        marketCapUsd: 0,
        hasSolanaMint: true,
      },
    ],
    nyseRegularPct: -21.8823,
    nyseOffHoursPct: -21.6504,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  nvidia: {
    assetId: "nvidia",
    name: "Nvidia",
    symbol: "NVDA",
    priceUsd: 132.749,
    change24hPct: -4.0712,
    totalMarketCapUsd: 358787316,
    issuerCount: 13,
    solanaIssuerCount: 4,
    topIssuers: [
      {
        issuer: "BTech Holdings Limited",
        symbol: "NVDAB",
        marketCapUsd: 152248842,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "NVDAX",
        marketCapUsd: 119938769,
        hasSolanaMint: true,
      },
      {
        issuer: "Ondo Finance",
        symbol: "NVDAON",
        marketCapUsd: 31590323,
        hasSolanaMint: true,
      },
      {
        issuer: "Robinhood Assets (Jersey) Limited",
        symbol: "NVDA",
        marketCapUsd: 18360389,
        hasSolanaMint: false,
      },
      {
        issuer: "Reality",
        symbol: "RNVDA",
        marketCapUsd: 14373746,
        hasSolanaMint: false,
      },
      {
        issuer: "Coinbase",
        symbol: "NVDAC",
        marketCapUsd: 10611746,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "WNVDAX",
        marketCapUsd: 3987630,
        hasSolanaMint: false,
      },
      {
        issuer: "Backpack Securities",
        symbol: "NVDA",
        marketCapUsd: 2671401,
        hasSolanaMint: true,
      },
      {
        issuer: "EQX SPC Ltd.",
        symbol: "EQNVDA",
        marketCapUsd: 2653998,
        hasSolanaMint: false,
      },
      {
        issuer: "Dinari",
        symbol: "NVDA",
        marketCapUsd: 2213638,
        hasSolanaMint: false,
      },
      {
        issuer: "Securitize",
        symbol: "NVDA",
        marketCapUsd: 29289,
        hasSolanaMint: true,
      },
      {
        issuer: "ST0x",
        symbol: "WTNVDA",
        marketCapUsd: 8284,
        hasSolanaMint: false,
      },
      {
        issuer: "Anchored Capital Ltd (BVI)",
        symbol: "ANVDA",
        marketCapUsd: 8256,
        hasSolanaMint: false,
      },
      {
        issuer: "Stove Finance",
        symbol: "NVDAS",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
    ],
    nyseRegularPct: -18.4274,
    nyseOffHoursPct: -12.565,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  tesla: {
    assetId: "tesla",
    name: "Tesla",
    symbol: "TSLA",
    priceUsd: 406.1706,
    change24hPct: -1.4434,
    totalMarketCapUsd: 124584159,
    issuerCount: 12,
    solanaIssuerCount: 4,
    topIssuers: [
      {
        issuer: "xStocks",
        symbol: "TSLAX",
        marketCapUsd: 67027008,
        hasSolanaMint: true,
      },
      {
        issuer: "Ondo Finance",
        symbol: "TSLAON",
        marketCapUsd: 22409942,
        hasSolanaMint: true,
      },
      {
        issuer: "BTech Holdings Limited",
        symbol: "TSLAB",
        marketCapUsd: 16198762,
        hasSolanaMint: false,
      },
      {
        issuer: "EQX SPC Ltd.",
        symbol: "EQTSLA",
        marketCapUsd: 5250341,
        hasSolanaMint: false,
      },
      {
        issuer: "Robinhood Assets (Jersey) Limited",
        symbol: "TSLA",
        marketCapUsd: 4144675,
        hasSolanaMint: false,
      },
      {
        issuer: "Reality",
        symbol: "RTSLA",
        marketCapUsd: 3273731,
        hasSolanaMint: false,
      },
      {
        issuer: "Coinbase",
        symbol: "TSLAC",
        marketCapUsd: 2482069,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "WTSLAX",
        marketCapUsd: 1900805,
        hasSolanaMint: false,
      },
      {
        issuer: "Backpack Securities",
        symbol: "TSLA",
        marketCapUsd: 1167228,
        hasSolanaMint: true,
      },
      {
        issuer: "Dinari",
        symbol: "TSLA",
        marketCapUsd: 671838,
        hasSolanaMint: false,
      },
      {
        issuer: "Securitize",
        symbol: "TSLA",
        marketCapUsd: 54616,
        hasSolanaMint: true,
      },
      {
        issuer: "Anchored Capital Ltd (BVI)",
        symbol: "ATSLA",
        marketCapUsd: 11593,
        hasSolanaMint: false,
      },
      {
        issuer: "Stove Finance",
        symbol: "TSLAS",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
    ],
    nyseRegularPct: 13.8314,
    nyseOffHoursPct: 4.0542,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  "spdr-s-p-500-etf-trust": {
    assetId: "spdr-s-p-500-etf-trust",
    name: "SPDR S&P 500 ETF Trust",
    symbol: "SPY",
    priceUsd: 725.0323,
    change24hPct: -0.8988,
    totalMarketCapUsd: 199614643,
    issuerCount: 9,
    solanaIssuerCount: 3,
    topIssuers: [
      {
        issuer: "xStocks",
        symbol: "SPYX",
        marketCapUsd: 82158947,
        hasSolanaMint: true,
      },
      {
        issuer: "Ondo Finance",
        symbol: "SPYON",
        marketCapUsd: 49889628,
        hasSolanaMint: true,
      },
      {
        issuer: "BTech Holdings Limited",
        symbol: "SPYB",
        marketCapUsd: 25924087,
        hasSolanaMint: false,
      },
      {
        issuer: "Robinhood Assets (Jersey) Limited",
        symbol: "SPY",
        marketCapUsd: 19202395,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "WSPYX",
        marketCapUsd: 10316229,
        hasSolanaMint: false,
      },
      {
        issuer: "Reality",
        symbol: "RSPY",
        marketCapUsd: 6460358,
        hasSolanaMint: false,
      },
      {
        issuer: "EQX SPC Ltd.",
        symbol: "EQSPY",
        marketCapUsd: 5071013,
        hasSolanaMint: false,
      },
      {
        issuer: "Backpack Securities",
        symbol: "SPY",
        marketCapUsd: 354265,
        hasSolanaMint: true,
      },
      {
        issuer: "Dinari",
        symbol: "SPY",
        marketCapUsd: 315649,
        hasSolanaMint: false,
      },
      {
        issuer: "Anchored Capital Ltd (BVI)",
        symbol: "ASPY",
        marketCapUsd: 479,
        hasSolanaMint: false,
      },
    ],
    nyseRegularPct: -3.941,
    nyseOffHoursPct: 1.5109,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  "invesco-qqq-etf": {
    assetId: "invesco-qqq-etf",
    name: "Invesco QQQ ETF",
    symbol: "QQQ",
    priceUsd: 649.7401,
    change24hPct: -1.3206,
    totalMarketCapUsd: 152495627,
    issuerCount: 9,
    solanaIssuerCount: 3,
    topIssuers: [
      {
        issuer: "xStocks",
        symbol: "QQQX",
        marketCapUsd: 80003175,
        hasSolanaMint: true,
      },
      {
        issuer: "Ondo Finance",
        symbol: "QQQON",
        marketCapUsd: 38646238,
        hasSolanaMint: true,
      },
      {
        issuer: "Reality",
        symbol: "RQQQ",
        marketCapUsd: 14391865,
        hasSolanaMint: false,
      },
      {
        issuer: "Robinhood Assets (Jersey) Limited",
        symbol: "QQQ",
        marketCapUsd: 9088067,
        hasSolanaMint: false,
      },
      {
        issuer: "xStocks",
        symbol: "WQQQX",
        marketCapUsd: 8382157,
        hasSolanaMint: false,
      },
      {
        issuer: "BTech Holdings Limited",
        symbol: "QQQB",
        marketCapUsd: 1209224,
        hasSolanaMint: false,
      },
      {
        issuer: "Backpack Securities",
        symbol: "QQQ",
        marketCapUsd: 672565,
        hasSolanaMint: true,
      },
      {
        issuer: "Dinari",
        symbol: "QQQ",
        marketCapUsd: 124163,
        hasSolanaMint: false,
      },
      {
        issuer: "Anchored Capital Ltd (BVI)",
        symbol: "AQQQ",
        marketCapUsd: 10791,
        hasSolanaMint: false,
      },
      {
        issuer: "EQX SPC Ltd.",
        symbol: "EQQQQ",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
    ],
    nyseRegularPct: -2.8101,
    nyseOffHoursPct: 1.6712,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
  gold: {
    assetId: "gold",
    name: "Gold",
    symbol: "XAU",
    priceUsd: 3750.1372,
    change24hPct: 0.0423,
    totalMarketCapUsd: 5395022481,
    issuerCount: 15,
    solanaIssuerCount: 6,
    topIssuers: [
      {
        issuer: "Tether",
        symbol: "XAUT",
        marketCapUsd: 3032895261,
        hasSolanaMint: false,
      },
      {
        issuer: "Paxos Global",
        symbol: "PAXG",
        marketCapUsd: 1677801692,
        hasSolanaMint: true,
      },
      {
        issuer: "Kinesis Money",
        symbol: "KAU",
        marketCapUsd: 326029968,
        hasSolanaMint: false,
      },
      {
        issuer: "Tether",
        symbol: "XAUT0",
        marketCapUsd: 106615280,
        hasSolanaMint: true,
      },
      {
        issuer: "Goldfish",
        symbol: "GGBR",
        marketCapUsd: 76438823,
        hasSolanaMint: false,
      },
      {
        issuer: "Pleasing Market",
        symbol: "PGOLD",
        marketCapUsd: 72725989,
        hasSolanaMint: false,
      },
      {
        issuer: "Matrixdock",
        symbol: "XAUM",
        marketCapUsd: 65640403,
        hasSolanaMint: true,
      },
      {
        issuer: "Streamex",
        symbol: "GLDY",
        marketCapUsd: 11657687,
        hasSolanaMint: false,
      },
      {
        issuer: "MKS PAMP",
        symbol: "DGLD",
        marketCapUsd: 10745209,
        hasSolanaMint: true,
      },
      {
        issuer: "VNX",
        symbol: "VNXAU",
        marketCapUsd: 5251798,
        hasSolanaMint: true,
      },
      {
        issuer: "Midas Labs",
        symbol: "XGZ",
        marketCapUsd: 4704609,
        hasSolanaMint: false,
      },
      {
        issuer: "ComTech",
        symbol: "CGO",
        marketCapUsd: 2919846,
        hasSolanaMint: false,
      },
      {
        issuer: "Unitas",
        symbol: "XGLD",
        marketCapUsd: 1621718,
        hasSolanaMint: false,
      },
      {
        issuer: "Token Teknoloji",
        symbol: "GRAMG",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
      {
        issuer: "Japaul",
        symbol: "JPGC",
        marketCapUsd: 0,
        hasSolanaMint: true,
      },
      {
        issuer: "STRATO, Inc.",
        symbol: "GOLDST",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
      {
        issuer: "Token Teknoloji",
        symbol: "ONSG",
        marketCapUsd: 0,
        hasSolanaMint: false,
      },
    ],
    nyseRegularPct: -4.8958,
    nyseOffHoursPct: -3.7922,
    attribution: SAVED_SAMPLE_ATTRIBUTION,
  },
};

/**
 * Identity of the snapshot the card should display. A parent hydrate with a new
 * price or attribution changes this; a visitor clicking NVDA/TSLA tabs does not
 * (those writes stay in the card's own state).
 */
export function rwaCardSnapshotKey(
  card: Pick<
    RwaBreakdownCardProps,
    "assetId" | "priceUsd" | "totalMarketCapUsd" | "change24hPct" | "attribution"
  >,
): string {
  return `${card.assetId}:${card.priceUsd}:${card.totalMarketCapUsd}:${card.change24hPct}:${card.attribution}`;
}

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
