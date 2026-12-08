import {
  defineCatalog,
  SPEC_DATA_PART,
  SPEC_DATA_PART_TYPE,
  validateSpec,
  type JsonPatch,
  type Spec,
  type SpecDataPart,
  type SpecValidationIssues,
} from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";
import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { ILLUSTRATIVE_RECAP_FIGURES, ILLUSTRATIVE_TRADE_RECAP_SIGNATURE } from "./sample-labels";
import { SAMPLE_RWA_CARDS } from "./rwa-card";
import { markBlinkOutput } from "./blink-quote";
import { POOL_SCAN_COMPUTED_DISCLAIMER, PoolScanCardPropsSchema, type PoolScanCardProps } from "./pool-scan-card";
import { SCOUT_LOG_READ_ONLY_NOTE, ScoutLogCardPropsSchema, type ScoutLogCardProps } from "./scout-log-card";
import { DOSSIER_UNTRUSTED_TEXT, TokenDossierCardPropsSchema, type TokenDossierCardProps } from "./token-dossier-card";
import {
  TOKEN_SEARCH_IDENTITY_NOTE,
  TOKEN_SEARCH_RANKING_RULE,
  TOKEN_SEARCH_UNTRUSTED_TEXT,
  TokenSearchCardPropsSchema,
  type TokenSearchCardProps,
} from "./token-search-card";
import {
  GEN_UI_CARD_SCHEMAS,
  type BlinkSwapCardProps,
  type ChartCardProps,
  type ConfidentialVaultCardProps,
  type NewsTweetCardProps,
  type RawBinDropCardProps,
  type RwaBreakdownCardProps,
  type TokenLaunchCardProps,
  type TradeRecapCardProps,
} from "@/contracts/cards";

export { SPEC_DATA_PART, SPEC_DATA_PART_TYPE };

export const CardStackPropsSchema = z.object({
  title: z.string().optional(),
  subtitle: z.string().optional(),
  gap: z.enum(["sm", "md"]).default("md"),
  /**
   * One button under the heading that opens a token dossier (`/token <mint>`). The keyless
   * "not looked up" reply uses it to offer the saved sample, which is a different token.
   */
  inspectAction: z
    .object({
      mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
      label: z.string().min(1).max(80),
    })
    .optional(),
});

export type CardStackProps = z.infer<typeof CardStackPropsSchema>;

export const ALL_CARD_TYPES = [
  "ChartCard",
  "BlinkSwapCard",
  "TradeRecapCard",
  "NewsTweetCard",
  "RwaBreakdownCard",
  "ConfidentialVaultCard",
  "RawBinDropCard",
  "TokenLaunchCard",
  "PoolScanCard",
  "TokenDossierCard",
  "ScoutLogCard",
  "TokenSearchCard",
] as const;

export type CardType = (typeof ALL_CARD_TYPES)[number];

export interface CardPropsMap {
  ChartCard: ChartCardProps;
  BlinkSwapCard: BlinkSwapCardProps;
  TradeRecapCard: TradeRecapCardProps;
  NewsTweetCard: NewsTweetCardProps;
  RwaBreakdownCard: RwaBreakdownCardProps;
  ConfidentialVaultCard: ConfidentialVaultCardProps;
  RawBinDropCard: RawBinDropCardProps;
  TokenLaunchCard: TokenLaunchCardProps;
  PoolScanCard: PoolScanCardProps;
  TokenDossierCard: TokenDossierCardProps;
  ScoutLogCard: ScoutLogCardProps;
  TokenSearchCard: TokenSearchCardProps;
}

/**
 * Frozen contract schemas plus cards defined outside src/contracts (PoolScanCard, TokenDossierCard,
 * ScoutLogCard, TokenSearchCard).
 * Every spec builder and validator in this file reads from this map.
 */
