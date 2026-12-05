import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import { markBlinkOutput, readBlinkOutput } from "./blink-quote";
import { SWAP_ASSETS } from "./swap-assets";

/**
 * The Blink swap card seeded at the bottom of #solana-trenches, the first card a visitor sees.
 * It starts as a labelled saved sample and is replaced by a live Jupiter quote from
 * GET /api/quote/seed when one is obtainable (see `useSeedLiveQuote`).
 */
export const SEED_SWAP_CARD_ID = "blink-sol-usdc-live";
export const SEED_SWAP_AMOUNT = 0.5;
/** The seeded card's fee: 200 bps, or 180 with a referral (10% invitee discount). */
export const SEED_SWAP_FEE_BPS = [180, 200] as const;

export function isSeedFeeBps(value: number): value is (typeof SEED_SWAP_FEE_BPS)[number] {
  return (SEED_SWAP_FEE_BPS as readonly number[]).includes(value);
}

/** The saved-sample amount for the seeded card: SOL's saved price, net of the fee. Labelled as a sample. */
export function seedSampleEstimate(feeBps: number): string {
  const out = SEED_SWAP_AMOUNT * SWAP_ASSETS.SOL.fallbackUsd * (1 - feeBps / 10_000);
  return markBlinkOutput(`${out.toFixed(2)} USDC`, "sample");
}

/** Only the untouched seeded SOL→USDC sample card asks for a live quote. */
export function wantsSeedLiveQuote(
  card: Pick<BlinkSwapCardProps, "cardId" | "inputMint" | "outputMint" | "suggestedAmount" | "estimatedOutUi" | "outputSymbol" | "feeBps">,
): boolean {
  return (
    card.cardId === SEED_SWAP_CARD_ID &&
    card.inputMint === WRAPPED_SOL_MINT &&
    card.outputMint === USDC_SOLANA_MINT &&
    card.suggestedAmount === SEED_SWAP_AMOUNT &&
    isSeedFeeBps(card.feeBps) &&
    readBlinkOutput(card).origin === "sample"
  );
}

export interface SeedQuoteResponse {
  live: boolean;
  estimatedOutUi?: string;
  priceImpactPct?: number;
}

/** Accept a response only if it really is a live Jupiter quote for this card (the pill logic decides). */
export function acceptSeedQuote(
  card: Pick<BlinkSwapCardProps, "suggestedAmount" | "outputSymbol">,
  body: unknown,
): { estimatedOutUi: string; priceImpactPct: number } | null {
  if (!body || typeof body !== "object") return null;
  const { live, estimatedOutUi, priceImpactPct } = body as SeedQuoteResponse;
  if (live !== true || typeof estimatedOutUi !== "string" || estimatedOutUi.length > 120) return null;
  if (readBlinkOutput({ ...card, estimatedOutUi }).origin !== "jupiter_live") return null;
  const impact = typeof priceImpactPct === "number" && priceImpactPct >= 0 && priceImpactPct <= 1 ? priceImpactPct : 0;
  return { estimatedOutUi, priceImpactPct: impact };
}

/** The browser stops waiting for GET /api/quote/seed after this long; the card keeps its sample. */
export const SEED_QUOTE_CLIENT_TIMEOUT_MS = 2_500;

/**
 * Ask the server for the seed quote. Resolves to the JSON body, or null on an error status, a
 * network failure, the caller's abort, or no answer within `timeoutMs`. Never rejects.
 */
export async function requestSeedQuote(
  feeBps: number,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = SEED_QUOTE_CLIENT_TIMEOUT_MS,
): Promise<unknown> {
  try {
    const res = await fetchImpl(`/api/quote/seed?feeBps=${feeBps}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      cache: "no-store",
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
