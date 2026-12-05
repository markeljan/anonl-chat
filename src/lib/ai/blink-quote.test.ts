import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UIMessage } from "ai";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { BlinkSwapCardPropsSchema, type BlinkSwapCardProps } from "@/contracts/cards";
import { BlinkSwapCard } from "@/components/cards/BlinkSwapCard";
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
  inAmount: "500000000", outAmount: "41234567", priceImpactPct: "0.05",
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
  expect(readBlinkOutput(card, 1)).toEqual({ output: "82.47 USDC", label: "Scaled estimate · not a quote", scaledFromJupiter: true, showImpact: false });
  expect(readBlinkOutput(card, 0.5).label).toBe("Live Jupiter quote at card creation");
  expect(readBlinkOutput(card, Number.MAX_VALUE).output).toBe("—");
});

test("an authoritative quote with no reported impact keeps its output without inventing an impact", async () => {
  quoteResponse({ ...jupiter, priceImpactPct: undefined });
  const html = rendered(await fetchBlinkSwapProps({}));
  expect(html).toContain("41.234567 USDC");
  expect(html).toContain("Live Jupiter quote at card creation");
  expect(html).not.toContain("Impact ");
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
  expect(html).not.toContain("Impact ");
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
  const forged = { ...first, estimatedOutUi: "999 USDC · Live Jupiter quote at card creation" };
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
  const card = BlinkSwapCardPropsSchema.parse(unsupported.elements[unsupported.root].props);
  expect(rendered(card)).toContain("Indicative estimate · source unknown, not a quote");
  expect(rendered(card)).not.toContain("Live Jupiter quote");
  const modelSample = groundBlinkSpec(specFromCard("BlinkSwapCard", second), []);
  const unverifiedSample = BlinkSwapCardPropsSchema.parse(modelSample.elements[modelSample.root].props);
  expect(rendered(unverifiedSample)).toContain("Indicative estimate · source unknown, not a quote");
  expect(rendered(unverifiedSample)).not.toContain("Saved-sample estimate");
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
  expect(chart.summaryText).not.toContain("7d");
});
