import { describe, expect, it } from "bun:test";
import { createFaultUpstream, FAULT_MODES, RETRY_AFTER_SECONDS } from "./fault-upstream.mjs";

describe("fault-upstream stand-in", () => {
  it("serves ok JSON, 429 with Retry-After, and empty data", async () => {
    const upstream = createFaultUpstream();
    const { origin } = await upstream.listen(0);
    try {
      const ok = await fetch(`${origin}/api/v3/onchain/pools/megafilter`);
      expect(ok.status).toBe(200);
      const mega = (await ok.json()) as { data: unknown[] };
      expect(Array.isArray(mega.data)).toBe(true);
      expect(mega.data.length).toBeGreaterThan(0);

      await fetch(`${origin}/_control`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "429" }),
      });
      const limited = await fetch(`${origin}/api/v3/news`);
      expect(limited.status).toBe(429);
      expect(limited.headers.get("retry-after")).toBe(String(RETRY_AFTER_SECONDS));

      await fetch(`${origin}/_control`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "empty" }),
      });
      const empty = await fetch(`${origin}/swap/v1/quote?amount=1`);
      expect(empty.status).toBe(200);
      expect(await empty.json()).toEqual({ data: [] });

      expect(FAULT_MODES).toContain("hang");
      expect(FAULT_MODES).toContain("401");
    } finally {
      await upstream.close();
    }
  });
});
