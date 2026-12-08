import { afterEach, describe, expect, mock, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER } from "@/lib/ai/pool-scan-card";
import type { TokenDossierCardProps } from "@/lib/ai/token-dossier-card";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";
import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { DossierQuoteResult, requestDossierQuote } from "./DossierQuotePreview";
import { TokenDossierCard } from "./TokenDossierCard";

const MINT = "381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump";
const dossier: TokenDossierCardProps = {
  title: "Token dossier · ACR",
  network: "solana",
  requestedMint: MINT,
  mint: MINT,
  symbol: "ACR",
  name: "ACR",
  dataFreshness: "live",
  asOf: "2026-12-08T05:00:00Z",
  pool: null,
  candleTimeframe: "1h",
  candles: [],
  trades: [],
  mintAuthority: "revoked",
  freezeAuthority: "revoked",
  top10HoldersPct: null,
  holdersCount: null,
  socials: { websites: [], twitterHandle: null, telegramHandle: null, discordUrl: null },
  riskTag: "unchecked",
  flags: [],
  flagChecks: POOL_FLAG_CHECKS,
  missing: [],
  poolPick: { skipped: 0, rule: "Deepest backed pool" },
  holdersTraders: null,
  partial: false,
  untrustedText: { fields: [], note: "" },
  swapSymbol: null,
  note: "Live CoinGecko onchain dossier.",
  attribution: "Data by CoinGecko API",
  computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
};