export const CARD_PROPS_SCHEMAS = {
  ...GEN_UI_CARD_SCHEMAS,
  PoolScanCard: PoolScanCardPropsSchema,
  TokenDossierCard: TokenDossierCardPropsSchema,
  ScoutLogCard: ScoutLogCardPropsSchema,
  TokenSearchCard: TokenSearchCardPropsSchema,
} as const;

export type AnyCardPayload = {
  [K in CardType]: { type: K; props: CardPropsMap[K] };
}[CardType];

export const anonlCatalog = defineCatalog(schema, {
  components: {
    CardStack: {
      props: CardStackPropsSchema,
      slots: ["default"],
      description:
        "Vertical stack container grouping multiple inline AnOnL.fun generative cards with optional heading.",
      example: {
        title: "Solana Alpha Bundle",
        subtitle: "Live market chart + executable Blink",
        gap: "md",
      },
    },
    ChartCard: {
      props: GEN_UI_CARD_SCHEMAS.ChartCard,
      slots: [],
      description:
        "Interactive SVG price chart with timeframe tabs (24h/7d/30d/90d), USD price/delta, and CoinGecko attribution. Rendered only from getChartData's output for the same coin: copy its props unchanged. A chart you write yourself is replaced by an unavailable stub.",
      example: {
        title: "Solana (SOL)",
        symbol: "SOL",
        coinId: "solana",
        solanaMint: "So11111111111111111111111111111111111111112",
        timeframe: "7d",
        currentPriceUsd: 55.6,
        changePct: 8.42,
        points: [
          { ts: 1733011200000, price: 51.26 },
          { ts: 1733097600000, price: 52.54 },
          { ts: 1733184000000, price: 55.6 },
        ],
        // Not CHART_LIVE_ATTRIBUTION: a model that copies this example gets no LIVE badge.
        attribution: "Example shape only, not data: copy every prop from getChartData",
      },
    },
    BlinkSwapCard: {
      props: GEN_UI_CARD_SCHEMAS.BlinkSwapCard,
      slots: [],
      description:
        "Solana Blink with a sourced output estimate, fee split, referral discount, and cited alpha sources. Preserve the estimate source from the tool.",
      example: {
        cardId: "blink-sol-usdc-demo",
        title: "Swap SOL -> USDC via Jupiter Blink",
        inputMint: "So11111111111111111111111111111111111111112",
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        inputSymbol: "SOL",
        outputSymbol: "USDC",
        suggestedAmount: 0.5,
        estimatedOutUi: markBlinkOutput("95.46 USDC", "sample"),
        priceImpactPct: 0.08,
        feeBps: 200,
        protocolBps: 100,
        creatorBps: 50,
        alphaBps: 50,
        creatorHandle: "anon#7F2A",
        contextSources: [],
        blinkUrl: "http://localhost:3000/blink/blink-sol-usdc-demo",
        referralApplied: false,
      },
    },
    TradeRecapCard: {
      props: GEN_UI_CARD_SCHEMAS.TradeRecapCard,
      slots: [],
      description:
        "Solana swap fee receipt: realized PnL delta and exact fee distribution breakdown. A non-signature txSignature marks an illustrative sample (badge shown, no explorer link).",
      example: {
        txSignature: ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
        traderHandle: "anon#4C19",
        pair: "SOL/USDC",
        inAmountUi: "2.50 SOL",
        outAmountUi: "139.00 USDC",
        realizedPnlUsd: ILLUSTRATIVE_RECAP_FIGURES.realizedPnlUsd,
        feePaidUsd: 2.78,
        protocolEarnedUsd: 1.39,
        creatorEarnedUsd: 0.70,
        alphaContributorsEarnedUsd: 0.69,
        referrerEarnedUsd: 0,
        explorerUrl: "",
      },
    },
    NewsTweetCard: {
      props: GEN_UI_CARD_SCHEMAS.NewsTweetCard,
      slots: [],
      description:
        "X/News alpha card with relatedCoinIds price delta since publication, app-computed conviction score disclaimer, and Cite as Alpha action.",
      example: {
        itemId: "alpha-crcl-solana-1",
        authorLabel: "Solana RWA Tape",
        handle: "@solanarwa_desk",
        headline: "Circle CRCL tokenized equity liquidity surges on Solana DEX pools",
        body: "Off-hours CRCL Mint volume crossed $14.2M with tight spreads on Meteora & Jupiter routing.",
        relatedCoinIds: ["circle-internet-group", "solana"],
        solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
        symbol: "CRCL",
        priceDeltaSincePostPct: 4.65,
        convictionScore: 84,
        publishedAt: "2026-12-04T19:45:00.000Z",
        disclaimer:
          "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
      },
    },
    RwaBreakdownCard: {
      props: GEN_UI_CARD_SCHEMAS.RwaBreakdownCard,
      slots: [],
      description:
        "Tokenized equities and RWA breakdown card (defaulting to Circle CRCL, plus NVDA, TSLA, SPY, QQQ, Gold) with Solana issuer counts and NYSE session split.",
      example: SAMPLE_RWA_CARDS["circle-internet-group"],
    },
    ConfidentialVaultCard: {
      props: GEN_UI_CARD_SCHEMAS.ConfidentialVaultCard,
      slots: [],
      description:
        "Token-2022 Confidential Transfers balance card with encrypted pending/available ciphertexts and shielded reward claims.",
      example: {
        mint: ANONL_MAINNET_MINT,
        symbol: "ANONL",
        publicBalanceUi: 12500,
        pendingCiphertextPreview: "0x8f3a91c4...e012b7",
        availableCiphertextPreview: "0x4c19d802...9a77fe",
        claimableRewardUi: 420.5,
        note: "Token-2022 Confidential Transfer module",
      },
    },
    RawBinDropCard: {
      props: GEN_UI_CARD_SCHEMAS.RawBinDropCard,
      slots: [],
      description:
        "Encrypted Raw Bin drop card with CID hash, $0.01 unlock price, quarantine status, 3-Way Pay unlock, and Pass/Fail moderator review.",
      example: {
        submissionId: "bin-drop-001",
        title: "Solana MEV & RWA Orderflow Cluster Snapshot",
        authorHandle: "anon#9A4E",
        contentType: "json",
        cid: "ar://rAwB1nC1d9a4eSolanaMevClusterV2",
        previewSummary:
          "Encrypted JSON bundle mapping 14 smart-money wallets accumulating CRCL and SOL ahead of NYSE close.",
        unlockPriceUsd: 0.01,
        status: "quarantined",
        averageRating: 4.5,
      },
    },
    TokenLaunchCard: {
      props: GEN_UI_CARD_SCHEMAS.TokenLaunchCard,
      slots: [],
      description:
        "StonkFun-inspired Token-2022 bonding curve launch card paired to SOL, USDC, CRCL, or ANONL with instant Blink Buy.",
      example: {
        launchId: "launch-crcl-alpha-1",
        name: "Circle Alpha Agent Index",
        symbol: "CRCLAI",
        quoteAsset: "CRCL",
        mintAddress: "LaUnChToken2022CrclAi11111111111111111111111",
        bondingCurveProgressPct: 68.4,
        virtualMarketCapUsd: 47250,
        creatorHandle: "anon#3E8B",
        blinkUrl: "http://localhost:3000/blink/launch-crcl-alpha-1",
      },
    },
    PoolScanCard: {
      props: PoolScanCardPropsSchema,
      slots: [],
      description:
        "Long-tail Solana pool scanner (newest or trending CoinGecko onchain pools, checks=good_gt_score). Each row: pair, pool age, liquidity, 24h volume, mint/freeze authority status, top-10 holder share and an app-computed red-flag tag. Copy rows from the tool verbatim; never add pools, prices or advice. A swap button appears only on rows the verified Blink path supports.",
      example: {
        title: "Solana pools · saved sample",
        mode: "new",
        network: "solana",
        checksUsed: "good_gt_score",
        dataFreshness: "saved_sample",
        asOf: "2026-12-05T18:30:30Z",
        rows: [
          {
            pair: "ACR / SOL",
            dexName: "PumpSwap",
            poolAddress: "Hqqjq5b2K77keZWy3aXpxNFPkQD2TAjUh2WTiC25GgwY",
            tokenSymbol: "ACR",
            tokenMint: "381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump",
            poolCreatedAt: "2026-12-05T17:39:32Z",
            liquidityUsd: 575023.0638,
            volume24hUsd: 283126.893542552,
            mintAuthority: "revoked",
            freezeAuthority: "revoked",
            top10HoldersPct: 9.965,
            holdersCount: 128,
            riskTag: "no_flags",
            flags: [],
            swapSymbol: null,
          },
        ],
        note: "Saved sample, not live.",
        attribution: "Data by CoinGecko API · saved sample",
        computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
      },
    },
    TokenDossierCard: {
      props: TokenDossierCardPropsSchema,
      slots: [],
      description:
        "Drill-down for one Solana token mint from CoinGecko onchain data: top pool, price candles, liquidity, 24h volume, FDV, pool age, mint/freeze authority, holder concentration, socials, recent trades and the same six app-computed red-flag checks as PoolScanCard. Copy the getTokenDossier tool output verbatim; never add figures, predictions or advice. A swap button appears only for live data on a mint the verified Blink path supports.",
      example: {
        title: "Token dossier · saved sample (WIF)",
        network: "solana",
        requestedMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
        mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
        symbol: "WIF",
        name: "dogwifhat",
        dataFreshness: "saved_sample",
        asOf: null,
        pool: null,
        candleTimeframe: "1h",
        candles: [],
        trades: [],
        mintAuthority: "unknown",
        freezeAuthority: "unknown",
        top10HoldersPct: null,
        holdersCount: null,
        socials: { websites: [], twitterHandle: null, telegramHandle: null, discordUrl: null },
        riskTag: "unchecked",
        flags: [],
        flagChecks: 6,
        missing: [],
        holdersTraders: null,
        poolPick: { skipped: 0, rule: "Top pool: CoinGecko's first pool for this token." },
        partial: false,
        untrustedText: { fields: [...DOSSIER_UNTRUSTED_TEXT.fields], note: DOSSIER_UNTRUSTED_TEXT.note },
        swapSymbol: null,
        note: "Saved sample, not live.",
        attribution: "Data by CoinGecko API · saved sample",
        computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
      },
    },
    ScoutLogCard: {
      props: ScoutLogCardPropsSchema,
      slots: [],
      description:
        "Read-only scout log for /scout: what changed between the server's live long-tail Solana pool scans (new pools, flags gained or lost, material liquidity or 24h volume moves). It is rendered only from the server's own scout feed; never write one yourself, never add findings, and never say anything was posted.",
      example: {
        title: "Scout log · saved sample",
        mode: "new",
        network: "solana",
        dataFreshness: "saved_sample",
        asOf: null,
        watchingSince: null,
        scansCompared: 0,
        lastScanAt: null,
        staleNote: null,
        status: "not_live",
        events: [],
        watched: [],
        note: "Saved sample, not live: nothing was compared.",
        readOnlyNote: SCOUT_LOG_READ_ONLY_NOTE,
        attribution: "Data by CoinGecko API · saved sample",
        computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
      },
    },
    TokenSearchCard: {
      props: TokenSearchCardPropsSchema,
      slots: [],
      description:
        "Candidates for a Solana token name or ticker (/token <name>, 'what about moodeng'): each row is a different mint with its deepest pool's liquidity, 24h volume and pool age from CoinGecko onchain search, and an Inspect button that opens that mint's dossier. Names and tickers are not unique; the mint is the identity. It is rendered only from the server's own search; never write one yourself, never pick a candidate for the user and never add rows.",
      example: {
        title: "Token search · popcat",
        network: "solana",
        query: "popcat",
        dataFreshness: "live",
        asOf: "2026-12-08T00:00:00.000Z",
        candidates: [
          {
            mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
            symbol: "POPCAT",
            name: "POPCAT",
            coingeckoCoinId: "popcat",
            poolAddress: "FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo",
            poolName: "POPCAT / SOL",
            dexId: "raydium",
            liquidityUsd: 1963009.79,
            volume24hUsd: 114996.5,
            poolCreatedAt: "2023-12-12T22:00:11Z",
            poolsInResults: 17,
            liquidityUnbacked: false,
            sameTickerCount: 3,
          },
        ],
        totalCandidates: 5,
        identityNote: TOKEN_SEARCH_IDENTITY_NOTE,
        rankingRule: TOKEN_SEARCH_RANKING_RULE,
        untrustedText: { fields: [...TOKEN_SEARCH_UNTRUSTED_TEXT.fields], note: TOKEN_SEARCH_UNTRUSTED_TEXT.note },
        note: "Live CoinGecko search results for popcat on Solana. Not investment advice.",
        attribution: "Data by CoinGecko API",
        computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
      },
    },
  },
  actions: {
    executeBlinkSwap: {
      params: z.object({
        cardId: z.string(),
        amount: z.number().positive(),
        rail: z.enum(["crypto", "x402", "anonl_credits"]).default("crypto"),
      }),
      description: "Open swap preparation and payment options for a Solana Blink.",
    },
    citeAlphaSource: {
      params: z.object({
        itemId: z.string(),
        headline: z.string(),
        symbol: z.string().optional(),
      }),
      description: "Cite an alpha item to compose an attribution-linked Blink swap card.",
    },
    unlockRawBin: {
      params: z.object({
        submissionId: z.string(),
        rail: z.enum(["crypto", "x402", "anonl_credits"]).default("x402"),
      }),
      description: "Unlock an encrypted Raw Bin submission using 3-Way Pay.",
    },
    verifyRawBin: {
      params: z.object({
        submissionId: z.string(),
        verdict: z.enum(["pass", "fail"]),
        rating: z.number().int().min(1).max(5),
        comment: z.string().max(500).optional(),
      }),
      description: "Submit a Pass/Fail moderator verdict and rating for a Raw Bin submission.",
    },
    confidentialVaultOp: {
      params: z.object({
        action: z.enum([
          "deposit",
          "apply_pending",
          "claim_rewards",
          "confidential_transfer",
        ]),
        mint: z.string(),
        amountUi: z.number().nonnegative().optional(),
        recipient: z.string().optional(),
      }),
      description: "Execute a Token-2022 Confidential Transfer lifecycle operation.",
    },
    buyTokenLaunch: {
      params: z.object({
        launchId: z.string(),
        amount: z.number().positive(),
        quoteAsset: z.string(),
      }),
      description: "Buy into a Token-2022 bonding curve launch via Blink.",
    },
  },
});

