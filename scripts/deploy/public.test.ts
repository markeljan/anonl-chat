import { describe, expect, test } from "bun:test";
import { checkActionHeaders, openGraphImage, resolveShareImageUrl } from "./public";

describe("deploy metadata", () => {
  test("uses the advertised OG image, including a relative URL and its query", () => {
    const html = `<script>const example = '<meta property="og:image" content="/fake.png">'</script>
      <meta name="twitter:image" content="/twitter.png">
      <META content='/card.png?v=2&amp;lang=en' property='og:image'>`;
    expect(openGraphImage(html, new URL("http://localhost:3000")).href)
      .toBe("http://localhost:3000/card.png?v=2&lang=en");
  });

  test("expect-samples fetches the canonical og:image path from the local origin", () => {
    const advertised = new URL("https://anonl.fun/opengraph-image?v=1");
    const local = new URL("http://127.0.0.1:3005");
    expect(resolveShareImageUrl(advertised, local, false).href).toBe(advertised.href);
    expect(resolveShareImageUrl(advertised, local, true).href).toBe("http://127.0.0.1:3005/opengraph-image?v=1");
    expect(resolveShareImageUrl(new URL("http://localhost:3000/opengraph-image?v=1"), local, true).href)
      .toBe("http://127.0.0.1:3005/opengraph-image?v=1");
    expect(resolveShareImageUrl(new URL("http://127.0.0.1:3005/opengraph-image"), local, true).href)
      .toBe("http://127.0.0.1:3005/opengraph-image");
  });

  test("fails when only an unrelated social image is present", () => {
    expect(() => openGraphImage('<meta name="twitter:image" content="/card.png">', new URL("https://anonl.fun")))
      .toThrow("missing og:image");
  });

  test("requires the browser-visible Action headers regardless of list order or case", () => {
    const headers = new Headers({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "OPTIONS, put, POST, get",
      "access-control-allow-headers": "accept-encoding,authorization,content-encoding,content-type,x-accept-blockchain-ids,x-accept-action-version",
      "access-control-expose-headers": "x-blockchain-ids, x-action-version",
      "x-action-version": "2.2.1",
      "x-blockchain-ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    });
    expect(() => checkActionHeaders(headers)).not.toThrow();
    headers.set("access-control-expose-headers", "X-Action-Version");
    expect(() => checkActionHeaders(headers)).toThrow("Access-Control-Expose-Headers");
  });
});
