import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ROOM_DEFINITIONS } from "@/contracts/rooms";
import { AolChatChrome } from "./AolChatChrome";

const room = ROOM_DEFINITIONS.find((r) => r.slug === "solana-trenches")!;

describe("room topic on a keyless server", () => {
  test("the topic bar tags the frozen live-sounding topic as saved samples", () => {
    const html = renderToStaticMarkup(createElement(AolChatChrome, { room, savedSamplesOnly: true }));
    expect(html).toContain(room.topic.replace("&", "&amp;"));
    expect(html).toContain(">Saved samples</span>");
    expect(html).toContain("Saved samples refers to CoinGecko market data");
    expect(html).toContain("Swap quotes can still be live Jupiter");
  });

  test("with a market-data key the topic stands alone", () => {
    const html = renderToStaticMarkup(createElement(AolChatChrome, { room }));
    expect(html).toContain(room.topic.replace("&", "&amp;"));
    expect(html).not.toContain("Saved samples");
  });
});

describe("topic-bar tag follows the seeded card", () => {
  test("a live Jupiter quote on the seeded card: the tag names CoinGecko data as saved", () => {
    const html = renderToStaticMarkup(
      createElement(AolChatChrome, { room, savedSamplesOnly: true, savedSamplesTag: "Saved CoinGecko data" }),
    );
    expect(html).toContain(">Saved CoinGecko data</span>");
    expect(html).not.toContain(">Saved samples</span>");
  });
});
