import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  DEFAULT_FEE_CONFIG,
  TokenLaunchSpecSchema,
  type TokenLaunchSpec,
} from "@/contracts";
import { createSqlClient } from "@/lib/db/neon";
import { cleanLine, cleanText } from "@/lib/http/text";
import { ANONL_NO_LIQUIDITY_MESSAGE, resolveAnonlMint } from "@/lib/solana/anonl-token";
import {
  isLaunchQuoteAvailable,
  QUOTE_ASSET_CONFIGS,
  QUOTE_ASSET_LIST,
  VERIFIED_ALPHA_PRESETS,
  buildLaunchBlinkUrl,
  computeCurveProgress,
  computeLaunchQuote,
  computeTransferFeeBps,
  deriveDeterministicMintAddress,
  type LaunchQuoteAsset,
  type LaunchQuoteResult,
  type PairedMarketSummary,
  type VerifiedAlphaOption,
} from "./bonding-curve";

export { VERIFIED_ALPHA_PRESETS, type PairedMarketSummary, type VerifiedAlphaOption };

function createSeededLaunch(params: {
  launchId: string;
  name: string;
  symbol: string;
  description: string;
  quoteAsset: LaunchQuoteAsset;
  creatorAnonId: string;
  creatorHandle: string;
  sourceAlphaMessageId: string;
  quoteRaisedUi: number;
  transferFeeBps?: number;
  confidentialEnabled?: boolean;
  createdAt: string;
}): TokenLaunchSpec {
  const quoteCfg = QUOTE_ASSET_CONFIGS[params.quoteAsset];
  const mintAddress = deriveDeterministicMintAddress(
    `anonl:launch:${params.launchId}:${params.symbol}`,
  );
  const transferFeeBps = computeTransferFeeBps(
    params.transferFeeBps ?? DEFAULT_FEE_CONFIG.totalFeeBps,
  );
  const snapshot = computeLaunchQuote({
    quoteAsset: params.quoteAsset,
    amountUi: 0,
    currentQuoteRaisedUi: params.quoteRaisedUi,
    transferFeeBps,
  });

  return TokenLaunchSpecSchema.parse({
    launchId: params.launchId,
    name: params.name,
    symbol: params.symbol,
    description: params.description,
    mintAddress,
    quoteAsset: params.quoteAsset,
    quoteMint: quoteCfg.mint,
    creatorAnonId: params.creatorAnonId,
    creatorHandle: params.creatorHandle,
    sourceAlphaMessageId: params.sourceAlphaMessageId,
    bondingCurveProgressPct: computeCurveProgress(
      params.quoteRaisedUi,
      quoteCfg.graduationTargetQuoteUi,
    ),
    virtualMarketCapUsd: snapshot.virtualMarketCapBeforeUsd,
    transferFeeBps,
    confidentialEnabled: params.confidentialEnabled ?? true,
    blinkUrl: buildLaunchBlinkUrl({
      launchId: params.launchId,
      quoteMint: quoteCfg.mint,
      mintAddress,
      quoteAsset: params.quoteAsset,
      symbol: params.symbol,
      transferFeeBps,
    }),
    createdAt: params.createdAt,
  });
}

