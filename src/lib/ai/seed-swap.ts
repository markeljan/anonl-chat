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

/** The server's budget for one seed quote across every Jupiter host (see `fetchSeedSwapQuote`). */
export const SEED_QUOTE_SERVER_BUDGET_MS = 2_500;

/**
 * How long the browser waits for GET /api/quote/seed before keeping the sample. Longer than the
 * server's 2.5 s Jupiter budget, so a quote the server gets late in its budget still arrives
 * after network time instead of being thrown away; short enough that a stalled request ends.
 */
export const SEED_QUOTE_CLIENT_TIMEOUT_MS = 4_000;

/**
 * Ask the server for the seed quote. Resolves to the JSON body, or null on an error status, a
 * network failure, the caller's abort, or no answer within `timeoutMs`. Never rejects.
 *
 * The timeout uses a plain AbortController and setTimeout rather than AbortSignal.any or
 * AbortSignal.timeout, which older browsers (Safari before 17.4) lack.
 */
export async function requestSeedQuote(
  feeBps: number,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = SEED_QUOTE_CLIENT_TIMEOUT_MS,
): Promise<unknown> {
  if (signal.aborted) return null;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const res = await fetchImpl(`/api/quote/seed?feeBps=${feeBps}`, { signal: controller.signal, cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
