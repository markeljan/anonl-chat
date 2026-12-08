import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UIMessage } from "ai";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { BlinkSwapCardPropsSchema, type BlinkSwapCardProps } from "@/contracts/cards";
import { BlinkSwapCard } from "@/components/cards/BlinkSwapCard";
import { CardRenderer } from "@/components/cards/CardRenderer";
import { UniversalPayModal } from "@/components/payments/UniversalPayModal";
import { readBlinkOutput } from "./blink-quote";
import { groundBlinkSpec } from "./ground-blink-spec";
import { specFromCard, specFromCards } from "./catalog";

mock.module("server-only", () => ({}));
const { fetchBlinkSwapProps } = await import("./data-sources");
const { generateDeterministicFallback } = await import("./agent");
const { blinkStore } = await import("@/lib/solana/blinks");

const jupiter = {
  inputMint: WRAPPED_SOL_MINT, outputMint: USDC_SOLANA_MINT,
  inAmount: "500000000", outAmount: "41234567", priceImpactPct: "0.0005",
};
function quoteResponse(data: unknown, status = 200) {
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(
    async () => Response.json(data, { status }), { preconnect: globalThis.fetch.preconnect },
  ));
  spyOn(blinkStore, "register").mockImplementation(async card => card);
}
afterEach(() => { mock.restore(); });

function rendered(card: BlinkSwapCardProps) {
  return renderToStaticMarkup(createElement(BlinkSwapCard, card));
}

test("a matching Jupiter response quotes the original amount and keeps the full output precision", async () => {
  quoteResponse(jupiter);
  const card = BlinkSwapCardPropsSchema.parse(await fetchBlinkSwapProps({}));
  expect(card.blinkUrl).toBeTruthy();
  const html = rendered(card);
  expect(html).toContain("41.234567 USDC");
  expect(html).toContain("Live Jupiter quote at card creation");
  expect(html).toContain("0.05%");
  expect(html).toContain("Jupiter price impact");
  expect(readBlinkOutput(card, 1)).toEqual({
    output: "82.47 USDC", label: "Scaled estimate · not a quote", scaledFromJupiter: true, showImpact: false,
    origin: "jupiter_scaled", originLabel: "Scaled from a Jupiter quote · not CoinGecko data",
  });
  expect(readBlinkOutput(card, 0.5).label).toBe("Live Jupiter quote at card creation");
  expect(readBlinkOutput(card, Number.MAX_VALUE).output).toBe("—");
});

test("a mismatched Lite quote retries the same read-only request on the next Jupiter host", async () => {
  quoteResponse({}, 503);
  const urls: URL[] = [];
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      urls.push(url);
      expect(init?.method ?? "GET").toBe("GET");
      return Response.json(url.hostname === "lite-api.jup.ag"
        ? { ...jupiter, inputMint: USDC_SOLANA_MINT }
        : { ...jupiter, priceImpactPct: "0.0002745875815112629407572693" });
    }, { preconnect: globalThis.fetch.preconnect },
  ));
  const html = rendered(await fetchBlinkSwapProps({}));
  expect(urls.map(url => url.origin + url.pathname)).toEqual([
    "https://lite-api.jup.ag/swap/v1/quote", "https://api.jup.ag/swap/v1/quote",
  ]);
  expect(urls[1].search).toBe(urls[0].search);
  expect(html).toContain("Live Jupiter quote at card creation");
  expect(html).toContain("41.234567 USDC");
  expect(html).toContain("0.0275%");
});

test.each([["0", "0%"], ["1", "100%"]])("Jupiter price impact fraction %s renders as %s", async (fraction, percent) => {
  quoteResponse({ ...jupiter, priceImpactPct: fraction });
  expect(rendered(await fetchBlinkSwapProps({}))).toContain("Jupiter price impact " + percent);
});

test.each([undefined, "", null, -0.01, "1.1", "0x1"])("an authoritative quote keeps its output when impact is missing or invalid (%p)", async fraction => {
  quoteResponse({ ...jupiter, priceImpactPct: fraction });
  const html = rendered(await fetchBlinkSwapProps({}));
  expect(html).toContain("41.234567 USDC");
  expect(html).toContain("Live Jupiter quote at card creation");
  expect(html).not.toMatch(/impact/i);
});