export type AnonlCatalog = typeof anonlCatalog;

/**
 * Build a validated flat @json-render Spec from a single card type and props.
 */
export function specFromCard<K extends CardType>(
  type: K,
  props: CardPropsMap[K],
  options?: { key?: string; state?: Record<string, unknown> },
): Spec {
  const schemaForType = CARD_PROPS_SCHEMAS[type] as unknown as z.ZodType<
    CardPropsMap[K]
  >;
  const parsedProps = schemaForType.parse(props);
  const key = options?.key ?? `card-${type.toLowerCase()}`;

  return {
    root: key,
    elements: {
      [key]: {
        type,
        props: parsedProps as unknown as Record<string, unknown>,
        children: [],
      },
    },
    ...(options?.state ? { state: options.state } : {}),
  };
}

/**
 * Build a validated flat @json-render Spec from one or multiple cards.
 */
export function specFromCards(
  cards: AnyCardPayload[],
  options?: { title?: string; subtitle?: string; gap?: "sm" | "md" },
): Spec {
  if (cards.length === 0) {
    throw new Error("specFromCards requires at least one card");
  }
  if (cards.length === 1) {
    const [single] = cards;
    return specFromCard(single.type, single.props as never);
  }

  const rootKey = "card-stack";
  const childKeys: string[] = [];
  const elements: Spec["elements"] = {};

  cards.forEach((card, index) => {
    const childKey = `card-${index}-${card.type.toLowerCase()}`;
    const schemaForType = CARD_PROPS_SCHEMAS[card.type] as z.ZodType<unknown>;
    const parsedProps = schemaForType.parse(card.props) as Record<string, unknown>;
    childKeys.push(childKey);
    elements[childKey] = {
      type: card.type,
      props: parsedProps,
      children: [],
    };
  });

  elements[rootKey] = {
    type: "CardStack",
    props: CardStackPropsSchema.parse({
      title: options?.title,
      subtitle: options?.subtitle,
      gap: options?.gap ?? "md",
    }),
    children: childKeys,
  };

  return {
    root: rootKey,
    elements,
  };
}

