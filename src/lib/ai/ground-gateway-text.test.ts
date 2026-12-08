import { describe, expect, test } from "bun:test";
import type { Spec } from "@json-render/core";
import type { UIMessage } from "ai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CardRenderer } from "@/components/cards/CardRenderer";
import {
  FIGURE_PLACEHOLDER,
  GATEWAY_INSPECT_LABEL,
  LIVE_PLACEHOLDER,
  containsUnsourcedFigure,
  groundGatewayLayoutSpec,
  neutraliseGatewayText,
} from "./ground-gateway-text";

const gatewayParts = [{ type: "data-chat-source", data: "gateway" }] as unknown as UIMessage["parts"];
const deterministicParts = [{ type: "data-chat-source", data: "deterministic" }] as unknown as UIMessage["parts"];
const SOL_MINT = "So11111111111111111111111111111111111111112";

describe("neutraliseGatewayText", () => {
  test.each([
    ["SOL trades at $142.50 today", "$142.50"],
    ["SOL is at 142.50", "142.50"],
    ["market cap 1,234,567", "1,234,567"],
    ["up +12.4% on the day", "+12.4%"],
    ["down -3.2 % since open", "-3.2 %"],
    ["gained 12 percent", "12 percent"],
    ["this will 10x", "10x"],
    ["valued at $1.2B", "$1.2B"],
    ["you get 999 USDC", "999 USDC"],
    ["send 5 SOL", "5 SOL"],
    ["fees of 50 bps", "50 bps"],
    ["costs €50", "€50"],
    ["price 142 now", "142"],
  ])("removes the figure in %p", (input, figure) => {
    const out = neutraliseGatewayText(input);
    expect(out).not.toContain(figure);
    expect(out).toContain(FIGURE_PLACEHOLDER);
  });

  test.each(["a live quote", "real-time price", "realtime feed", "SOL right now", "up-to-the-minute data", "Live tape"])(
    "neutralises the live claim in %p",
    (input) => {
      const out = neutraliseGatewayText(input);
      expect(out).toContain(LIVE_PLACEHOLDER);
      expect(out).not.toMatch(/\blive\b|real-?time|right now|up-to-the-minute/i);
    },
  );

  test.each([
    "Try /chart SOL 7d or /chart SOL 24h",
    `Mint ${SOL_MINT}`,
    "Token-2022 confidential transfers over x402 and Jupiter v2",
    "I found 3 pools",
    "Saved on 2026-12-05",
    "Use /scan for new pools",
    "Deliver and alive are not claims",
  ])("leaves %p unchanged", (input) => {
    expect(neutraliseGatewayText(input)).toBe(input);
    expect(containsUnsourcedFigure(input)).toBe(false);
  });
});

function stackSpec(props: Record<string, unknown>, extra: Spec["elements"] = {}): Spec {
  return { root: "s", elements: { s: { type: "CardStack", props: { gap: "md", ...props }, children: Object.keys(extra) }, ...extra } };
}

describe("groundGatewayLayoutSpec", () => {
  test("drops a CardStack title and subtitle that carry a figure or a live claim", () => {
    const spec = stackSpec({ title: "SOL $999.99 · +40%", subtitle: "Live price feed" });
    const out = groundGatewayLayoutSpec(spec, gatewayParts);
    expect(out.elements.s.props).toEqual({ gap: "md" });
    const html = renderToStaticMarkup(createElement(CardRenderer, { spec: out }));
    expect(html).not.toContain("$999.99");
    expect(html).not.toContain("40%");
    expect(html).not.toContain("Live price feed");
  });

  test("keeps a heading with no figure", () => {
    const spec = stackSpec({ title: "Solana (SOL)", subtitle: "Chart and swap for SOL 7d" });
    expect(groundGatewayLayoutSpec(spec, gatewayParts)).toBe(spec);
  });

  test("an inspect label with a figure gets the fixed label; the mint is kept", () => {
    const spec = stackSpec({ inspectAction: { mint: SOL_MINT, label: "Inspect SOL at $142" } });
    const out = groundGatewayLayoutSpec(spec, gatewayParts);
    expect(out.elements.s.props.inspectAction).toEqual({ mint: SOL_MINT, label: GATEWAY_INSPECT_LABEL });
    const plain = stackSpec({ inspectAction: { mint: SOL_MINT, label: "Open saved sample (WIF)" } });
    expect(groundGatewayLayoutSpec(plain, gatewayParts)).toBe(plain);
  });

  test("an element outside the catalog no longer prints its type and raw props", () => {
    const spec = stackSpec({ title: "Desk" }, { t: { type: "PriceTicker SOL $999", props: { price: 999.99 }, children: [] } });
    const out = groundGatewayLayoutSpec(spec, gatewayParts);
    expect(out.elements.t).toEqual({ type: "CardStack", props: {}, children: [] });
    const html = renderToStaticMarkup(createElement(CardRenderer, { spec: out }));
    expect(html).not.toContain("999");
    expect(html).not.toContain("PriceTicker");
    // Before grounding, the same spec shows both.
    const raw = renderToStaticMarkup(createElement(CardRenderer, { spec }));
    expect(raw).toContain("999.99");
  });

  test("deterministic messages and messages without a source (seeded cards) are untouched", () => {
    const spec = stackSpec({ title: "SOL $142.75 · +2.1%", inspectAction: { mint: SOL_MINT, label: "Inspect $142" } },
      { t: { type: "Mystery", props: {}, children: [] } });
    expect(groundGatewayLayoutSpec(spec, deterministicParts)).toBe(spec);
    expect(groundGatewayLayoutSpec(spec, [])).toBe(spec);
  });
});