test.each([
  ["upstream unavailable", {}, 503],
  ["wrong input amount", { ...jupiter, inAmount: "1" }, 200],
  ["wrong mint", { ...jupiter, outputMint: WRAPPED_SOL_MINT }, 200],
  ["empty output", { ...jupiter, outAmount: "0" }, 200],
] as const)("%s falls back to an explicitly labeled sample, including after an edit", async (_reason, response, status) => {
  quoteResponse(response, status);
  const card = await fetchBlinkSwapProps({});
  const html = rendered(card);
  expect(html).toContain("Saved-sample estimate · not a quote");
  expect(html).toContain("Review swap options");
  expect(html).not.toContain("Live Jupiter quote");
  expect(html).not.toContain("41.234567 USDC");
  expect(html).not.toMatch(/impact/i);
  expect(readBlinkOutput(card, 1).label).toBe("Saved-sample estimate · not a quote");
});

test("an issuer-token estimate keeps its live quote when the card ticker is the underlying asset", () => {
  const card = {
    estimatedOutUi: "1.2345 CRCLON · Live Jupiter quote at card creation",
    suggestedAmount: 0.5,
    outputSymbol: "CRCL",
  };
  expect(readBlinkOutput(card)).toEqual({
    output: "1.2345 CRCLON",
    label: "Live Jupiter quote at card creation",
    scaledFromJupiter: false,
    showImpact: true,
    origin: "jupiter_live",
    originLabel: "Live quote from Jupiter · not CoinGecko data",
  });
  expect(readBlinkOutput(card, 1)).toMatchObject({
    output: "2.4690 CRCLON",
    label: "Scaled estimate · not a quote",
    scaledFromJupiter: true,
  });
});

test("unmarked legacy cards keep their amount and carry an unknown-source label", async () => {
  quoteResponse(jupiter);
  const card = { ...await fetchBlinkSwapProps({}), cardId: "blink-sol-usdc-live", estimatedOutUi: "95.46 USDC" };
  const html = rendered(card);
  expect(html).toContain("95.46 USDC");
  expect(html).toContain("Indicative estimate · source unknown, not a quote");
  expect(html).not.toContain("Live Jupiter quote");
});

test("swap preparation offers supported settlement assets and waits for the actual fee", () => {
  const html = renderToStaticMarkup(createElement(UniversalPayModal, {
    open: true, onClose: () => {}, purpose: "swap_ticket", amountUsd: 321.987,
  }));
  expect(html).toContain("Crypto (SOL / USDC)");
  expect(html).toContain("Swap preparation fee");
  expect(html).not.toContain("Any SPL");
  expect(html).not.toContain("$321.99");
  expect(html).not.toContain("Reference estimate");
});

test("generated cards use their own server quote or tool result, never a model-authored amount", async () => {
  quoteResponse(jupiter);
  const first = await fetchBlinkSwapProps({});
  const second = { ...first, cardId: "another-card", estimatedOutUi: "70 USDC · Saved-sample estimate · not a quote" };
  const forged = { ...first, estimatedOutUi: "999 USDC · Live Jupiter quote at card creation",
    feeBps: 491, blinkUrl: "https://example.invalid/model-action" };
  const parts: UIMessage["parts"] = [
    { type: "data-blink-quote", data: first },
    { type: "tool-buildBlinkSwap", state: "output-available", toolCallId: "q2", input: {}, output: { cardType: "BlinkSwapCard", props: second } },
  ];
  const bundle = specFromCards([
    { type: "BlinkSwapCard", props: forged },
    { type: "BlinkSwapCard", props: { ...forged, cardId: second.cardId } },
  ]);
  const grounded = groundBlinkSpec(bundle, parts);
  const outputs = Object.values(grounded.elements).filter(e => e.type === "BlinkSwapCard").map(e => e.props.estimatedOutUi);
  expect(outputs).toEqual([first.estimatedOutUi, second.estimatedOutUi]);
  const unsupported = groundBlinkSpec(specFromCard("BlinkSwapCard", { ...forged, cardId: "no-tool" }), parts);
  const unmatched = renderToStaticMarkup(createElement(CardRenderer, { spec: unsupported }));
  expect(unmatched).toContain("Indicative estimate · source unknown, not a quote");
  expect(unmatched).not.toContain("Live Jupiter quote");
  expect(unmatched).not.toContain("999 USDC");
  expect(unmatched).not.toContain("Copy Blink URL");
  expect(unmatched).not.toContain("Review swap options");
  expect(unmatched).not.toContain("<input");
  expect(unmatched).not.toContain("<button");
  expect(unmatched).not.toContain("4.91%");
  expect(unmatched).not.toContain(forged.blinkUrl);
  expect(unsupported.elements[unsupported.root].props).not.toHaveProperty("blinkUrl");
  const modelSample = groundBlinkSpec(specFromCard("BlinkSwapCard", second), []);
  const unverifiedSample = renderToStaticMarkup(createElement(CardRenderer, { spec: modelSample }));
  expect(unverifiedSample).toContain("Indicative estimate · source unknown, not a quote");
  expect(unverifiedSample).not.toContain("Saved-sample estimate");
  expect(unverifiedSample).not.toContain("70 USDC");
  expect(unverifiedSample).not.toContain("<button");
});