export const SEEDED_LAUNCHES: TokenLaunchSpec[] = [
  createSeededLaunch({
    launchId: "launch-crcl-gap",
    name: "Circle Gap Alpha",
    symbol: "CRCLGAP",
    description:
      "Tracks NYSE vs 24/7 Solana CRCL off-hours spread surfaced on #rwa-stocks Verified Board.",
    quoteAsset: "CRCL",
    creatorAnonId: "anon-seed-8814",
    creatorHandle: "anon#8814",
    sourceAlphaMessageId: "msg-rwa-crcl-001",
    quoteRaisedUi: 248,
    transferFeeBps: 200,
    confidentialEnabled: true,
    createdAt: "2026-12-04T18:10:00.000Z",
  }),
  createSeededLaunch({
    launchId: "launch-sol-trench",
    name: "Trench Radar",
    symbol: "TRENCH",
    description:
      "Real-time Solana CoinGecko megafilter momentum token seeded by verified whale tape alpha.",
    quoteAsset: "SOL",
    creatorAnonId: "anon-seed-1905",
    creatorHandle: "anon#1905",
    sourceAlphaMessageId: "msg-sol-alpha-003",
    quoteRaisedUi: 215,
    transferFeeBps: 200,
    confidentialEnabled: true,
    createdAt: "2026-12-04T19:05:00.000Z",
  }),
  createSeededLaunch({
    launchId: "launch-nvda-tape",
    name: "Afterhours GPU",
    symbol: "AHGPU",
    description:
      "Paired directly against tokenized NVDA RWA liquidity for 24/7 AI compute narrative hedging.",
    quoteAsset: "NVDA",
    creatorAnonId: "anon-seed-4029",
    creatorHandle: "anon#4029",
    sourceAlphaMessageId: "msg-rwa-nvda-002",
    quoteRaisedUi: 196,
    transferFeeBps: 250,
    confidentialEnabled: true,
    createdAt: "2026-12-04T19:40:00.000Z",
  }),
  createSeededLaunch({
    launchId: "launch-anonl-swarm",
    name: "Swarm Keeper",
    symbol: "KEEPER",
    description:
      "Agent-operated Token-2022 launch paired to USDC, funding x402 verification bounties.",
    quoteAsset: "USDC",
    creatorAnonId: "anon-seed-3390",
    creatorHandle: "anon#3390",
    sourceAlphaMessageId: "msg-bin-verified-005",
    quoteRaisedUi: 25_620,
    transferFeeBps: 200,
    confidentialEnabled: true,
    createdAt: "2026-12-04T20:00:00.000Z",
  }),
  createSeededLaunch({
    launchId: "launch-spy-vol",
    name: "0DTE Macro Pulse",
    symbol: "0DTE",
    description:
      "StonkFun-style macro vol hedge paired to SPY RWA from Verified Board #alpha-desks.",
    quoteAsset: "SPY",
    creatorAnonId: "anon-seed-6137",
    creatorHandle: "anon#6137",
    sourceAlphaMessageId: "msg-rwa-spy-004",
    quoteRaisedUi: 34,
    transferFeeBps: 150,
    confidentialEnabled: true,
    createdAt: "2026-12-04T20:15:00.000Z",
  }),
  createSeededLaunch({
    launchId: "launch-usdc-x402",
    name: "HTTP402 Index",
    symbol: "X402",
    description:
      "USDC-paired Solana SVM micro-settlement alpha token spun out of verified x402 flow telemetry.",
    quoteAsset: "USDC",
    creatorAnonId: "anon-seed-5521",
    creatorHandle: "anon#5521",
    sourceAlphaMessageId: "msg-sol-alpha-003",
    quoteRaisedUi: 19_200,
    transferFeeBps: 200,
    confidentialEnabled: true,
    createdAt: "2026-12-04T20:22:00.000Z",
  }),
];

export const CreateLaunchInputSchema = z.object({
  name: z
    .string()
    .transform((s) => cleanLine(s, 32))
    .pipe(z.string().min(2, "Token name must be at least 2 characters").max(32)),
  symbol: z
    .string()
    .trim()
    .transform((s) => s.replace(/^\$+/, "").toUpperCase())
    .pipe(
      z
        .string()
        .min(2, "Symbol must be 2–10 characters")
        .max(10)
        .regex(/^[A-Z0-9_]+$/, "Symbol must be uppercase letters, numbers, or _"),
    ),
  description: z
    .string()
    .transform((s) => cleanText(s, 280).trim())
    .pipe(z.string().min(4, "Provide a brief alpha thesis").max(280)),
  quoteAsset: z
    .enum(["SOL", "USDC", "CRCL", "NVDA", "SPY", "ANONL"])
    .refine(isLaunchQuoteAvailable, { message: ANONL_NO_LIQUIDITY_MESSAGE }),
  sourceAlphaMessageId: z
    .string()
    .transform((s) => cleanLine(s, 120))
    .pipe(z.string().min(1).max(120))
    .optional(),
  transferFeeBps: z
    .number()
    .int()
    .min(0, "Fee cannot be negative")
    .max(500, "Max protocol transfer fee is 500 bps (5.0%)")
    .default(DEFAULT_FEE_CONFIG.totalFeeBps),
  confidentialEnabled: z.boolean().default(true),
  initialBuyQuoteUi: z.number().nonnegative().max(1_000_000).optional(),
  creatorAnonId: z
    .string()
    .transform((s) => cleanLine(s, 64))
    .pipe(z.string().min(2).max(64))
    .optional(),
  creatorHandle: z
    .string()
    .transform((s) => cleanLine(s, 32))
    .pipe(z.string().min(2).max(32))
    .optional(),
});

export type CreateLaunchInput = z.input<typeof CreateLaunchInputSchema>;

const LOCAL_STORE_FILE = path.join(
  process.cwd(),
  ".board-data",
  "launchpad-launches.json",
);

