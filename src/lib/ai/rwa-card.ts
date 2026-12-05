import type { RwaBreakdownCardProps } from "@/contracts/cards";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";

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
