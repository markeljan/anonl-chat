import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import { readJsonObject } from "@/lib/http/read-json-object";
import { logInternalError } from "@/lib/http/safe-error";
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
import { LAUNCH_SOURCE_LABEL } from "@/lib/launchpad/attribution";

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

const quoteAmount = z.coerce.number().nonnegative().max(Number.MAX_SAFE_INTEGER);
const quoteQuery = z.object({
  previewQuoteAsset: QuoteAssetFilterSchema.exclude(["ALL"]),
  amountUi: quoteAmount,
  raisedUi: quoteAmount.optional(),
  feeBps: z.coerce.number().int().min(0).max(500).optional(),
  side: z.enum(["buy", "sell"]).optional(),
  refDiscount: z.enum(["true", "false"]).optional(),
});

const ATTRIBUTION = {
  provider: "CoinGecko" as const,
  url: "https://www.coingecko.com",
  // Scoped like the launch card: only the saved quote price comes from CoinGecko.
  sourceLabel: LAUNCH_SOURCE_LABEL,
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
    let curvePreview = null;
    if (searchParams.has("previewQuoteAsset") || searchParams.has("amountUi")) {
      const preview = quoteQuery.safeParse(Object.fromEntries(searchParams));
      if (!preview.success) {
        return NextResponse.json({ ok: false, error: "Invalid launch quote parameters" }, { status: 400 });
      }
      const { previewQuoteAsset, amountUi, raisedUi, feeBps, side, refDiscount } = preview.data;
      if (isLaunchQuoteAvailable(previewQuoteAsset)) {
        curvePreview = computeLaunchQuote({
          quoteAsset: previewQuoteAsset, amountUi, side, currentQuoteRaisedUi: raisedUi,
          transferFeeBps: feeBps, hasReferralDiscount: refDiscount === "true",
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
    // Launch storage, CoinGecko and Jupiter errors can carry hostnames, SQL or upstream bodies.
    const errorId = logInternalError("launchpad.get", error);
    return NextResponse.json(
      { ok: false, error: "Failed to load launchpad state", errorId },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const limited = rateLimited(request, RATE_LIMITS.launchpadCreate);
  if (limited) return limited;

  const rawBody = await readJsonObject(request);
  if (!rawBody) {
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
    const errorId = logInternalError("launchpad.post", error);
    return NextResponse.json(
      { ok: false, error: "Failed to create launch", errorId },
      { status: 500 },
    );
  }
}