const quote = {
  routeFound: true,
  amountSol: 0.5,
  expectedOut: "12419.897654",
  minOut: "12295.698677",
  outAmountBaseUnits: "12419897654",
  minOutAmountBaseUnits: "12295698677",
  slippageBps: 100,
  priceImpactPct: 0.0723,
  routeLabels: ["Raydium", '<a href="/api/x402/swap">Swap</a>'],
  quotedAt: "2026-12-08T05:49:15.754Z",
  blinkUrl: "https://example.com/execute",
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubFetch(response: Response) {
  const fetchMock = mock<(input: RequestInfo | URL) => Promise<Response>>(async () => response);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function renderDossier(overrides: Partial<TokenDossierCardProps> = {}) {
  return renderToStaticMarkup(<TokenDossierCard {...dossier} {...overrides} onBuildBlink={() => {}} />);
}

async function renderAnswer(response: Response) {
  const fetchMock = stubFetch(response);
  const result = await requestDossierQuote(MINT, "0.5");
  expect(fetchMock.mock.calls).toEqual([[`/api/agents/quote-preview?mint=${MINT}&amountSol=0.5`]]);
  return renderToStaticMarkup(<DossierQuoteResult result={result} symbol="ACR" />);
}

describe("read-only dossier quote", () => {
  test("renders a keyboard-accessible button for live unlisted dossiers without fetching on render", () => {
    const fetchMock = stubFetch(Response.json(quote));
    const html = renderDossier();
    expect(html).toMatch(/<button type="button"[^>]*>Preview a quote<\/button>/);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("AnOnL.fun builds no transaction for unlisted mints and charges no fee");
    expect(html).toContain("<option value=\"0.1\" selected=\"\">0.1 SOL</option>");
    expect(html).not.toMatch(/Build .*swap Blink|(?:href|action)="[^"]*\/api\/(?:actions|x402)\b/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("omits the control for samples, partly saved data, the catalog and the flagship mint", () => {
    for (const overrides of [
      { dataFreshness: "saved_sample" },
      { dataFreshness: "partly_saved" },
      { mint: SWAP_ASSETS.WIF.mint, symbol: "WIF", swapSymbol: "WIF" },
      { mint: ANONL_MAINNET_MINT },
      { symbol: "$ANONL" },
    ] satisfies Partial<TokenDossierCardProps>[]) {
      expect(renderDossier(overrides)).not.toContain("Preview a quote");
    }
  });

  test("shows Jupiter's exact figures, UTC time, and text-only venues without executable markup", async () => {
    const html = await renderAnswer(Response.json(quote));
    for (const text of [
      "Expected output for 0.5 SOL", "12419.897654 ACR", "Minimum after 1% slippage",
      "12295.698677 ACR", "0.0723%", "Raydium · &lt;a href=", "2026-12-08 05:49:15 UTC",
      "Live quote from Jupiter · not CoinGecko data",
    ]) expect(html).toContain(text);
    expect(html).not.toMatch(/<(?:button|a|form)\b/);
    expect(html).not.toContain("https://example.com/execute");
  });

  test("shows base units and labels unread decimals without turning missing impact into zero", async () => {
    const html = await renderAnswer(Response.json({ ...quote, expectedOut: null, minOut: null, priceImpactPct: null }));
    expect(html).toContain("12419897654 base units");
    expect(html).toContain("12295698677 base units");
    expect(html).toContain("Token decimals could not be read");
    expect(html).toMatch(/Price impact<\/dt><dd[^>]*>Unavailable<\/dd>/);
    expect(html).not.toContain("12419.897654 ACR");
  });

  test("leaves the minimum unavailable if Jupiter omitted it and displays an actual zero price impact", async () => {
    const html = await renderAnswer(Response.json({ ...quote, minOut: null, minOutAmountBaseUnits: null, priceImpactPct: 0 }));
    expect(html).toMatch(/Minimum after 1% slippage<\/dt><dd[^>]*>Unavailable<\/dd>/);
    expect(html).toMatch(/Price impact<\/dt><dd[^>]*>0%<\/dd>/);
  });

  test.each([
    [200, { routeFound: false, reason: "no_route" }, "Jupiter found no route from SOL to this mint at this amount."],
    [503, { routeFound: false, reason: "upstream_timeout" }, "The Jupiter quote service is temporarily unavailable. Please retry."],
    [503, { routeFound: false, reason: "busy" }, "The Jupiter quote service is temporarily unavailable. Please retry."],
    [429, { error: "rate_limited" }, "Too many quote requests. Please wait before trying again."],
    [400, { error: "invalid_request" }, "The quote service rejected this mint or SOL amount."],
    [500, { error: "internal_error" }, "The quote service returned no usable quote. Please retry."],
  ] as const)("shows the HTTP %i outcome without quote figures", async (status, body, message) => {
    const html = await renderAnswer(Response.json(body, { status }));
    expect(html).toContain(message);
    expect(html).not.toContain("Expected output");
    expect(html).not.toContain("Live quote from Jupiter");
  });

  test("reads upstream and client Retry-After headers in either HTTP format", async () => {
    stubFetch(Response.json({ reason: "busy" }, { status: 503, headers: { "Retry-After": "17" } }));
    const before = Date.now();
    const busy = await requestDossierQuote(MINT, "0.1");
    expect("retryAt" in busy && busy.retryAt).toBeGreaterThanOrEqual(before + 17_000);
    expect("retryAt" in busy && busy.retryAt).toBeLessThanOrEqual(Date.now() + 17_000);

    const later = new Date(Math.floor(Date.now() / 1_000) * 1_000 + 60_000);
    stubFetch(Response.json({}, { status: 429, headers: { "Retry-After": later.toUTCString() } }));
    expect(await requestDossierQuote(MINT, "0.1")).toMatchObject({ retryAt: later.getTime() });
  });

  test("shows a retry message on network failure", async () => {
    globalThis.fetch = mock(async () => { throw new TypeError("Network unavailable"); }) as unknown as typeof fetch;
    const result = await requestDossierQuote(MINT, "0.1");
    const html = renderToStaticMarkup(<DossierQuoteResult result={result} symbol="ACR" />);
    expect(html).toContain("Could not reach the quote service. Check your connection and retry.");
    expect(html).not.toContain("Expected output");
  });
});
