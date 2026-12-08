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