/**
 * Convert a Spec into progressive RFC 6902 JSON Patch operations for streaming.
 */
export function patchesFromSpec(spec: Spec): JsonPatch[] {
  const patches: JsonPatch[] = [
    { op: "add", path: "/root", value: spec.root },
  ];

  for (const [key, element] of Object.entries(spec.elements)) {
    patches.push({
      op: "add",
      path: `/elements/${key}`,
      value: element,
    });
  }

  if (spec.state && Object.keys(spec.state).length > 0) {
    patches.push({
      op: "add",
      path: "/state",
      value: spec.state,
    });
  }

  return patches;
}

export interface SpecStreamPart {
  type: typeof SPEC_DATA_PART_TYPE;
  data: SpecDataPart;
}

/**
 * Emit AI SDK v7 / useJsonRenderMessage()-compatible `data-spec` patch parts.
 */
export function specDataPartsFromSpec(spec: Spec): SpecStreamPart[] {
  return patchesFromSpec(spec).map((patch) => ({
    type: SPEC_DATA_PART_TYPE,
    data: { type: "patch", patch },
  }));
}

export function isCardType(type: string): type is CardType {
  return (ALL_CARD_TYPES as readonly string[]).includes(type);
}

/**
 * Validate structural integrity AND every element's card props against CARD_PROPS_SCHEMAS.
 */
