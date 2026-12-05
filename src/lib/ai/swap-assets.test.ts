import { describe, expect, test } from "bun:test";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import type { RwaIssuerToken } from "@/contracts/coingecko";
import {
  blinkDisplayedSymbol,
  swapReviewTitle,
  canRegisterResolvedSwap,
  isCatalogSwapMint,
  isExecutableSolanaMint,
  isTrackedRwaTicker,
  parseSolanaTokenDecimals,
  pickTopSolanaIssuerToken,
  rwaSwapLegFromSnapshot,
  supportsSwapPair,
  swapCardIsActionable,
  swapCardTitle,
  trackedRwaAssetId,
} from "./swap-assets";

/** Live CoinGecko RWA snapshot, 2026-12-05, GET https://anonl.fun/api/rwa/circle-internet-group */
const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";
/** Live CoinGecko RWA snapshot, 2026-12-05, GET https://anonl.fun/api/rwa/nvidia — also in sample-fallback.ts */
const LIVE_NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
/** Well-formed base58 that is not a catalog mint and was never registered this turn. */
const UNREGISTERED_RWA_MINT = "UnregRwaMint11111111111111111111111111";

function token(partial: Partial<RwaIssuerToken> & Pick<RwaIssuerToken, "id" | "symbol" | "issuer">): RwaIssuerToken {
  return {
    chains: ["solana"],
    solanaMint: null,
    marketCapUsd: 0,
    priceUsd: 100,
    dupSymbol: false,
    ...partial,
  };
}

