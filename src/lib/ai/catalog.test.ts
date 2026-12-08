import { describe, expect, it } from "bun:test";
import { SPEC_DATA_PART_TYPE } from "@json-render/core";
import { buildSpecFromParts, getTextFromParts } from "@json-render/react";
import {
  ALL_CARD_TYPES,
  anonlCatalog,
  patchesFromSpec,
  specDataPartsFromSpec,
  specFromCard,
  specFromCards,
  validateAnonlSpec,
  type CardPropsMap,
} from "./catalog";
import { detectChatIntent } from "./intent";
import { SAMPLE_RWA_CARDS } from "./rwa-card";

const SAMPLE_CARDS: { [K in keyof CardPropsMap]: CardPropsMap[K] } = {
  ChartCard: {
    title: "Solana (SOL)",
    symbol: "SOL",
    coinId: "solana",
    solanaMint: "So11111111111111111111111111111111111111112",
    timeframe: "7d",
    currentPriceUsd: 55.6,
    changePct: 8.42,
    points: [
      { ts: 1733011200000, price: 51.26 },
      { ts: 1733097600000, price: 53.20 },
      { ts: 1733184000000, price: 55.6 },
    ],
    attribution: "Data by CoinGecko API",
  },
  BlinkSwapCard: {
    cardId: "blink-sol-usdc-test",
    title: "Swap SOL -> USDC",
    inputMint: "So11111111111111111111111111111111111111112",
    outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    inputSymbol: "SOL",
    outputSymbol: "USDC",
    suggestedAmount: 0.5,
    estimatedOutUi: "95.46 USDC",
    priceImpactPct: 0.08,
    feeBps: 200,
    protocolBps: 100,
    creatorBps: 50,
    alphaBps: 50,
    creatorHandle: "anon#7F2A",
    contextSources: [
      {
        messageId: "msg-alpha-1",
        authorAnonId: "anon_alpha_1",
        authorHandle: "anon#1B2C",
        sourceType: "tweet",
        weight: 1,
        snippet: "SOL perp funding flipped negative while spot bid deepens.",
      },
    ],
    blinkUrl: "http://localhost:3000/blink/blink-sol-usdc-test",
    referralApplied: false,
  },
  TradeRecapCard: {
    txSignature: "5xK9mN3pQrStUvWxYz1234567890AbCdEfGhIjKlMnOp",
    traderHandle: "anon#4C19",
    pair: "SOL/USDC",
    inAmountUi: "2.50 SOL",
    outAmountUi: "139.00 USDC",
    realizedPnlUsd: 4.97,
    feePaidUsd: 2.78,
    protocolEarnedUsd: 1.39,
    creatorEarnedUsd: 0.70,
    alphaContributorsEarnedUsd: 0.69,
    referrerEarnedUsd: 0,
    explorerUrl:
      "https://solscan.io/tx/5xK9mN3pQrStUvWxYz1234567890AbCdEfGhIjKlMnOp",
  },
  NewsTweetCard: {
    itemId: "alpha-crcl-1",
    authorLabel: "Solana RWA Desk",
    handle: "@solanarwa",
    headline: "Circle CRCL Solana pool depth crosses $14M",
    body: "24/7 tokenized equity routing spreads narrowed below 8 bps on Jupiter.",
    relatedCoinIds: ["circle-internet-group", "solana"],
    solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    symbol: "CRCL",
    priceDeltaSincePostPct: 4.65,
    convictionScore: 84,
    publishedAt: "2026-12-04T19:45:00.000Z",
    disclaimer:
      "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
  },
  RwaBreakdownCard: SAMPLE_RWA_CARDS["circle-internet-group"],
  ConfidentialVaultCard: {
    mint: "AnonLToken2022ConfidentialMint11111111111111",
    symbol: "ANONL",
    publicBalanceUi: 12_500,
    pendingCiphertextPreview: "0x8f3a91c4...e012b7",
    availableCiphertextPreview: "0x4c19d802...9a77fe",
    claimableRewardUi: 420.5,
    note: "Token-2022 Confidential Transfer module",
  },
  RawBinDropCard: {
    submissionId: "bin-drop-001",
    title: "Solana MEV Cluster Snapshot",
    authorHandle: "anon#9A4E",
    contentType: "json",
    cid: "ar://rAwB1nC1d9a4eSolanaMevClusterV2",
    previewSummary: "Encrypted JSON wallet cluster bundle.",
    unlockPriceUsd: 0.01,
    status: "quarantined",
    averageRating: 4.6,
  },
  TokenLaunchCard: {
    launchId: "launch-crcl-alpha-1",
    name: "Circle Alpha Index",
    symbol: "CRCLAI",
    quoteAsset: "CRCL",
    mintAddress: "LaUnChToken2022CrclAi11111111111111111111111",
    bondingCurveProgressPct: 68.4,
    virtualMarketCapUsd: 47_250,
    creatorHandle: "anon#3E8B",
    blinkUrl: "http://localhost:3000/blink/launch-crcl-alpha-1",
  },
  PoolScanCard: {
    title: "Newest Solana pools",
    mode: "new",
    network: "solana",
    checksUsed: "good_gt_score",
    dataFreshness: "saved_sample",
    asOf: "2026-12-04T20:00:00.000Z",
    rows: [
      {
        pair: "BONK / SOL",
        dexName: "Raydium",
        poolAddress: null,
        tokenSymbol: "BONK",
        tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
        poolCreatedAt: "2022-12-25T00:00:00Z",
        liquidityUsd: 9_800_000,
        volume24hUsd: 21_300_000,
        mintAuthority: "unknown",
        freezeAuthority: "unknown",
        top10HoldersPct: null,
        holdersCount: null,
        riskTag: "unchecked",
        flags: [],
        swapSymbol: "BONK",
      },
    ],
    note: "Saved sample, not live.",
    attribution: "Data by CoinGecko API · saved sample",
    computedDisclaimer: "App-computed — not a CoinGecko field.",
  },
  TokenDossierCard: {
    title: "Token dossier · WIF",
    network: "solana",
    requestedMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    symbol: "WIF",
    name: "dogwifhat",
    dataFreshness: "live",
    asOf: "2026-12-05T11:09:06.000Z",
    pool: {
      address: "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
      name: "$WIF / SOL",
      dexName: "Raydium",
      createdAt: "2023-11-20T20:10:04Z",
      priceUsd: 0.1135,
      liquidityUsd: 3_202_968,
      volume24hUsd: 908_068,
      fdvUsd: 113_388_563,
      priceChange24hPct: -17.75,
    },
    candleTimeframe: "1h",
    candles: [{ t: 1796299200, o: 0.13, h: 0.131, l: 0.125, c: 0.129, v: 27271 }],
    trades: [{ side: "sell", volumeUsd: 1.45, priceUsd: 0.1136, timestamp: "2026-12-05T11:08:58Z", txHash: null }],
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 45.37,
    holdersCount: 264_871,
    socials: { websites: ["https://dogwifcoin.org/"], twitterHandle: "dogwifcoin", telegramHandle: null, discordUrl: null },
    riskTag: "no_flags",
    flags: [],
    flagChecks: 6,
    missing: [],
    poolPick: { skipped: 2, rule: "Top pool rule." },
    holdersTraders: {
      holders: [{ rank: 1, address: "6QBZTrQjWFe5o57yVivdHbjizXoWRV4pw5nZ9iCSgBby", label: "LP", sharePct: 5.17, valueUsd: 29833.52, realizedPnlUsd: null, unrealizedPnlUsd: null }],
      holdersUpdatedAt: "2026-12-05T12:13:08.645Z",
      traders: [{ address: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", label: null, realizedPnlUsd: 41827.3, unrealizedPnlUsd: null, tokenBalance: null, buyCount: 7752, sellCount: 6331 }],
      holdersTrend: [{ t: "2026-12-04T00:50:02.379Z", count: 92 }, { t: "2026-12-05T12:05:30.500Z", count: 6313 }],
      status: { holders: "ok", topTraders: "ok", holdersChart: "ok" },
      computed: { holderChangePct: 6761.96, holderChangeWindowMinutes: 2115, note: "App-computed." },
    },
    partial: false,
    untrustedText: { fields: ["name", "symbol"], note: "Unverified deployer text." },
    swapSymbol: "WIF",
    note: "Live CoinGecko onchain data for the token's top pool. Not investment advice.",
    attribution: "Data by CoinGecko API",
    computedDisclaimer: "App-computed — not a CoinGecko field.",
  },
  ScoutLogCard: {
    title: "Scout log · newest Solana pools",
    mode: "new",
    network: "solana",
    dataFreshness: "live",
    asOf: "2026-12-05T12:00:00.000Z",
    watchingSince: "2026-12-05T11:00:00.000Z",
    scansCompared: 4,
    lastScanAt: "2026-12-05T11:40:00.000Z",
    staleNote: null,
    status: "changes",
    events: [
      {
        at: "2026-12-05T12:00:00.000Z",
        kind: "flag_change",
        pool: 'pool name "AAA / SOL"',
        mint: "mint Test…aaaa",
        tokenMint: null,
        notes: ["flags 1 → 2", "gained: Liquidity under $10K"],
      },
    ],
    watched: [],
    note: "This scan added 1 finding(s) since the previous scan.",
    readOnlyNote: "Read-only log: nothing here is posted to the Board or anywhere else.",
    attribution: "Data by CoinGecko API",
    computedDisclaimer: "App-computed — not a CoinGecko field.",
  },
  TokenSearchCard: (anonlCatalog.data.components.TokenSearchCard as { example: CardPropsMap["TokenSearchCard"] }).example,
};

describe("AnOnL json-render catalog", () => {
  it("registers all 8 card types plus CardStack in anonlCatalog", () => {
    for (const cardType of ALL_CARD_TYPES) {
      expect(anonlCatalog.componentNames).toContain(cardType);
    }
    expect(anonlCatalog.componentNames).toContain("CardStack");
  });

  it("builds valid Specs via specFromCard and passes strict schema validation for all 8 card types", () => {
    for (const cardType of ALL_CARD_TYPES) {
      const props = SAMPLE_CARDS[cardType];
      const spec = specFromCard(cardType, props as never);
      expect(spec.root).toBe(`card-${cardType.toLowerCase()}`);
      expect(spec.elements[spec.root]?.type).toBe(cardType);

      const validation = validateAnonlSpec(spec);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);
      expect(anonlCatalog.validate(spec).success).toBe(true);
    }
  });

  it("rejects out-of-range card props cleanly", () => {
    expect(() =>
      specFromCard("BlinkSwapCard", {
        ...SAMPLE_CARDS.BlinkSwapCard,
        feeBps: 900, // exceeds 500 bps cap
      }),
    ).toThrow();

    const invalidSpec = {
      root: "bad-card",
      elements: {
        "bad-card": {
          type: "RawBinDropCard",
          props: {
            ...SAMPLE_CARDS.RawBinDropCard,
            averageRating: 9, // exceeds max 5
          },
          children: [],
        },
      },
    };
    const result = validateAnonlSpec(invalidSpec);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("groups multiple cards into a valid CardStack Spec", () => {
    const multiSpec = specFromCards(
      [
        { type: "ChartCard", props: SAMPLE_CARDS.ChartCard },
        { type: "BlinkSwapCard", props: SAMPLE_CARDS.BlinkSwapCard },
      ],
      { title: "SOL Bundle" },
    );

    expect(multiSpec.root).toBe("card-stack");
    expect(multiSpec.elements["card-stack"]?.children?.length).toBe(2);
    const validation = validateAnonlSpec(multiSpec);
    expect(validation.valid).toBe(true);
  });

  it("emits useJsonRenderMessage-compatible data-spec patch parts that reconstruct the exact Spec", () => {
    for (const cardType of ALL_CARD_TYPES) {
      const spec = specFromCard(cardType, SAMPLE_CARDS[cardType] as never);
      const patches = patchesFromSpec(spec);
      expect(patches.length).toBeGreaterThanOrEqual(2);

      const dataParts = specDataPartsFromSpec(spec);
      for (const part of dataParts) {
        expect(part.type).toBe(SPEC_DATA_PART_TYPE);
        expect(part.data.type).toBe("patch");
      }

      const messageParts = [
        { type: "text", text: `Streamed ${cardType} telemetry.` },
        ...dataParts,
      ];

      const reconstructed = buildSpecFromParts(messageParts);
      expect(reconstructed).not.toBeNull();
      expect(reconstructed?.root).toBe(spec.root);
      expect(reconstructed?.elements[spec.root]).toEqual(
        spec.elements[spec.root],
      );
      expect(getTextFromParts(messageParts)).toBe(
        `Streamed ${cardType} telemetry.`,
      );
    }
  });

  it("the PoolScanCard prompt example is a labelled saved sample with a capture time", () => {
    const example = (anonlCatalog.data.components.PoolScanCard as { example: Record<string, unknown> }).example;
    expect(example.dataFreshness).toBe("saved_sample");
    expect(example.asOf).toBe("2026-12-05T18:30:30Z");
    expect(String(example.attribution)).toContain("saved sample");
    const rows = example.rows as Array<Record<string, unknown>>;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.liquidityUsd).toBeGreaterThan(0);
    expect(rows[0]?.poolAddress).toBeTruthy();
  });

  it("generates inline prompt instructions documenting all 8 card types", () => {
    const prompt = anonlCatalog.prompt({ mode: "inline" });
    for (const cardType of ALL_CARD_TYPES) {
      expect(prompt).toContain(cardType);
    }
    expect(prompt).toContain("```spec");
  });

  it("tells the model never to write a ScoutLogCard: only the server's scout feed produces one", () => {
    const description = anonlCatalog.data.components.ScoutLogCard.description;
    expect(description).toContain("rendered only from the server's own scout feed");
    expect(description).toContain("never write one yourself");
    expect(description).toContain("never add findings");
    const prompt = anonlCatalog.prompt({ mode: "inline" });
    expect(prompt).toContain("never write one yourself, never add findings, and never say anything was posted");
  });
});

describe("AnOnL chat intent parser", () => {
  it("routes all 8 slash commands deterministically", () => {
    expect(detectChatIntent("/chart SOL 30d").kind).toBe("chart");
    expect(detectChatIntent("/chart SOL 30d").timeframe).toBe("30d");
    expect(detectChatIntent("/swap 1.5 SOL to USDC").kind).toBe("swap");
    expect(detectChatIntent("/swap 1.5 SOL to USDC").suggestedAmount).toBe(1.5);
    expect(detectChatIntent("/rwa nvidia").kind).toBe("rwa");
    expect(detectChatIntent("/rwa nvidia").rwaAssetId).toBe("nvidia");
    expect(detectChatIntent("/alpha CRCL").kind).toBe("alpha");
    expect(detectChatIntent("/bin").kind).toBe("bin");
    expect(detectChatIntent("/vault").kind).toBe("vault");
    expect(detectChatIntent("/launch CRCLAI").kind).toBe("launch");
    expect(detectChatIntent("/recap").kind).toBe("recap");
    expect(detectChatIntent("/scan").kind).toBe("scan");
  });

  it("routes natural language RWA queries and cited alpha swaps accurately", () => {
    const rwaIntent = detectChatIntent("Show me Circle stock on Solana", "rwa-stocks");
    expect(rwaIntent.kind).toBe("rwa");
    expect(rwaIntent.rwaAssetId).toBe("circle-internet-group");

    const citedIntent = detectChatIntent("Build trade from this signal", "solana-trenches", [
      { messageId: "m1", authorHandle: "anon#1234", snippet: "SOL bid" },
    ]);
    expect(citedIntent.kind).toBe("swap");
  });
});
