import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";

export const SWAP_ASSETS: Record<string, { mint: string; decimals: number; fallbackUsd: number }> = {
  SOL: { mint: WRAPPED_SOL_MINT, decimals: 9, fallbackUsd: 194.82 },
  USDC: { mint: USDC_SOLANA_MINT, decimals: 6, fallbackUsd: 1.0 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5, fallbackUsd: 0.000038 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6, fallbackUsd: 1.18 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", decimals: 6, fallbackUsd: 2.86 },
};

export function supportsSwapPair(inputSymbol: string, inputMint: string, outputSymbol: string, outputMint: string) {
  return inputMint !== outputMint &&
    SWAP_ASSETS[inputSymbol]?.mint === inputMint &&
    SWAP_ASSETS[outputSymbol]?.mint === outputMint;
}