interface GlobalLaunchMemory {
  launches: Map<string, TokenLaunchSpec>;
  initialized: boolean;
}

const globalForLaunchpad = globalThis as unknown as {
  __anonlLaunchpadMemory?: GlobalLaunchMemory;
};

function getMemoryStore(): GlobalLaunchMemory {
  if (!globalForLaunchpad.__anonlLaunchpadMemory) {
    const map = new Map<string, TokenLaunchSpec>();
    for (const item of SEEDED_LAUNCHES) {
      map.set(item.launchId, item);
    }
    globalForLaunchpad.__anonlLaunchpadMemory = {
      launches: map,
      initialized: false,
    };
  }
  return globalForLaunchpad.__anonlLaunchpadMemory;
}

async function hydrateLocalDiskStore(): Promise<TokenLaunchSpec[]> {
  const mem = getMemoryStore();
  if (!mem.initialized) {
    mem.initialized = true;
    try {
      const raw = await readFile(LOCAL_STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const valid = TokenLaunchSpecSchema.safeParse(item);
          if (valid.success) {
            mem.launches.set(valid.data.launchId, valid.data);
          }
        }
      }
    } catch {
      // Local disk file may not exist yet or filesystem may be read-only; seed memory is intact.
    }
  }
  return sortLaunchesDesc(Array.from(mem.launches.values()));
}

async function persistLocalDiskStore(): Promise<void> {
  const mem = getMemoryStore();
  try {
    await mkdir(path.dirname(LOCAL_STORE_FILE), { recursive: true });
    await writeFile(
      LOCAL_STORE_FILE,
      JSON.stringify(sortLaunchesDesc(Array.from(mem.launches.values())), null, 2),
      "utf8",
    );
  } catch {
    // Non-fatal in read-only serverless runtimes; globalThis memory still retains writes.
  }
}

function sortLaunchesDesc(launches: TokenLaunchSpec[]): TokenLaunchSpec[] {
  return [...launches].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

function getValidDatabaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!url.startsWith("postgres://") && !url.startsWith("postgresql://")) {
    return null;
  }
  return url;
}