describe("RWA swap mint selection (AGENTS.md 5D)", () => {
  test("maps tracked tickers and rejects Demo111 placeholders", () => {
    expect(trackedRwaAssetId("CRCL")).toBe("circle-internet-group");
    expect(trackedRwaAssetId("$nvda")).toBe("nvidia");
    expect(isTrackedRwaTicker("XAU")).toBe(true);
    expect(isTrackedRwaTicker("BONK")).toBe(false);
    expect(isExecutableSolanaMint(LIVE_CRCLX_MINT)).toBe(true);
    expect(isExecutableSolanaMint(LIVE_NVDAX_MINT)).toBe(true);
    expect(isExecutableSolanaMint("CrCLxRwaSolanaMintDemo1111111111111111111111")).toBe(false);
    expect(isExecutableSolanaMint("")).toBe(false);
  });

  test("picks the top Solana-mint token by market cap and ignores duplicates without a mint", () => {
    const top = pickTopSolanaIssuerToken([
      token({
        id: "ondo-circle",
        issuer: "Ondo Finance",
        symbol: "CRCLON",
        solanaMint: "6xHEyem9hmkGtVq6XGCiQUGpPsHBaoYuYdFNZa5ondo",
        marketCapUsd: 59_126_294,
      }),
      token({
        id: "xstocks-circle",
        issuer: "xStocks",
        symbol: "CRCLX",
        solanaMint: LIVE_CRCLX_MINT,
        marketCapUsd: 91_082_031,
        priceUsd: 142.85,
      }),
      token({
        id: "securitize-circle",
        issuer: "Securitize",
        symbol: "CRCL",
        solanaMint: "8NxJNxfZKW2ST1ZmNbthRoHbXB9yB4Gi7V7vVV3KH38h",
        marketCapUsd: 27_714,
        dupSymbol: true,
      }),
      token({
        id: "ondo-evm",
        issuer: "Ondo Finance",
        symbol: "CRCLON",
        chains: ["ethereum"],
        solanaMint: null,
        marketCapUsd: 200_000_000,
      }),
    ]);
    expect(top?.id).toBe("xstocks-circle");
    expect(top?.solanaMint).toBe(LIVE_CRCLX_MINT);
  });

  test("zero, missing, and tied market caps do not pick an executable mint", () => {
    const zeroCap = token({
      id: "xstocks-circle",
      issuer: "xStocks",
      symbol: "CRCLX",
      solanaMint: LIVE_CRCLX_MINT,
      marketCapUsd: 0,
      priceUsd: 142.85,
    });
    const omittedCap = token({
      id: "ondo-circle",
      issuer: "Ondo Finance",
      symbol: "CRCLON",
      solanaMint: LIVE_NVDAX_MINT,
    });
    expect(pickTopSolanaIssuerToken([zeroCap])).toBeNull();
    expect(pickTopSolanaIssuerToken([zeroCap, omittedCap])).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "live",
          tokenListFreshness: "live",
          marketCapFreshness: "live",
          solTokens: [zeroCap],
        },
        "CRCL",
      ),
    ).toBeNull();

    const tiedXstocks = token({
      id: "xstocks-circle",
      issuer: "xStocks",
      symbol: "CRCLX",
      solanaMint: LIVE_CRCLX_MINT,
      marketCapUsd: 50_000_000,
      priceUsd: 142.85,
    });
    const tiedOndo = token({
      id: "ondo-circle",
      issuer: "Ondo Finance",
      symbol: "CRCLON",
      solanaMint: LIVE_NVDAX_MINT,
      marketCapUsd: 50_000_000,
      priceUsd: 142.7,
    });
    expect(pickTopSolanaIssuerToken([tiedOndo, tiedXstocks])).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "live",
          tokenListFreshness: "live",
          marketCapFreshness: "live",
          solTokens: [tiedOndo, tiedXstocks],
        },
        "CRCL",
      ),
    ).toBeNull();
  });

  test("live snapshots yield an issuer-labelled leg; saved samples and empty Solana sets do not", () => {
    const live = {
      dataFreshness: "live" as const,
      tokenListFreshness: "live" as const,
      marketCapFreshness: "live" as const,
      solTokens: [
        token({
          id: "xstocks-circle",
          issuer: "xStocks",
          symbol: "CRCLX",
          solanaMint: LIVE_CRCLX_MINT,
          marketCapUsd: 91_082_031,
          priceUsd: 142.85,
        }),
      ],
    };
    expect(rwaSwapLegFromSnapshot(live, "CRCL")).toMatchObject({
      mint: LIVE_CRCLX_MINT,
      tokenSymbol: "CRCLX",
      issuerLabel: "xStocks CRCLX",
      fallbackUsd: 142.85,
    });
    expect(rwaSwapLegFromSnapshot(live, "CRCL")).not.toHaveProperty("decimals");
    expect(parseSolanaTokenDecimals(8)).toBe(8);
    expect(parseSolanaTokenDecimals(9)).toBe(9);
    expect(parseSolanaTokenDecimals(6)).toBe(6);
    expect(parseSolanaTokenDecimals(8.5)).toBeNull();
    expect(parseSolanaTokenDecimals("8")).toBeNull();
    expect(parseSolanaTokenDecimals(-1)).toBeNull();
    expect(parseSolanaTokenDecimals(19)).toBeNull();
    expect(parseSolanaTokenDecimals(undefined)).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "saved_sample",
          tokenListFreshness: "saved_sample",
          solTokens: [
            token({
              id: "sample",
              issuer: "Backed Finance (xStocks)",
              symbol: "CRCLX",
              solanaMint: LIVE_CRCLX_MINT,
              marketCapUsd: 42_855_000,
            }),
          ],
        },
        "CRCL",
      ),
    ).toBeNull();
    expect(rwaSwapLegFromSnapshot({ dataFreshness: "live", tokenListFreshness: "live", marketCapFreshness: "live", solTokens: [] }, "XAU")).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "live",
          tokenListFreshness: "live",
          marketCapFreshness: "live",
          solTokens: [
            token({
              id: "demo",
              issuer: "Placeholder",
              symbol: "CRCL",
              solanaMint: "CrCLxRwaSolanaMintDemo1111111111111111111111",
              marketCapUsd: 1,
            }),
          ],
        },
        "CRCL",
      ),
    ).toBeNull();
  });

  test("a mint is executable only when the token list and market-cap ranking are live CoinGecko", () => {
    const solTokens = [
      token({
        id: "xstocks-circle",
        issuer: "xStocks",
        symbol: "CRCLX",
        solanaMint: LIVE_CRCLX_MINT,
        marketCapUsd: 91_082_031,
        priceUsd: 142.85,
      }),
    ];
    expect(
      rwaSwapLegFromSnapshot({ dataFreshness: "live", solTokens }, "CRCL"),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        { dataFreshness: "partly_saved", tokenListFreshness: "saved_sample", solTokens },
        "CRCL",
      ),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        { dataFreshness: "partly_saved", tokenListFreshness: "partly_saved", solTokens },
        "CRCL",
      ),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        { dataFreshness: "partly_saved", tokenListFreshness: "live", solTokens },
        "CRCL",
      ),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "partly_saved",
          tokenListFreshness: "live",
          marketCapFreshness: "saved_sample",
          solTokens,
        },
        "CRCL",
      ),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "partly_saved",
          tokenListFreshness: "live",
          marketCapFreshness: "partly_saved",
          solTokens,
        },
        "CRCL",
      ),
    ).toBeNull();
    expect(
      rwaSwapLegFromSnapshot(
        {
          dataFreshness: "partly_saved",
          tokenListFreshness: "live",
          marketCapFreshness: "live",
          solTokens,
        },
        "CRCL",
      )?.mint,
    ).toBe(LIVE_CRCLX_MINT);
  });

  test("Blink labels use the token ticker and catalog mints stay server-known", () => {
    expect(
      blinkDisplayedSymbol("Swap SOL -> CRCLX (xStocks CRCLX) via Jupiter Blink", "output", "CRCL"),
    ).toBe("CRCLX");
    expect(
      blinkDisplayedSymbol("Swap CRCLX (xStocks CRCLX) -> USDC via Jupiter Blink", "input", "CRCL"),
    ).toBe("CRCLX");
    expect(blinkDisplayedSymbol("Swap SOL -> USDC via Jupiter Blink", "input", "SOL")).toBe("SOL");
    expect(isCatalogSwapMint(WRAPPED_SOL_MINT)).toBe(true);
    expect(isCatalogSwapMint(USDC_SOLANA_MINT)).toBe(true);
    expect(isCatalogSwapMint(LIVE_CRCLX_MINT)).toBe(false);
  });

  test("the swap options dialog title uses the tickers the card shows", () => {
    const rwaLeg = { title: "Swap SOL -> CRCLX (xStocks CRCLX) via Jupiter Blink", inputSymbol: "SOL", outputSymbol: "CRCL" };
    expect(swapReviewTitle(rwaLeg, 0.5)).toBe("Prepare 0.5 SOL → CRCLX swap");
    expect(swapReviewTitle({ ...rwaLeg, title: "Swap CRCLX (xStocks CRCLX) -> USDC via Jupiter Blink", inputSymbol: "CRCL", outputSymbol: "USDC" }, 2.5))
      .toBe("Prepare 2.5 CRCLX → USDC swap");
    expect(swapReviewTitle({ title: "Swap SOL -> USDC via Jupiter Blink", inputSymbol: "SOL", outputSymbol: "USDC" }, 1)).toBe("Prepare 1 SOL → USDC swap");
  });

  test("supportsSwapPair is catalog-only; a well-formed unregistered RWA mint is not executable", () => {
    expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "USDC", USDC_SOLANA_MINT)).toBe(true);
    expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "CRCL", LIVE_CRCLX_MINT)).toBe(false);
    expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "CRCL", UNREGISTERED_RWA_MINT)).toBe(false);
    expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "CRCL", "")).toBe(false);
    expect(supportsSwapPair("SOL", WRAPPED_SOL_MINT, "CRCL", "CrCLxRwaSolanaMintDemo1111111111111111111111")).toBe(false);
    expect(isExecutableSolanaMint(UNREGISTERED_RWA_MINT)).toBe(true);
    expect(
      swapCardIsActionable({
        cardId: "blink-sol-crcl-forged",
        blinkUrl: "",
        inputSymbol: "SOL",
        inputMint: WRAPPED_SOL_MINT,
        outputSymbol: "CRCL",
        outputMint: UNREGISTERED_RWA_MINT,
      }),
    ).toBe(false);
    expect(
      swapCardIsActionable({
        cardId: "blink-sol-crcl-abc",
        blinkUrl: "https://anonl.fun/blink/blink-sol-crcl-abc",
        inputSymbol: "SOL",
        inputMint: WRAPPED_SOL_MINT,
        outputSymbol: "CRCL",
        outputMint: LIVE_CRCLX_MINT,
      }),
    ).toBe(true);
    expect(
      canRegisterResolvedSwap(
        {
          symbol: "SOL",
          mint: WRAPPED_SOL_MINT,
          decimals: 9,
          fallbackUsd: 194,
          issuerLabel: null,
          tokenSymbol: "SOL",
        },
        {
          symbol: "CRCL",
          mint: LIVE_CRCLX_MINT,
          decimals: 8,
          fallbackUsd: 142,
          issuerLabel: "xStocks CRCLX",
          tokenSymbol: "CRCLX",
        },
      ),
    ).toBe(true);
    expect(
      swapCardTitle({
        inputSymbol: "SOL",
        outputSymbol: "CRCL",
        inputLeg: {
          symbol: "SOL",
          mint: WRAPPED_SOL_MINT,
          decimals: 9,
          fallbackUsd: 194,
          issuerLabel: null,
          tokenSymbol: "SOL",
        },
        outputLeg: {
          symbol: "CRCL",
          mint: LIVE_CRCLX_MINT,
          decimals: 8,
          fallbackUsd: 142,
          issuerLabel: "xStocks CRCLX",
          tokenSymbol: "CRCLX",
        },
      }),
    ).toBe("Swap SOL -> CRCLX (xStocks CRCLX) via Jupiter Blink");
    expect(
      swapCardTitle({
        inputSymbol: "SOL",
        outputSymbol: "CRCL",
        inputLeg: {
          symbol: "SOL",
          mint: WRAPPED_SOL_MINT,
          decimals: 9,
          fallbackUsd: 194,
          issuerLabel: null,
          tokenSymbol: "SOL",
        },
        outputLeg: null,
      }),
    ).toContain("no Solana route from CoinGecko");
  });
});
