import { expect, mock, test } from "bun:test";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { detectChatIntent } from "./intent";
import { supportsSwapPair } from "./swap-assets";

mock.module("server-only", () => ({}));
const { fetchBlinkSwapProps } = await import("./data-sources");

test("unknown symbols, sample tokens, and mismatched mints yield non-shareable previews", async () => {
  for (const [prompt, inputSymbol, outputSymbol] of [
    ["/swap 1 SOL to MISSING", "SOL", "MISSING"],
    ["/swap 1 UNKNOWN to USDC", "UNKNOWN", "USDC"],
    ["/swap CRCL", "SOL", "CRCL"],
  ]) {
    const intent = detectChatIntent(prompt);
    const card = await fetchBlinkSwapProps(intent);
    expect(card).toMatchObject({ inputSymbol, outputSymbol, blinkUrl: "", estimatedOutUi: "Unavailable" });
    expect(card.inputMint).toBe(inputSymbol === "SOL" ? WRAPPED_SOL_MINT : "");
    expect(card.outputMint).toBe(outputSymbol === "USDC" ? USDC_SOLANA_MINT : "");
  }
  expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "USDC", USDC_SOLANA_MINT)).toBe(true);
  const mismatch = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "USDC", outputMint: WRAPPED_SOL_MINT });
  expect(mismatch.blinkUrl).toBe("");
});

test("a Blink distributes all contributor weight among the four retained citations", async () => {
  const citedMessages = Array.from({length: 6}, (_, i) => ({messageId: `alpha-${i}`}));
  const card = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "CRCL", citedMessages });
  expect(card.contextSources.map(source => [source.messageId, source.weight])).toEqual([
    ["alpha-0", 0.25], ["alpha-1", 0.25], ["alpha-2", 0.25], ["alpha-3", 0.25],
  ]);
});

test("natural language and slash commands use the specified swap legs", () => {
  const examples = [
    { text: "I want to swap 1 SOL for BONK", inputSymbol: "SOL", outputSymbol: "BONK", suggestedAmount: 1 },
    { text: "Can you convert 5 USDC into SOL?", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 5 },
    { text: "Buy BONK with 0.25 SOL", inputSymbol: "SOL", outputSymbol: "BONK", suggestedAmount: 0.25 },
    { text: "I want to swap SOL for UNLISTED", inputSymbol: "SOL", outputSymbol: "UNLISTED", suggestedAmount: 0.5 },
    { text: "Swap 2 USDC for CRCL", inputSymbol: "USDC", outputSymbol: "CRCL", suggestedAmount: 2 },
    { text: "/swap 0.1 $SOL to $USDC", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.1 },
  ];
  for (const { text, ...pair } of examples) {
    expect(detectChatIntent(text)).toMatchObject({ kind: "swap", ...pair });
  }
});