test("a well-formed unregistered RWA mint is not executable", () => {
  const inventedMint = "UnregRwaMint11111111111111111111111111";
  const forged = BlinkSwapCardPropsSchema.parse({
    cardId: "blink-sol-crcl-model",
    title: "Swap SOL -> CRCLX (invented) via Jupiter Blink",
    inputMint: WRAPPED_SOL_MINT,
    outputMint: inventedMint,
    inputSymbol: "SOL",
    outputSymbol: "CRCL",
    suggestedAmount: 0.5,
    estimatedOutUi: "12.5 CRCLX · Live Jupiter quote at card creation",
    priceImpactPct: 0.01,
    feeBps: 200,
    protocolBps: 100,
    creatorBps: 50,
    alphaBps: 50,
    creatorHandle: "anon#model",
    contextSources: [],
    blinkUrl: "",
    referralApplied: false,
  });
  const html = rendered(forged);
  expect(html).toContain("Swap details unavailable");
  expect(html).not.toContain("Review swap options");
  expect(html).not.toContain("Copy Blink URL");
  expect(html).not.toContain("12.5 CRCLX");

  const withFakeBlink = {
    ...forged,
    blinkUrl: "https://example.invalid/blink/blink-sol-crcl-model",
  };
  const grounded = groundBlinkSpec(specFromCard("BlinkSwapCard", withFakeBlink), []);
  const groundedHtml = renderToStaticMarkup(createElement(CardRenderer, { spec: grounded }));
  expect(groundedHtml).toContain("Swap details unavailable");
  expect(groundedHtml).not.toContain("Review swap options");
  expect(groundedHtml).not.toContain("Copy Blink URL");
  expect(groundedHtml).not.toContain(inventedMint);
});

test("chat prose labels the swap source and leaves the chart range to the interactive card", async () => {
  quoteResponse({}, 503);
  const swap = await generateDeterministicFallback({ promptText: "/swap 0.5 SOL to USDC" });
  expect(swap.summaryText).toContain("Saved-sample estimate · not a quote");
  const bundle = await generateDeterministicFallback({ promptText: "Chart and swap SOL" });
  expect(bundle.summaryText).toContain("The initial chart");
  expect(bundle.summaryText).toContain("Saved-sample estimate · not a quote");
  const chart = await generateDeterministicFallback({ promptText: "/chart SOL 7d" });
  expect(chart.summaryText).toContain("The initial chart");
  // The market read names its window, always as the recorded or initial one: the card's tabs can
  // show another. (Before the read this line had no figures and pinned that "7d" was absent.)
  expect(chart.summaryText).toContain("its recorded 7d window ends at");
  expect(chart.summaryText.match(/7d/g)).toHaveLength(1);
});

test("the quote carries its own source pill: Jupiter when live, a sample label otherwise", async () => {
  quoteResponse(jupiter);
  const live = await fetchBlinkSwapProps({});
  const liveHtml = rendered(live);
  expect(liveHtml).toContain('data-testid="blink-quote-origin"');
  expect(liveHtml).toContain("Live quote from Jupiter · not CoinGecko data");
  expect(liveHtml).not.toContain("Saved sample · not a live quote");
  expect(readBlinkOutput(live, 1)).toMatchObject({ origin: "jupiter_scaled", originLabel: "Scaled from a Jupiter quote · not CoinGecko data" });
  mock.restore();

  quoteResponse({}, 503);
  const sample = await fetchBlinkSwapProps({});
  const sampleHtml = rendered(sample);
  expect(sampleHtml).toContain("Saved sample · not a live quote");
  expect(sampleHtml).not.toContain("Live quote from Jupiter");
  expect(readBlinkOutput(sample, 1).origin).toBe("sample");

  expect(readBlinkOutput({ estimatedOutUi: "95.46 USDC", suggestedAmount: 0.5, outputSymbol: "USDC" })).toMatchObject({
    origin: "unknown", originLabel: "Source unknown · not a live quote",
  });
});
