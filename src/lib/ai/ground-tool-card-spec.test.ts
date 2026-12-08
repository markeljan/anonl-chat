import { describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UIMessage } from "ai";
import type { Spec } from "@json-render/core";

mock.module("server-only", () => ({}));
const { anonlCatalog, specFromCard } = await import("./catalog");
const { CardRenderer } = await import("@/components/cards/CardRenderer");
const { TokenLaunchCard } = await import("@/components/cards/TokenLaunchCard");
const { TradeRecapCard } = await import("@/components/cards/TradeRecapCard");
const { RwaBreakdownCard } = await import("@/components/cards/RwaBreakdownCard");
const { GROUNDED_TOOL_CARD_TYPES, groundToolCardSpec } = await import("./ground-tool-card-spec");
type GroundedToolCardType = import("./ground-tool-card-spec").GroundedToolCardType;

const example = (type: GroundedToolCardType) =>
  (anonlCatalog.data.components[type] as { example: Record<string, unknown> }).example;
const modelSpec = (type: string, props: Record<string, unknown>): Spec => ({
  root: "card-1",
  elements: { "card-1": { type, props, children: [] } },
});
const toolPart = (cardType: string, props: unknown) =>
  ({ type: `tool-x`, toolCallId: "c1", state: "output-available", input: {}, output: { cardType, props } }) as unknown as UIMessage["parts"][number];
const evidencePart = (cardType: string, props: unknown) =>
  ({ type: "data-card-evidence", data: { cardType, props } }) as unknown as UIMessage["parts"][number];
const COINGECKO_LINK = 'href="https://www.coingecko.com"';
/** A well-formed (but invented) Solana signature: the recap card would treat it as a real trade. */
const FORGED_SIGNATURE = "5".repeat(88);

describe("groundToolCardSpec: tool-backed cards render only from server evidence", () => {
  test.each([...GROUNDED_TOOL_CARD_TYPES])("a model-written %s with no evidence becomes an unavailable stub", (type) => {
    const grounded = groundToolCardSpec(modelSpec(type, example(type)), []);
    const element = grounded.elements["card-1"];
    expect(element.type).toBe("CardStack");
    expect(String(element.props.title)).toMatch(/unavailable$/);
    const html = renderToStaticMarkup(createElement(CardRenderer, { spec: grounded }));
    expect(html).not.toContain(COINGECKO_LINK);
  });

  test.each([...GROUNDED_TOOL_CARD_TYPES])("a %s with server evidence for the same subject renders the server's props, not the model's", (type) => {
    const server = example(type);
    const tampered = { ...server, title: "Forged", headline: "Forged", name: "Forged", note: "Forged" };
    for (const part of [toolPart(type, server), evidencePart(type, server)]) {
      const grounded = groundToolCardSpec(modelSpec(type, tampered), [part]);
      expect(grounded.elements["card-1"]).toEqual({ type, props: expect.objectContaining(server), children: [] });
      expect(JSON.stringify(grounded.elements["card-1"].props)).not.toContain("Forged");
    }
  });

  test("evidence of another card type or another subject is not evidence", () => {
    const chart = example("ChartCard");
    expect(groundToolCardSpec(modelSpec("ChartCard", chart), [toolPart("TokenLaunchCard", example("TokenLaunchCard"))]).elements["card-1"].type).toBe("CardStack");
    expect(groundToolCardSpec(modelSpec("ChartCard", { ...chart, coinId: "bonk", symbol: "BONK" }), [toolPart("ChartCard", chart)]).elements["card-1"].type).toBe("CardStack");
    const rwa = example("RwaBreakdownCard");
    expect(groundToolCardSpec(modelSpec("RwaBreakdownCard", { ...rwa, assetId: "nvidia" }), [evidencePart("RwaBreakdownCard", rwa)]).elements["card-1"].type).toBe("CardStack");
    // A tool call that has not finished is not evidence.
    const pending = { ...toolPart("ChartCard", chart), state: "input-available" } as unknown as UIMessage["parts"][number];
    expect(groundToolCardSpec(modelSpec("ChartCard", chart), [pending]).elements["card-1"].type).toBe("CardStack");
  });

  test("a spec with no tool-backed card is returned as is", () => {
    const spec = modelSpec("CardStack", { title: "Hello" });
    expect(groundToolCardSpec(spec, [])).toBe(spec);
  });

  test("why: ungrounded, a forged recap signature shows a CoinGecko credit and an explorer link; grounded, neither", () => {
    const forged = { ...example("TradeRecapCard"), txSignature: FORGED_SIGNATURE };
    const raw = renderToStaticMarkup(createElement(TradeRecapCard, forged as never));
    expect(raw).toContain(COINGECKO_LINK);
    expect(raw).toContain("View on Solana Explorer");
    const html = renderToStaticMarkup(createElement(CardRenderer, { spec: groundToolCardSpec(modelSpec("TradeRecapCard", forged), []) }));
    expect(html).not.toContain(COINGECKO_LINK);
    expect(html).not.toContain("View on Solana Explorer");
    expect(html).toContain("Trade recap unavailable");
  });

  test("why: ungrounded, an RWA card with invented figures and a plain credit reads as live CoinGecko data; grounded, it is a stub", () => {
    const invented = { ...example("RwaBreakdownCard"), priceUsd: 4242.42, attribution: "Data by CoinGecko API" };
    const raw = renderToStaticMarkup(createElement(RwaBreakdownCard, invented as never));
    expect(raw).toContain("$4,242.42");
    expect(raw).toContain(COINGECKO_LINK);
    const html = renderToStaticMarkup(createElement(CardRenderer, { spec: groundToolCardSpec(modelSpec("RwaBreakdownCard", invented), []) }));
    expect(html).not.toContain("4,242.42");
    expect(html).not.toContain(COINGECKO_LINK);
  });

  test("the deterministic spec for a card, grounded against its own evidence part, is unchanged", () => {
    const props = example("TokenLaunchCard");
    const spec = specFromCard("TokenLaunchCard", props as never);
    expect(groundToolCardSpec(spec, [evidencePart("TokenLaunchCard", props)])).toEqual(spec);
  });
});

describe("TokenLaunchCard scopes its CoinGecko credit to the saved quote price under the curve math", () => {
  test("the credit names the saved quote price; the curve figure keeps the app-computed disclaimer", () => {
    const html = renderToStaticMarkup(createElement(TokenLaunchCard, example("TokenLaunchCard") as never));
    const scope = html.match(/<span data-testid="coingecko-credit-scope"[^>]*>(.*?)<\/span><\/span>|<span data-testid="coingecko-credit-scope"[^>]*>([\s\S]*?)<\/a>/)?.[0] ?? "";
    expect(scope).toContain("Saved 2026-12-05 quote price");
    expect(scope).toContain(COINGECKO_LINK);
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).toContain("Curve example");
    expect(html).toContain("not a market value");
  });
});
