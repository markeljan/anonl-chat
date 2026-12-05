import type { RwaIssuerToken } from "@/contracts/coingecko";

const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Real Solana mint. Rejects empty values and the retired Demo111 placeholders. */
export function isExecutableSolanaMint(mint: string): boolean {
  return SOLANA_MINT_RE.test(mint) && !mint.includes("Demo111");
}

/**
 * Highest live market-cap Solana issuer mint. Fail closed on a missing/zero cap
 * or a tie for first so the alphabetically first mint is never labelled top-ranked.
 */
export function pickTopSolanaIssuerToken(
  tokens: readonly RwaIssuerToken[],
): RwaIssuerToken | null {
  const sol = tokens.filter(
    (token) => token.solanaMint && isExecutableSolanaMint(token.solanaMint),
  );
  if (sol.length === 0) return null;
  const sorted = [...sol].sort((a, b) => {
    if (b.marketCapUsd !== a.marketCapUsd) return b.marketCapUsd - a.marketCapUsd;
    return a.id.localeCompare(b.id);
  });
  const top = sorted[0];
  if (!top || !Number.isFinite(top.marketCapUsd) || top.marketCapUsd <= 0) return null;
  const runnerUp = sorted[1];
  if (runnerUp && runnerUp.marketCapUsd === top.marketCapUsd) return null;
  return top;
}
