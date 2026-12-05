import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TokenLaunchCardProps } from "@/contracts/cards";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";
import { RawBinDropCard } from "./RawBinDropCard";
import { TokenLaunchCard } from "./TokenLaunchCard";

const launch: TokenLaunchCardProps = {
  launchId: "launch-crcl-gap", name: "CRCL Gap", symbol: "CRCLGAP", quoteAsset: "CRCL",
  mintAddress: "LaUnChToken2022CrclAi11111111111111111111111", bondingCurveProgressPct: 68.4,
  virtualMarketCapUsd: 146626.42, creatorHandle: "anon#3E8B", blinkUrl: "https://anonl.fun/blink/launch-crcl-gap",
};

describe("sample cards do not look executable", () => {
  test("a launch card labels the action as a preview and the mcap as a curve example", () => {
    const html = renderToStaticMarkup(createElement(TokenLaunchCard, launch));
    expect(html).toContain("Sample launch · preview");
    expect(html).toContain("Preview buy flow · 0.5 CRCL");
    expect(html).not.toContain("Blink Buy");
    expect(html).toContain("Curve example");
    expect(html).toContain("not a market value");
  });

  test("the fixed sample Raw Bin drop says sample beside its unlock", () => {
    const html = renderToStaticMarkup(createElement(RawBinDropCard, SAMPLE_BIN_CARD));
    expect(html).toContain("Sample drop");
    expect(html).toContain("Unlock sample (3-Way Pay)");
  });

  test("an agent's own drop keeps the plain unlock", () => {
    const html = renderToStaticMarkup(createElement(RawBinDropCard, { ...SAMPLE_BIN_CARD, submissionId: "bin-123", title: "Agent drop" }));
    expect(html).not.toContain("Sample drop");
    expect(html).toContain("Unlock (3-Way Pay)");
  });
});
