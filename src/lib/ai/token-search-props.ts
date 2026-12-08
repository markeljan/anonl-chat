import "server-only";

import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { TOKEN_DOSSIER_SAMPLE } from "@/lib/coingecko/token-dossier-sample";
import { DOSSIER_BUSY } from "@/lib/coingecko/token-dossier";
import { searchSolanaTokens, type SolanaTokenSearchOptions } from "@/lib/coingecko/token-search";
import { POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import {
  TOKEN_SEARCH_IDENTITY_NOTE,
  TOKEN_SEARCH_RANKING_RULE,
  TOKEN_SEARCH_UNTRUSTED_TEXT,
  TokenSearchCardPropsSchema,
  tokenSearchNoMatchMessage,
  tokenSearchUnavailableMessage,
  tokenSearchUpstreamFailedMessage,
  type TokenSearchLookup,
} from "./token-search-card";

/**
 * Candidates for a name or ticker, or a card-free reason. Never a dossier: the caller picks a
 * mint. Throws InvalidTokenSearchQueryError for a query with fewer than two letters or digits.
 */
export async function lookupTokenSearchForAnswer(rawQuery: string, opts: SolanaTokenSearchOptions = {}): Promise<TokenSearchLookup> {
  const result = await searchSolanaTokens(rawQuery, opts);
  const attribution = COINGECKO_ATTRIBUTION.sourceLabel;
  switch (result.kind) {
    case "unavailable":
      return {
        found: false,
        reason: "live_unavailable",
        query: result.query,
        message:
          result.cause === "upstream"
            ? tokenSearchUpstreamFailedMessage(result.query, result.rateLimited)
            : tokenSearchUnavailableMessage(TOKEN_DOSSIER_SAMPLE.mint, TOKEN_DOSSIER_SAMPLE.symbol),
        sampleMint: TOKEN_DOSSIER_SAMPLE.mint,
        sampleSymbol: TOKEN_DOSSIER_SAMPLE.symbol,
        attribution,
        upstreamFailed: result.cause === "upstream",
      };
    case "busy":
      return {
        found: false,
        reason: "busy",
        query: result.query,
        message: `${DOSSIER_BUSY}. Try again in ${result.retryAfterSeconds} seconds`,
        retryAfterSeconds: result.retryAfterSeconds,
        attribution,
      };
    case "no_match":
      return { found: false, reason: "no_match", query: result.query, message: tokenSearchNoMatchMessage(result.query), attribution };
    case "ok": {
      const shared = Math.max(...result.candidates.map((c) => c.sameTickerCount));
      const unbacked = result.candidates.filter((c) => c.liquidityUnbacked).length;
      const note = [
        `Live CoinGecko search results for "${result.query}" on Solana.`,
        shared > 1 ? `${shared} different tokens in these search results use the same ticker.` : null,
        unbacked > 0 ? `${unbacked === 1 ? "1 token is" : `${unbacked} tokens are`} marked: stated liquidity with almost no 24h trading behind it.` : null,
        "Not investment advice.",
      ]
        .filter(Boolean)
        .join(" ");
      return {
        found: true,
        props: TokenSearchCardPropsSchema.parse({
          title: `Token search · ${result.query}`,
          network: "solana",
          query: result.query,
          dataFreshness: "live",
          asOf: result.asOf,
          candidates: result.candidates,
          totalCandidates: result.total,
          identityNote: TOKEN_SEARCH_IDENTITY_NOTE,
          rankingRule: TOKEN_SEARCH_RANKING_RULE,
          untrustedText: { fields: [...TOKEN_SEARCH_UNTRUSTED_TEXT.fields], note: TOKEN_SEARCH_UNTRUSTED_TEXT.note },
          note,
          attribution,
          computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
        }),
      };
    }
  }
}
