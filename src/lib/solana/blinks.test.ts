import { afterEach, describe, expect, mock, test } from "bun:test";
import { ACTIONS_CORS_HEADERS } from "@solana/actions";
import { DEFAULT_FEE_CONFIG, type BlinkCardRecord } from "@/contracts/rewards";
import { SOLANA_MAINNET_CHAIN_ID, USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));
const { GET, OPTIONS } = await import("@/app/api/actions/swap/route");
const { blinkStore, describeSwap } = await import("./blinks");
const { buildJupiterSwap } = await import("./jupiter");

const actualJupiterKey = process.env.JUPITER_API_KEY;
afterEach(() => {
  if (actualJupiterKey === undefined) delete process.env.JUPITER_API_KEY;
  else process.env.JUPITER_API_KEY = actualJupiterKey;
});

describe("Solana Actions", () => {
  test("returns standard CORS, chain and version headers on metadata and preflight", async () => {
    const metadata = await GET(new Request("https://anonl.test/api/actions/swap"));
    const preflight = OPTIONS();
    expect(metadata.status).toBe(200);
    expect(preflight.status).toBe(204);
    for (const response of [metadata, preflight]) {
      expect(response.headers.get("x-action-version")).toBe("2.2.1");
      expect(response.headers.get("x-blockchain-ids")).toBe(SOLANA_MAINNET_CHAIN_ID);
      expect(response.headers.get("access-control-allow-origin")).toBe(ACTIONS_CORS_HEADERS["Access-Control-Allow-Origin"]);
    }
    expect(await metadata.json()).toMatchObject({ type: "action", title: "Swap SOL for USDC" });
  });

  test("persists dynamic cards with attribution", async () => {
    const card: BlinkCardRecord = {
      cardId: "alpha-test", room: "alpha-desks", inputMint: WRAPPED_SOL_MINT, outputMint: USDC_SOLANA_MINT,
      inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmounts: [0.25], creatorAnonId: "tester", creatorHandle: "anon#1234",
      feeBps: 200, protocolBps: 100, creatorBps: 50, alphaBps: 50, contextSources: [{
        authorAnonId: "alpha", messageId: "msg", snippet: "Swap signal", sourceType: "alpha", weight: 2,
      }], blinkUrl: "/blink/alpha-test", actionUrl: "/api/actions/blink/alpha-test", createdAt: new Date().toISOString(),
    };
    await blinkStore.register(card);
    expect(await blinkStore.get(card.cardId)).toEqual(card);
    const response = await describeSwap(new Request("https://anonl.test/api/actions/blink/alpha-test"), card);
    expect(response.links?.actions[0].href).toBe("/api/actions/blink/alpha-test?amount=0.25");
  });

  test("quotes the same referral-adjusted fee in offline mode and never supplies a fake transaction", async () => {
    delete process.env.JUPITER_API_KEY;
    const base = {
      inputMint: WRAPPED_SOL_MINT, outputMint: USDC_SOLANA_MINT,
      amountBaseUnits: 1_000_000_000n, config: DEFAULT_FEE_CONFIG,
    };
    const standard = await buildJupiterSwap(base);
    const referred = await buildJupiterSwap({ ...base, referral: { ownerAnonId: "ref" } });
    expect(standard.quote.platformFeeBps).toBe(200);
    expect(referred.quote).toMatchObject({
      quoteSource: "simulated_quote", platformFeeBps: 180, outAmountBaseUnits: "147300000",
      feeBreakdown: { referrerBaseUnits: "4500000", totalFeeBaseUnits: "18000000" },
    });
    expect(referred.transaction).toBeUndefined();
  });
});
