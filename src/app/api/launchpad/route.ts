import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  FLAGSHIP_ANONL_TOKENOMICS,
  computeLaunchQuote,
  isLaunchQuoteAvailable,
  type LaunchQuoteAsset,
} from "@/lib/launchpad/bonding-curve";
import {
  CreateLaunchInputSchema,
  VERIFIED_ALPHA_PRESETS,
  createLaunch,
  getPairedMarketsSummary,
  listLaunches,
  resolveAnonlMintAddress,
} from "@/lib/launchpad/store";

export const dynamic = "force-dynamic";

const QuoteAssetFilterSchema = z.enum([
  "ALL",
  "SOL",
  "USDC",
  "CRCL",
  "NVDA",
  "SPY",
  "ANONL",
]);

const ATTRIBUTION = {
  provider: "CoinGecko" as const,
  url: "https://www.coingecko.com",
  sourceLabel: "Data by CoinGecko API",
  computedDisclaimer:
    "Bonding curve valuations & virtual market caps are app-computed — not a CoinGecko field.",
};

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawQuoteAsset = searchParams.get("quoteAsset") ?? "ALL";
    const quoteFilterParsed = QuoteAssetFilterSchema.safeParse(rawQuoteAsset);
    const quoteAsset: LaunchQuoteAsset | "ALL" = quoteFilterParsed.success
      ? quoteFilterParsed.data
      : "ALL";
    const query = searchParams.get("q") ?? undefined;

    const { launches: allLaunches, storageBackend } = await listLaunches();
    const filteredLaunches =
      quoteAsset === "ALL" && !query
        ? allLaunches
        : (await listLaunches({ quoteAsset, query })).launches;

    const pairedMarkets = getPairedMarketsSummary(allLaunches);

    // Optional bonding-curve quote preview over GET query params
    const previewAssetParam = searchParams.get("previewQuoteAsset");
    const previewAmountParam = searchParams.get("amountUi");
    let curvePreview = null;
    if (previewAssetParam && previewAmountParam) {
      const parsedPair = QuoteAssetFilterSchema.exclude(["ALL"]).safeParse(
        previewAssetParam,
      );
      const amountUi = Number(previewAmountParam);
      if (parsedPair.success && isLaunchQuoteAvailable(parsedPair.data) && Number.isFinite(amountUi) && amountUi >= 0) {
        curvePreview = computeLaunchQuote({
          quoteAsset: parsedPair.data,
          amountUi,
          side: searchParams.get("side") === "sell" ? "sell" : "buy",
          currentQuoteRaisedUi: Number(searchParams.get("raisedUi") ?? 0),
          transferFeeBps: searchParams.get("feeBps")
            ? Number(searchParams.get("feeBps"))
            : undefined,
          hasReferralDiscount: searchParams.get("refDiscount") === "true",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      tokenomics: {
        ...FLAGSHIP_ANONL_TOKENOMICS,
        mintAddress: resolveAnonlMintAddress(),
      },
      launches: filteredLaunches,
      pairedMarkets,
      verifiedAlphaPresets: VERIFIED_ALPHA_PRESETS,
      storageBackend,
      curvePreview,
      attribution: ATTRIBUTION,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to load launchpad state",
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body" },
      { status: 400 },
    );
  }

  const parsed = CreateLaunchInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Invalid Token-2022 launch payload",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const result = await createLaunch(parsed.data);
    return NextResponse.json(
      {
        ok: true,
        launch: result.launch,
        blinkUrl: result.launch.blinkUrl,
        initialQuote: result.initialQuote,
        storageBackend: result.storageBackend,
        attribution: ATTRIBUTION,
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Failed to create launch",
      },
      { status: 500 },
    );
  }
}
