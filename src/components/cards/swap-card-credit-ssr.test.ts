import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { markBlinkOutput } from "@/lib/ai/blink-quote";
import { BlinkSwapCard, SWAP_NO_COINGECKO_NOTE, swapCoinGeckoCreditScope } from "./BlinkSwapCard";

// Judge rehearsal F6: "Live quote from Jupiter · not CoinGecko data" next to an unscoped
// "Data by CoinGecko API" footer read as two credits for one figure.
const base: BlinkSwapCardProps = {
  cardId: "blink-sol-usdc-test",
  title: "Swap SOL -> USDC via Jupiter Blink",
  inputMint: WRAPPED_SOL_MINT,
  outputMint: USDC_SOLANA_MINT,
  inputSymbol: "SOL",
  outputSymbol: "USDC",
  suggestedAmount: 0.5,
  estimatedOutUi: markBlinkOutput("29.517235 USDC", "jupiter"),
  priceImpactPct: 0.0000256,
  feeBps: 200,
  protocolBps: 100,
  creatorBps: 50,
  alphaBps: 50,
  creatorHandle: "anon#7F2A",
  contextSources: [],
  blinkUrl: "http://localhost:3000/blink/blink-sol-usdc-test",
  referralApplied: false,
};
const source = (sourceType: BlinkSwapCardProps["contextSources"][number]["sourceType"]) => ({
  messageId: `m-${sourceType}`,
  authorAnonId: "agt_1",
  authorHandle: "anon#7741",
  sourceType,
  weight: 1,
  snippet: "cited",
});
const render = (props: BlinkSwapCardProps) => renderToStaticMarkup(createElement(BlinkSwapCard, props));
const cgLinks = (html: string) => html.match(/<a href="https:\/\/www\.coingecko\.com"/g)?.length ?? 0;

describe("swap card: the CoinGecko credit covers only CoinGecko data, never the Jupiter quote", () => {
  test("plain /swap 0.5 SOL to USDC (no citation): no CoinGecko credit, says so, keeps App-computed", () => {
    const html = render(base);
    expect(html).toContain("Live quote from Jupiter · not CoinGecko data");
    expect(cgLinks(html)).toBe(0);
    expect(html).not.toContain("Data by CoinGecko API");
    expect(html).toContain(SWAP_NO_COINGECKO_NOTE);
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });

  test("a cited CoinGecko-tagged source: the credit is scoped to the cited context and linked", () => {
    const html = render({ ...base, contextSources: [source("coingecko")] });
    expect(cgLinks(html)).toBe(1);
    expect(html).toMatch(/data-testid="coingecko-credit-scope"[^>]*><span>Cited context:<\/span><a href="https:\/\/www\.coingecko\.com"[^>]*><span>Data by CoinGecko API<\/span>/);
    expect(html).toContain("Live quote from Jupiter · not CoinGecko data");
    expect(html).not.toContain(SWAP_NO_COINGECKO_NOTE);
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });

  test("citations that are not CoinGecko data (pulse, news) do not earn a CoinGecko credit", () => {
    for (const type of ["alpha", "tweet"] as const) {
      const html = render({ ...base, contextSources: [source(type)] });
      expect(cgLinks(html)).toBe(0);
      expect(html).toContain(SWAP_NO_COINGECKO_NOTE);
    }
  });

  test("the saved-sample estimate (keyless or Jupiter down) is not CoinGecko data either", () => {
    const html = render({ ...base, estimatedOutUi: markBlinkOutput("27.24 USDC", "sample") });
    expect(html).toContain("Saved sample · not a live quote");
    expect(cgLinks(html)).toBe(0);
  });

  test("an RWA leg's mint comes from CoinGecko RWA data: credited as such", () => {
    expect(swapCoinGeckoCreditScope({ contextSources: [], inputSymbol: "SOL", outputSymbol: "CRCL" })).toBe("RWA token mint");
    expect(swapCoinGeckoCreditScope({ contextSources: [source("coingecko")], inputSymbol: "CRCL", outputSymbol: "USDC" })).toBe(
      "Cited context and RWA token mint",
    );
    expect(swapCoinGeckoCreditScope({ contextSources: [source("alpha")], inputSymbol: "SOL", outputSymbol: "USDC" })).toBeNull();
  });
});