async function ensureNeonTableAndSeed(databaseUrl: string) {
  // Shared client: same Neon HTTP driver, plus the loopback-only local test endpoint seam.
  const sql = createSqlClient(databaseUrl);
  await sql`
    CREATE TABLE IF NOT EXISTS anonl_launches (
      launch_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      description TEXT NOT NULL,
      mint_address TEXT NOT NULL,
      quote_asset TEXT NOT NULL,
      quote_mint TEXT NOT NULL,
      creator_anon_id TEXT NOT NULL,
      creator_handle TEXT NOT NULL,
      source_alpha_message_id TEXT,
      bonding_curve_progress_pct NUMERIC NOT NULL DEFAULT 0,
      virtual_market_cap_usd NUMERIC NOT NULL DEFAULT 0,
      transfer_fee_bps INTEGER NOT NULL DEFAULT 200,
      confidential_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      blink_url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  const existingCountRows = await sql`SELECT COUNT(*)::int AS cnt FROM anonl_launches`;
  const count = Number((existingCountRows[0] as Record<string, unknown>)?.cnt ?? 0);
  if (count === 0) {
    for (const seed of SEEDED_LAUNCHES) {
      await sql`
        INSERT INTO anonl_launches (
          launch_id, name, symbol, description, mint_address,
          quote_asset, quote_mint, creator_anon_id, creator_handle,
          source_alpha_message_id, bonding_curve_progress_pct,
          virtual_market_cap_usd, transfer_fee_bps, confidential_enabled,
          blink_url, created_at
        ) VALUES (
          ${seed.launchId}, ${seed.name}, ${seed.symbol}, ${seed.description},
          ${seed.mintAddress}, ${seed.quoteAsset}, ${seed.quoteMint},
          ${seed.creatorAnonId}, ${seed.creatorHandle},
          ${seed.sourceAlphaMessageId ?? null}, ${seed.bondingCurveProgressPct},
          ${seed.virtualMarketCapUsd}, ${seed.transferFeeBps},
          ${seed.confidentialEnabled}, ${seed.blinkUrl}, ${seed.createdAt}
        )
        ON CONFLICT (launch_id) DO NOTHING
      `;
    }
  }
  return sql;
}

function mapDbRowToLaunch(row: Record<string, unknown>): TokenLaunchSpec | null {
  const parsed = TokenLaunchSpecSchema.safeParse({
    launchId: String(row.launch_id),
    name: String(row.name),
    symbol: String(row.symbol),
    description: String(row.description),
    mintAddress: String(row.mint_address),
    quoteAsset: String(row.quote_asset),
    quoteMint: String(row.quote_mint),
    creatorAnonId: String(row.creator_anon_id),
    creatorHandle: String(row.creator_handle),
    sourceAlphaMessageId: row.source_alpha_message_id
      ? String(row.source_alpha_message_id)
      : undefined,
    bondingCurveProgressPct: Number(row.bonding_curve_progress_pct ?? 0),
    virtualMarketCapUsd: Number(row.virtual_market_cap_usd ?? 0),
    transferFeeBps: Number(row.transfer_fee_bps ?? 200),
    confidentialEnabled: Boolean(row.confidential_enabled ?? true),
    blinkUrl: String(row.blink_url),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date().toISOString()),
  });
  return parsed.success ? parsed.data : null;
}

/** ANONL_TOKEN_MINT / NEXT_PUBLIC_CT_REWARD_MINT, defaulting to the live mainnet mint. */
export function resolveAnonlMintAddress(): string {
  return resolveAnonlMint();
}

function filterLaunches(
  launches: TokenLaunchSpec[],
  filter?: { quoteAsset?: LaunchQuoteAsset | "ALL"; query?: string },
): TokenLaunchSpec[] {
  // Hide launches paired to a quote asset with no pool (legacy $ANONL-paired rows already in a DB).
  let result = launches.filter((l) => isLaunchQuoteAvailable(l.quoteAsset));
  if (filter?.quoteAsset && filter.quoteAsset !== "ALL") {
    result = result.filter((l) => l.quoteAsset === filter.quoteAsset);
  }
  if (filter?.query?.trim()) {
    const q = filter.query.trim().toLowerCase();
    result = result.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.symbol.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        (l.sourceAlphaMessageId?.toLowerCase().includes(q) ?? false),
    );
  }
  return result;
}

export async function listLaunches(filter?: {
  quoteAsset?: LaunchQuoteAsset | "ALL";
  query?: string;
}): Promise<{
  launches: TokenLaunchSpec[];
  storageBackend: "neon_postgres" | "local_store";
}> {
  const databaseUrl = getValidDatabaseUrl();
  if (databaseUrl) {
    try {
      const sql = await ensureNeonTableAndSeed(databaseUrl);
      const rows = await sql`
        SELECT
          launch_id, name, symbol, description, mint_address,
          quote_asset, quote_mint, creator_anon_id, creator_handle,
          source_alpha_message_id, bonding_curve_progress_pct,
          virtual_market_cap_usd, transfer_fee_bps, confidential_enabled,
          blink_url, created_at
        FROM anonl_launches
        ORDER BY created_at DESC
        LIMIT 100
      `;
      const launches = rows
        .map((r) => mapDbRowToLaunch(r as Record<string, unknown>))
        .filter((item): item is TokenLaunchSpec => item !== null);
      return {
        launches: filterLaunches(launches, filter),
        storageBackend: "neon_postgres",
      };
    } catch {
      // Fall back cleanly to durable local store if Neon Postgres is unreachable.
    }
  }

  const localLaunches = await hydrateLocalDiskStore();
  return {
    launches: filterLaunches(localLaunches, filter),
    storageBackend: "local_store",
  };
}

export async function getLaunchById(
  launchId: string,
): Promise<TokenLaunchSpec | null> {
  const { launches } = await listLaunches();
  return launches.find((l) => l.launchId === launchId) ?? null;
}

export async function createLaunch(rawInput: CreateLaunchInput): Promise<{
  launch: TokenLaunchSpec;
  initialQuote: LaunchQuoteResult;
  storageBackend: "neon_postgres" | "local_store";
}> {
  const parsed = CreateLaunchInputSchema.parse(rawInput);
  const quoteCfg = QUOTE_ASSET_CONFIGS[parsed.quoteAsset];
  const quoteMint =
    parsed.quoteAsset === "ANONL" ? resolveAnonlMintAddress() : quoteCfg.mint;

  const uniqueSuffix = Math.random().toString(36).slice(2, 7);
  const slug = parsed.symbol.toLowerCase().replace(/[^a-z0-9]/g, "");
  const launchId = `launch-${slug}-${uniqueSuffix}`;
  const mintAddress = deriveDeterministicMintAddress(
    `anonl:launch:${launchId}:${parsed.symbol}:${Date.now()}`,
  );

  const initialBuy = parsed.initialBuyQuoteUi ?? 0;
  const initialQuote = computeLaunchQuote({
    quoteAsset: parsed.quoteAsset,
    amountUi: initialBuy,
    side: "buy",
    currentQuoteRaisedUi: 0,
    transferFeeBps: parsed.transferFeeBps,
  });

  const launch = TokenLaunchSpecSchema.parse({
    launchId,
    name: parsed.name,
    symbol: parsed.symbol,
    description: parsed.description,
    mintAddress,
    quoteAsset: parsed.quoteAsset,
    quoteMint,
    creatorAnonId: parsed.creatorAnonId ?? "anon-launchpad-creator",
    creatorHandle: parsed.creatorHandle ?? "anon#7742",
    sourceAlphaMessageId: parsed.sourceAlphaMessageId,
    bondingCurveProgressPct: initialQuote.curveProgressAfterPct,
    virtualMarketCapUsd: initialQuote.virtualMarketCapAfterUsd,
    transferFeeBps: parsed.transferFeeBps,
    confidentialEnabled: parsed.confidentialEnabled,
    blinkUrl: buildLaunchBlinkUrl({
      launchId,
      quoteMint,
      mintAddress,
      quoteAsset: parsed.quoteAsset,
      symbol: parsed.symbol,
      transferFeeBps: parsed.transferFeeBps,
    }),
    createdAt: new Date().toISOString(),
  });

  const databaseUrl = getValidDatabaseUrl();
  if (databaseUrl) {
    try {
      const sql = await ensureNeonTableAndSeed(databaseUrl);
      await sql`
        INSERT INTO anonl_launches (
          launch_id, name, symbol, description, mint_address,
          quote_asset, quote_mint, creator_anon_id, creator_handle,
          source_alpha_message_id, bonding_curve_progress_pct,
          virtual_market_cap_usd, transfer_fee_bps, confidential_enabled,
          blink_url, created_at
        ) VALUES (
          ${launch.launchId}, ${launch.name}, ${launch.symbol}, ${launch.description},
          ${launch.mintAddress}, ${launch.quoteAsset}, ${launch.quoteMint},
          ${launch.creatorAnonId}, ${launch.creatorHandle},
          ${launch.sourceAlphaMessageId ?? null}, ${launch.bondingCurveProgressPct},
          ${launch.virtualMarketCapUsd}, ${launch.transferFeeBps},
          ${launch.confidentialEnabled}, ${launch.blinkUrl}, ${launch.createdAt}
        )
      `;
      return {
        launch,
        initialQuote,
        storageBackend: "neon_postgres",
      };
    } catch {
      // Fall back to local store on DB failure.
    }
  }

  await hydrateLocalDiskStore();
  const mem = getMemoryStore();
  mem.launches.set(launch.launchId, launch);
  await persistLocalDiskStore();

  return {
    launch,
    initialQuote,
    storageBackend: "local_store",
  };
}

export function getPairedMarketsSummary(
  launches: TokenLaunchSpec[],
): PairedMarketSummary[] {
  const anonlMint = resolveAnonlMintAddress();
  return QUOTE_ASSET_LIST.map((cfg) => {
    const matching = launches.filter((l) => l.quoteAsset === cfg.symbol);
    const totalVirtualMarketCapUsd = matching.reduce(
      (acc, l) => acc + l.virtualMarketCapUsd,
      0,
    );
    const avgProgressPct =
      matching.length > 0
        ? Number(
            (
              matching.reduce((acc, l) => acc + l.bondingCurveProgressPct, 0) /
              matching.length
            ).toFixed(2),
          )
        : 0;
    const quoteAvailable = isLaunchQuoteAvailable(cfg.symbol);
    return {
      quoteAsset: cfg.symbol,
      name: cfg.name,
      mint: cfg.symbol === "ANONL" ? anonlMint : cfg.mint,
      coingeckoId: cfg.coingeckoId,
      isRwa: cfg.isRwa,
      // Never publish a price for a quote asset without a pool.
      referencePriceUsd: quoteAvailable ? cfg.referencePriceUsd : null,
      graduationTargetQuoteUi: quoteAvailable ? cfg.graduationTargetQuoteUi : null,
      quoteAvailable,
      ...(quoteAvailable ? {} : { unavailableReason: ANONL_NO_LIQUIDITY_MESSAGE }),
      launchCount: matching.length,
      totalVirtualMarketCapUsd: Number(totalVirtualMarketCapUsd.toFixed(2)),
      avgProgressPct,
    };
  });
}
