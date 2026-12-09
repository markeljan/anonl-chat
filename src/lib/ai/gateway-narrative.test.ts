import { expect, mock, spyOn, test } from "bun:test";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessagePartRenderer } from "@/components/cards/CardRenderer";
import { guardGatewayNarrative } from "./gateway-narrative";
import type { ChatIntentKind } from "./intent";

const claim = "A live quote guarantees 999 USDC over 30d.";
const chart = { title: "Initial chart fixture", symbol: "SOL", coinId: "solana", timeframe: "7d" as const,
  currentPriceUsd: 2, changePct: 0, points: [], attribution: "Saved sample · Data by CoinGecko API" };
const message: UIMessageChunk[] = [
  { type: "start" }, { type: "start-step" },
  { type: "text-start", id: "model" }, { type: "text-delta", id: "model", delta: claim },
  { type: "text-end", id: "model" },
];

async function reply(kind: ChatIntentKind, payload?: UIMessageChunk) {
  const input = [...message, ...(payload ? [payload] : []),
    { type: "finish-step" as const }, { type: "finish" as const, finishReason: "stop" as const }];
  const source = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of input) controller.enqueue(chunk);
      controller.close();
    },
  });
  const stream = source.pipeThrough(guardGatewayNarrative<UIMessageChunk>(kind));
  const snapshots = [];
  for await (const snapshot of readUIMessageStream({ stream })) {
    snapshots.push({
      text: snapshot.parts.map(part => part.type === "text" ? part.text : "").join(""),
      hasSpec: snapshot.parts.some(part => part.type === "data-spec"),
      claimVisible: renderToStaticMarkup(createElement(MessagePartRenderer, { parts: snapshot.parts })).includes(claim),
    });
  }
  return snapshots;
}

for (const kind of ["swap", "chart"] as const) {
  test(`Gateway ${kind} never streams the model's amount, source or timeframe claim`, async () => {
    const visible = await reply(kind, {
      type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/root", value: "card" } },
    });
    expect(visible.at(-1)?.hasSpec).toBe(true);
    expect(visible.every(snapshot => snapshot.text === "")).toBe(true);
  });
}

test.each([
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/elements/s/type", value: "BlinkSwapCard" } } },
  { type: "data-spec", data: { type: "flat", spec: { root: "c", elements: { c: { type: "ChartCard", props: chart, children: [] } } } } },
])("an incidental market card hides earlier prose as soon as it appears", async payload => {
  const snapshots = await reply("alpha", payload as UIMessageChunk);
  expect(snapshots.at(-1)?.hasSpec).toBe(true);
  expect(snapshots.some(snapshot => snapshot.claimVisible)).toBe(true);
  expect(snapshots.filter(snapshot => snapshot.hasSpec).every(snapshot => !snapshot.claimVisible)).toBe(true);
});

test("an unrelated Gateway answer retains its model prose", async () => {
  const snapshots = await reply("alpha", {
    type: "data-spec", data: { type: "flat", spec: { root: "wire", elements: {
      wire: { type: "CardStack", props: { title: "ChartCard" }, children: [] },
    } } },
  });
  expect(snapshots.at(-1)).toEqual({ text: claim, hasSpec: true, claimVisible: true });
});

test("ordinary Gateway text streams before finish and preserves every SDK step", async () => {
  const { readable, writable } = guardGatewayNarrative<UIMessageChunk>("alpha");
  const reader = readable.getReader();
  const writer = writable.getWriter();
  for (const chunk of message) {
    const [received] = await Promise.all([reader.read(), writer.write(chunk)]);
    expect(received.value).toEqual(chunk);
  }
  await writer.close();
  expect((await reader.read()).done).toBe(true);
});

test("the chat route supplies its deterministic card when a Gateway market reply contains only prose", async () => {
  mock.module("server-only", () => ({}));
  const agents = await import("./agent");
  const { specFromCard } = await import("./catalog");
  const { POST } = await import("@/app/api/chat/route");
  const agent = agents.createAnOnLAgent();
  const fakeProvider = {
    toUIMessageStream: () => new ReadableStream({
      start(controller) {
        for (const chunk of message) controller.enqueue(chunk);
        controller.enqueue({ type: "finish-step" });
        controller.enqueue({ type: "finish", finishReason: "stop" });
        controller.close();
      },
    }),
  };
  try {
    spyOn(agents, "hasGatewayCredentials").mockReturnValue(true);
    spyOn(agents, "createAnOnLAgent").mockReturnValue(agent);
    const model = spyOn(agent, "stream").mockResolvedValue(fakeProvider as Awaited<ReturnType<typeof agent.stream>>);
    const fallback = spyOn(agents, "generateDeterministicFallback").mockResolvedValue({
      summaryText: "Initial chart", spec: specFromCard("ChartCard", chart), cards: [{ type: "ChartCard", props: chart }],
    });
    const response = await POST(new Request("http://localhost/api/chat", { method: "POST", body: JSON.stringify({
      // A two-card ask: a market request that still reaches the model (a plain swap or chart ask does not).
      messages: [{ role: "user", parts: [{ type: "text", text: "swap 1 SOL to USDC and show the news" }] }],
    }) }));
    const events = await response.text();
    expect(model).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(events).toContain("Initial chart fixture");
    expect(events).not.toContain(claim);
  } finally {
    mock.restore();
  }
});