export function validateAnonlSpec(spec: Spec): {
  valid: boolean;
  structural: SpecValidationIssues;
  errors: string[];
} {
  const errors: string[] = [];
  const structural = validateSpec(spec);

  if (!structural.valid) {
    for (const issue of structural.issues) {
      if (issue.severity === "error") {
        errors.push(issue.message);
      }
    }
  }

  const catalogResult = anonlCatalog.validate(spec);
  if (!catalogResult.success && catalogResult.error) {
    errors.push(catalogResult.error.message);
  }

  for (const [key, element] of Object.entries(spec.elements ?? {})) {
    if (element.type === "CardStack") {
      const parsed = CardStackPropsSchema.safeParse(element.props);
      if (!parsed.success) {
        errors.push(`Element "${key}" (CardStack): ${parsed.error.message}`);
      }
      continue;
    }

    if (!isCardType(element.type)) {
      errors.push(`Element "${key}" has unknown component type "${element.type}"`);
      continue;
    }

    const schemaForType = CARD_PROPS_SCHEMAS[element.type] as z.ZodType<unknown>;
    const parsed = schemaForType.safeParse(element.props);
    if (!parsed.success) {
      errors.push(`Element "${key}" (${element.type}): ${parsed.error.message}`);
    }
  }

  return {
    valid: errors.length === 0,
    structural,
    errors,
  };
}
