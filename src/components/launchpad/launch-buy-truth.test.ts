import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TokenLaunchCardProps } from "@/contracts/cards";
import { TokenLaunchCard, unlistedLaunchReason } from "@/components/cards/TokenLaunchCard";
import { QUOTE_ASSET_CONFIGS } from "@/lib/launchpad/bonding-curve";
import { SEEDED_LAUNCHES } from "@/lib/launchpad/store";
import { GRADUATION_NOTE, LAUNCH_FEED_NOTE, launchFeedBuyIntent } from "./LaunchpadDrawer";

const listed: TokenLaunchCardProps = {
  launchId: "launch-crcl-gap", name: "Circle Gap Alpha", symbol: "CRCLGAP", quoteAsset: "CRCL",
  mintAddress: "LaUnChToken2022CrclAi11111111111111111111111", bondingCurveProgressPct: 19.9,
  virtualMarketCapUsd: 41080.89, creatorHandle: "anon#8814", blinkUrl: "/api/actions/swap?launchId=launch-crcl-gap",
};
const render = (props: TokenLaunchCardProps) => renderToStaticMarkup(createElement(TokenLaunchCard, props));

describe("launch feed purchase preview", () => {
  test("every seeded launch is priced from its own saved quote price, not a flat $10", () => {
    for (const launch of SEEDED_LAUNCHES) {
      const intent = launchFeedBuyIntent(launch);
      const price = QUOTE_ASSET_CONFIGS[launch.quoteAsset as keyof typeof QUOTE_ASSET_CONFIGS].referencePriceUsd;
      expect(intent?.amountUsd).toBeCloseTo(0.5 * price, 6);
      expect(intent?.title).toBe(`Preview buy · 0.5 ${launch.quoteAsset} of $${launch.symbol}`);
      expect(intent?.subtitle).toContain(`0.5 ${launch.quoteAsset} × `);
      expect(intent?.subtitle).toContain("Saved 2026-12-05 quote price: Data by CoinGecko API");
      expect(intent?.subtitle).toContain("App-computed — not a CoinGecko field.");
      expect(intent?.previewOnly).toBe(true);
    }
    expect(new Set(SEEDED_LAUNCHES.map((launch) => launchFeedBuyIntent(launch)?.amountUsd))).toEqual(new Set([20.5, 28, 66.5, 0.5, 362.5]));
  });

  test("a pair the app cannot price opens no pay dialog", () => {
    expect(launchFeedBuyIntent({ ...SEEDED_LAUNCHES[0], quoteAsset: "ANONL" })).toBeNull();
  });

  test("the feed and form say what their figures are", () => {
    expect(LAUNCH_FEED_NOTE).toContain("not live tokens");
    expect(GRADUATION_NOTE).toBe("Graduates at $51,000 raised ($69,000 curve liquidity incl. $18,000 virtual)");
  });
});

describe("launch card buy button", () => {
  test("a listed launch states the dollar estimate, its arithmetic and that the price is saved", () => {
    const html = render(listed);
    expect(html).toContain("Preview buy flow · 0.5 CRCL");
    expect(html).toContain("Estimated value: 0.5 CRCL × $41 = $20.50 at the saved 2026-12-05 quote price.");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).not.toContain("launch-buy-disabled-reason");
  });

  test("an unlisted launch explains its disabled button and names what works instead", () => {
    const html = render({ ...listed, symbol: "CRCLAI", blinkUrl: "" });
    expect(html).toContain("Unlisted launch preview");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby/);
    expect(html).toContain(unlistedLaunchReason("CRCLAI"));
    expect(unlistedLaunchReason("CRCLAI")).toBe(
      "No saved launch plan was found for $CRCLAI, so there is no buy flow to preview; open Launchpad → Launch Feed for the saved plans, or send /launch CRCLGAP.",
    );
    // No amount presets and no dollar estimate for a buy that cannot be previewed.
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("launch-buy-estimate");
  });

  test("a listed launch on an unpriced pair shows no dollar figure and says why", () => {
    const html = render({ ...listed, quoteAsset: "ANONL" });
    expect(html).toContain("Buy preview unavailable");
    expect(html).toContain("The app has no saved price for ANONL");
    expect(html).not.toContain("launch-buy-estimate");
  });
});
