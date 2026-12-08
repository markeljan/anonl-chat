import { afterEach, describe, expect, it, mock } from "bun:test";
import { SWAP_ASSETS } from "./swap-assets";
import { detectChatIntent, slashTokenCatalogPick } from "./intent";

mock.module("server-only", () => ({}));

const { generateDeterministicFallback, catalogTickerNote, noDossierAssetReply, TEXT_ONLY_SPEC } = await import("./agent");
const { resetTokenDossierGuardsForTests } = await import("@/lib/coingecko/token-dossier");
const { getTokenDossierCache } = await import("@/lib/coingecko/cache");

const realFetch = globalThis.fetch;
/** Records every outbound URL and answers 503, so no test reaches CoinGecko. */
function recordFetches(): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return new Response("{}", { status: 503 });
  }) as typeof fetch;
  return urls;
}

const WIF = SWAP_ASSETS.WIF.mint;
const BONK = SWAP_ASSETS.BONK.mint;
const JUP = SWAP_ASSETS.JUP.mint;
const OLD_HINT = "Send /token followed by a Solana mint address";

const saved = { a: process.env.COINGECKO_API_KEY, b: process.env.COINGECKO_PRO_API_KEY };
afterEach(() => {
  globalThis.fetch = realFetch;
  resetTokenDossierGuardsForTests();
  getTokenDossierCache().invalidate();
  if (saved.a === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = saved.a;
  if (saved.b === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = saved.b;
});

function keyless() {
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_PRO_API_KEY;
}

describe("/token <catalog ticker>: the catalog's pinned mint", () => {
  it.each([
    ["/token WIF", "WIF", WIF],
    ["/token wif", "WIF", WIF],
    ["/token $WIF", "WIF", WIF],
    ["/token dogwifhat", "WIF", WIF],
    ["/token BONK", "BONK", BONK],
    ["/dossier bonk", "BONK", BONK],
    ["/inspect Jup", "JUP", JUP],
    ["/token jupiter", "JUP", JUP],
  ])("%s → %s dossier mint", (prompt, ticker, mint) => {
    const intent = detectChatIntent(prompt);
    expect(intent.kind).toBe("token");
    expect(intent.tokenMint).toBe(mint);
    expect(intent.tokenQuery).toBeNull();
    expect(intent.tokenCatalogTicker).toBe(ticker);
  });

  it.each([
    ["/token SOL", "SOL"],
    ["/token sol", "SOL"],
    ["/token solana", "SOL"],
    ["/token USDC", "USDC"],
    ["/token usdt", "USDT"],
    ["/token $tether", "USDT"],
  ])("%s → no-dossier asset %s (no mint, no search)", (prompt, ticker) => {
    const intent = detectChatIntent(prompt);
    expect(intent.kind).toBe("token");
    expect(intent.tokenMint).toBeNull();
    expect(intent.tokenQuery).toBeNull();
    expect(intent.tokenCatalogTicker).toBe(ticker);
  });

  it("names, mints, extra words and free text are unchanged", () => {
    expect(slashTokenCatalogPick("/token moodeng")).toBeNull();
    expect(slashTokenCatalogPick("/token wif holders")).toBeNull();
    expect(detectChatIntent("/token moodeng").tokenQuery).toBe("moodeng");
    expect(detectChatIntent("/token moodeng").tokenCatalogTicker).toBeNull();
    expect(detectChatIntent(`/token ${BONK}`).tokenCatalogTicker).toBeNull();
    expect(detectChatIntent(`/token ${BONK}`).tokenMint).toBe(BONK);
    expect(detectChatIntent("what about bonk").kind).toBe("chart");
    expect(detectChatIntent("who holds popcat").tokenQuery).toBe("popcat");
    expect(detectChatIntent("who holds popcat").tokenCatalogTicker).toBeNull();
    expect(detectChatIntent("who holds WIF").tokenCatalogTicker).toBeNull();
  });

  it("keyless /token wif: the labelled saved WIF sample, prefixed with the catalog sentence", async () => {
    keyless();
    const viaTicker = await generateDeterministicFallback({ promptText: "/token wif" });
    const viaMint = await generateDeterministicFallback({ promptText: `/token ${WIF}` });
    expect(viaTicker.cards.map((c) => c.type)).toEqual(["TokenDossierCard"]);
    expect(viaTicker.cards).toEqual(viaMint.cards);
    expect(viaTicker.spec).toEqual(viaMint.spec);
    expect(viaTicker.summaryText).toBe(`${catalogTickerNote("WIF", WIF)} ${viaMint.summaryText}`);
    expect(viaTicker.summaryText.startsWith("WIF is in AnOnL's token list as mint EKpQ…zcjm; using that mint.")).toBe(true);
    expect(viaTicker.summaryText).toContain("saved WIF sample");
    expect(viaTicker.summaryText).not.toContain(OLD_HINT);
  });

  it("keyless /token BONK and /dossier bonk: not looked up, no figures, same as /token <BONK mint>", async () => {
    keyless();
    const viaMint = await generateDeterministicFallback({ promptText: `/token ${BONK}` });
    for (const prompt of ["/token BONK", "/dossier bonk"]) {
      const reply = await generateDeterministicFallback({ promptText: prompt });
      expect(reply.cards).toEqual([]);
      expect(reply.spec).toEqual(viaMint.spec);
      expect(reply.summaryText).toBe(`${catalogTickerNote("BONK", BONK)} ${viaMint.summaryText}`);
      expect(reply.summaryText).toContain("was not looked up");
      expect(reply.summaryText).not.toMatch(/\$\d|\d+(\.\d+)?%/);
    }
  });

  it("keyed /token JUP makes only the calls /token <JUP mint> makes (dossier endpoints, no search)", async () => {
    process.env.COINGECKO_API_KEY = "test-key";
    const viaMintUrls = recordFetches();
    await generateDeterministicFallback({ promptText: `/token ${JUP}` });
    resetTokenDossierGuardsForTests();
    getTokenDossierCache().invalidate();
    const viaTickerUrls = recordFetches();
    const reply = await generateDeterministicFallback({ promptText: "/token JUP" });
    expect(viaTickerUrls.length).toBeGreaterThan(0);
    expect(viaTickerUrls).toEqual(viaMintUrls);
    for (const url of viaTickerUrls) {
      expect(url).toContain(JUP);
      expect(url).not.toContain("search");
    }
    expect(reply.summaryText.startsWith(catalogTickerNote("JUP", JUP))).toBe(true);
  });

  it.each([
    ["keyed", "/token sol"],
    ["keyed", "/token SOL"],
    ["keyed", "/token USDC"],
    ["keyed", "/token usdt"],
    ["keyless", "/token sol"],
    ["keyless", "/token SOL"],
    ["keyless", "/token USDC"],
    ["keyless", "/token usdt"],
  ])("%s %s: text-only answer with no dossier-unavailable stub and no CoinGecko call", async (mode, prompt) => {
    if (mode === "keyed") process.env.COINGECKO_API_KEY = "test-key";
    else keyless();
    const urls = recordFetches();
    const reply = await generateDeterministicFallback({ promptText: prompt });
    expect(reply.cards).toEqual([]);
    expect(reply.spec).toEqual(TEXT_ONLY_SPEC);
    expect(reply.spec.root).toBe("");
    expect(Object.keys(reply.spec.elements)).toEqual([]);
    expect(JSON.stringify(reply.spec)).not.toContain("card-token-dossier-unavailable");
    expect(JSON.stringify(reply.spec)).not.toContain("Token dossier unavailable");
    expect(reply.summaryText).toContain("so there is no token dossier for it");
    expect(reply.summaryText).toContain("/token moodeng");
    expect(reply.summaryText).not.toContain(OLD_HINT);
    expect(urls).toEqual([]);
  });

  it("mistyped mint, unknown name and keyless non-sample mint still keep their unavailable stub", async () => {
    keyless();
    const badMint = await generateDeterministicFallback({ promptText: "/token 123" });
    expect(badMint.cards).toEqual([]);
    expect(badMint.spec.root).toBe("card-token-dossier-unavailable");
    expect(JSON.stringify(badMint.spec)).toContain("No valid Solana mint address");

    const unknownName = await generateDeterministicFallback({ promptText: "/token moodeng" });
    expect(unknownName.cards).toEqual([]);
    expect(unknownName.spec.root).toBe("card-token-dossier-unavailable");
    expect(JSON.stringify(unknownName.spec)).toContain("Not searched: live CoinGecko data is unavailable");

    const notLookedUp = await generateDeterministicFallback({ promptText: `/token ${BONK}` });
    expect(notLookedUp.cards).toEqual([]);
    expect(notLookedUp.spec.root).toBe("card-token-dossier-unavailable");
    expect(JSON.stringify(notLookedUp.spec)).toContain("Not looked up: live CoinGecko data is unavailable");
  });

  it("the no-dossier replies name SOL's chart only for SOL", () => {
    expect(noDossierAssetReply("SOL")).toContain("/chart SOL");
    expect(noDossierAssetReply("USDC")).not.toContain("/chart");
    expect(noDossierAssetReply("USDT")).toContain("dollar stablecoin");
  });
});
