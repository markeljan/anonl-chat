import { expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("server-only", () => ({}));
const { fetchChartCardProps } = await import("@/lib/ai/data-sources");
const { ChartCard } = await import("./ChartCard");

test("ChartCard renders its SVG <title> as one string: no React array-children warning", async () => {
  const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  let html = "";
  try {
    html = renderToStaticMarkup(createElement(ChartCard, props as never));
  } finally {
    console.error = original;
  }
  expect(errors.filter((e) => /<title>|title/.test(e))).toEqual([]);
  expect(html).toMatch(/<title>[^<]+ \(7d\) price history<\/title>/);
});

test("ChartCard stretches its series across the card width with round strokes (judge rehearsal, 2026-12-08)", async () => {
  const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
  const html = renderToStaticMarkup(createElement(ChartCard, props as never));
  const svg = html.match(/<svg[^>]*role="img"[^>]*>/)?.[0] ?? "";
  // The default "xMidYMid meet" drew a 420x132 series in the middle half of a 800 px wide card.
  expect(svg).toContain('preserveAspectRatio="none"');
  expect(svg).toContain('viewBox="0 0 420 132"');
  // The price line keeps a 2.25 px stroke however far the SVG is stretched.
  expect(html).toMatch(/<path d="M[^"]+" fill="none"[^>]*stroke-width="2.25"[^>]*vector-effect="non-scaling-stroke"/);
});
