import { afterEach, describe, expect, mock, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WRAPPED_SOL_MINT, USDC_SOLANA_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const {
  ANONL_MAINNET_MINT,
  ANONL_NO_LIQUIDITY_MESSAGE,
  AnonlNoLiquidityError,
  isAnonlSwapWithoutLiquidity,
  resolveAnonlMint,
} = await import("./anonl-token");
const { buildJupiterSwap } = await import("./jupiter");
const { QUOTE_ASSET_CONFIGS, FLAGSHIP_ANONL_TOKENOMICS } = await import("@/lib/launchpad/bonding-curve");
const { fetchBlinkSwapProps, fetchConfidentialVaultProps, NO_LIQUIDITY_ESTIMATE } = await import(
  "@/lib/ai/data-sources"
);
const { generateDeterministicFallback } = await import("@/lib/ai/agent");
const { BlinkSwapCard } = await import("@/components/cards/BlinkSwapCard");
const { POST: x402SwapPost } = await import("@/app/api/x402/swap/route");

const ENV_KEYS = ["ANONL_TOKEN_MINT", "NEXT_PUBLIC_CT_REWARD_MINT"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  globalThis.fetch = realFetch;
});

function failOnFetch() {
  const spy = mock(async () => {
    throw new Error("network must not be called for an $ANONL swap");
  });
  globalThis.fetch = spy as unknown as typeof fetch;
  return spy;
}

describe("$ANONL mint resolution", () => {
  test("defaults to the live mainnet mint", () => {
    delete process.env.ANONL_TOKEN_MINT;
    delete process.env.NEXT_PUBLIC_CT_REWARD_MINT;
    expect(ANONL_MAINNET_MINT).toBe("CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i");
    expect(resolveAnonlMint()).toBe(ANONL_MAINNET_MINT);
  });

  test("prefers ANONL_TOKEN_MINT, then NEXT_PUBLIC_CT_REWARD_MINT, and ignores invalid values", () => {
    process.env.ANONL_TOKEN_MINT = "not a mint";
    process.env.NEXT_PUBLIC_CT_REWARD_MINT = USDC_SOLANA_MINT;
    expect(resolveAnonlMint()).toBe(USDC_SOLANA_MINT);
    process.env.ANONL_TOKEN_MINT = WRAPPED_SOL_MINT;
    expect(resolveAnonlMint()).toBe(WRAPPED_SOL_MINT);
  });

  test("launchpad and tokenomics point at the real mint and publish no $ANONL price", () => {
    expect(QUOTE_ASSET_CONFIGS.ANONL.mint).toBe(ANONL_MAINNET_MINT);
    expect(FLAGSHIP_ANONL_TOKENOMICS.defaultMintAddress).toBe(ANONL_MAINNET_MINT);
    expect("referencePriceUsd" in FLAGSHIP_ANONL_TOKENOMICS).toBe(false);
    expect(FLAGSHIP_ANONL_TOKENOMICS.hasLiquidityPool).toBe(false);
  });

  test("confidential vault card defaults to the real mint", async () => {
    const props = await fetchConfidentialVaultProps({});
    expect(props.mint).toBe(ANONL_MAINNET_MINT);
  });

  test("public token metadata JSON names AnOnL.fun and never AnOnL.chat", () => {
    const raw = fs.readFileSync(path.resolve("public/anonl-token.json"), "utf8");
    const metadata = JSON.parse(raw) as { name?: string; symbol?: string; description?: string };
    expect(metadata.symbol).toBe("ANONL");
    expect(metadata.description).toContain("AnOnL.fun");
    expect(raw).not.toContain("AnOnL.chat");
  });
});

describe("$ANONL has no liquidity pool: no quote, no swap", () => {
  test("detects $ANONL by mint or symbol, both directions", () => {
    expect(isAnonlSwapWithoutLiquidity({ inputMint: WRAPPED_SOL_MINT, outputMint: ANONL_MAINNET_MINT })).toBe(true);
    expect(isAnonlSwapWithoutLiquidity({ inputSymbol: "$anonl", outputSymbol: "USDC" })).toBe(true);
    expect(isAnonlSwapWithoutLiquidity({ inputMint: WRAPPED_SOL_MINT, outputMint: USDC_SOLANA_MINT })).toBe(false);
  });

  test("buildJupiterSwap refuses before any network call or sample rate", async () => {
    const spy = failOnFetch();
    await expect(
      buildJupiterSwap({ inputMint: WRAPPED_SOL_MINT, outputMint: ANONL_MAINNET_MINT, amountBaseUnits: 1_000_000n }),
    ).rejects.toBeInstanceOf(AnonlNoLiquidityError);
    expect(spy).not.toHaveBeenCalled();
  });

  test("chat Blink props show the no-liquidity state without quoting Jupiter or registering a Blink", async () => {
    const spy = failOnFetch();
    const props = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "ANONL", suggestedAmount: 0.5 });
    expect(spy).not.toHaveBeenCalled();
    expect(props.estimatedOutUi).toBe(NO_LIQUIDITY_ESTIMATE);
    expect(props.outputMint).toBe(ANONL_MAINNET_MINT);
    expect(props.title).toContain("no liquidity pool yet");
  });

  test("deterministic chat answers /swap and /chart for $ANONL honestly", async () => {
    failOnFetch();
    for (const promptText of ["/swap 0.5 SOL to ANONL", "/chart ANONL 7d"]) {
      const result = await generateDeterministicFallback({ promptText });
      expect(result.summaryText).toBe(ANONL_NO_LIQUIDITY_MESSAGE);
      expect(result.cards[0]?.type).toBe("BlinkSwapCard");
      expect(JSON.stringify(result)).not.toContain("0.42");
    }
  });

  test("BlinkSwapCard renders the no-liquidity notice and no swap button", async () => {
    const props = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "ANONL" });
    const html = renderToStaticMarkup(createElement(BlinkSwapCard, props));
    expect(html).toContain("NO LIQUIDITY YET");
    expect(html).toContain("no liquidity pool yet");
    expect(html).not.toContain("Swap via Privy");
    expect(html).not.toContain("Copy Blink URL");
  });

  test("x402 swap route refuses an $ANONL swap with 409 before issuing a 402 challenge", async () => {
    const res = await x402SwapPost(
      new Request("http://localhost:3000/api/x402/swap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          account: "9xhCVzDP9dH2s7zMSdGhNUAMasRGR3LUPEYC3R3Mtdyy",
          inputMint: WRAPPED_SOL_MINT,
          outputMint: ANONL_MAINNET_MINT,
          amount: "0.1",
        }),
      }),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    const body = (await res.json()) as { error: string; liquidity: string };
    expect(body.liquidity).toBe("none");
    expect(body.error).toBe(ANONL_NO_LIQUIDITY_MESSAGE);
  });
});
