/**
 * Single source of truth for the flagship $ANONL Token-2022 mint.
 *
 * Client- and server-safe (no `server-only`): it holds only public on-chain facts.
 * The mint is live on Solana mainnet, but it has no liquidity pool yet, so the app
 * must never quote, price, or route a swap into or out of $ANONL.
 */

/** Live Solana mainnet Token-2022 mint (6 decimals, 1,000,000,000 supply). */
export const ANONL_MAINNET_MINT = "CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i";
export const ANONL_DECIMALS = 6;

/** Flip only once a real on-chain pool exists and quotes can be sourced from it. */
export const ANONL_HAS_LIQUIDITY_POOL = false;

export const ANONL_NO_LIQUIDITY_MESSAGE =
  "$ANONL has no liquidity pool yet, so there is no swap or quote for it. Daily x402 credits come from holding it.";

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Resolves the $ANONL mint: `ANONL_TOKEN_MINT` (server), then
 * `NEXT_PUBLIC_CT_REWARD_MINT` (client and server), then the mainnet default.
 * Invalid values are ignored rather than trusted.
 */
export function resolveAnonlMint(): string {
  const candidates = [
    typeof process !== "undefined" ? process.env.ANONL_TOKEN_MINT : undefined,
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_CT_REWARD_MINT : undefined,
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && BASE58_ADDRESS.test(trimmed)) return trimmed;
  }
  return ANONL_MAINNET_MINT;
}

const ANONL_LEGACY_PLACEHOLDER_MINTS = new Set([
  "AnonLToken2022ConfidentialMint11111111111111",
  "AnOnLToken2022Confidential11111111111111111",
  "AnonLToken2022Mint11111111111111111111111",
]);

export function isAnonlMint(mint: string | null | undefined): boolean {
  if (!mint) return false;
  return mint === ANONL_MAINNET_MINT || mint === resolveAnonlMint() || ANONL_LEGACY_PLACEHOLDER_MINTS.has(mint);
}

export function isAnonlSymbol(symbol: string | null | undefined): boolean {
  return (symbol ?? "").replace(/^\$/, "").toUpperCase() === "ANONL";
}

/** True when a swap touches $ANONL while it still has no pool. */
export function isAnonlSwapWithoutLiquidity(pair: {
  inputMint?: string | null;
  outputMint?: string | null;
  inputSymbol?: string | null;
  outputSymbol?: string | null;
}): boolean {
  if (ANONL_HAS_LIQUIDITY_POOL) return false;
  return (
    isAnonlMint(pair.inputMint) ||
    isAnonlMint(pair.outputMint) ||
    isAnonlSymbol(pair.inputSymbol) ||
    isAnonlSymbol(pair.outputSymbol)
  );
}

/** Thrown by swap builders so no flow can fabricate an $ANONL quote. */
export class AnonlNoLiquidityError extends RangeError {
  constructor() {
    super(ANONL_NO_LIQUIDITY_MESSAGE);
    this.name = "AnonlNoLiquidityError";
  }
}
