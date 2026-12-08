import { ACTIONS_CORS_HEADERS } from "@solana/actions";
import { CheckFailure, type DeployChecks } from "./checks";
import { checkKeylessLongTailTools } from "./long-tail-samples";

const flagshipMint = "CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i";
const mainnet = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

function expectStatus(response: Response, status = 200) {
  if (response.status !== status) throw new CheckFailure(`expected HTTP ${status}, got ${response.status}`);
}

async function jsonObject(response: Response): Promise<Record<string, unknown>> {
  expectStatus(response);
  if (!response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    throw new CheckFailure("expected JSON content type");
  }
  const value: unknown = await response.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CheckFailure("expected a JSON object");
  return value as Record<string, unknown>;
}

export function openGraphImage(html: string, base: URL): URL {
  let content = "";
  new HTMLRewriter().on('meta[property="og:image"]', {
    element(element) { content ||= element.getAttribute("content")?.trim() ?? ""; },
  }).transform(html);
  if (!content) throw new CheckFailure("missing og:image metadata");
  const url = URL.parse(content.replaceAll("&amp;", "&"), base);
  if (!url) throw new CheckFailure("invalid og:image URL");
  return url;
}

/** Keyless builds bake a canonical host. Fetch the same path on the checked origin. */
export function resolveShareImageUrl(url: URL, base: URL, expectSamples: boolean): URL {
  if (expectSamples && url.origin !== base.origin) {
    return new URL(url.pathname + url.search, base);
  }
  return url;
}

export function checkActionHeaders(headers: Headers) {
  for (const [name, expected] of Object.entries(ACTIONS_CORS_HEADERS)) {
    if (!name.toLowerCase().startsWith("access-control-")) continue;
    const actual = (headers.get(name) ?? "").split(",").map(token => token.trim().toLowerCase());
    if (!expected.toLowerCase().split(",").every(token => actual.includes(token.trim()))) {
      throw new CheckFailure(`missing required ${name} value`);
    }
  }
  if (headers.get("x-action-version") !== "2.2.1") throw new CheckFailure("wrong or missing X-Action-Version");
  if (headers.get("x-blockchain-ids") !== mainnet) throw new CheckFailure("wrong or missing Solana mainnet chain ID");
}

export async function checkPublic(c: DeployChecks) {
  let home = "";
  await c.check("Home page branding", async () => {
    const response = await c.request("/");
    expectStatus(response);
    if (!response.headers.get("content-type")?.includes("text/html")) throw new CheckFailure("expected HTML");
    home = await response.text();
    if (!home.includes("AnOnL.fun") || /anonl\.chat/i.test(home)) throw new CheckFailure("incorrect or stale branding");
  });

  await c.check("Launchpad flagship mint and sample price removal", async () => {
    const data = await jsonObject(await c.request("/api/launchpad"));
    if (JSON.stringify(data).includes("0.042")) throw new CheckFailure("launchpad contains the retired sample price");
    const token = data.tokenomics;
    if (!token || typeof token !== "object" || !("mintAddress" in token) || token.mintAddress !== flagshipMint) {
      throw new CheckFailure("flagship mint missing or incorrect");
    }
  });

  await c.check("Seven-day SOL chart JSON", async () => {
    const chart = await jsonObject(await c.request("/api/chart?coinId=solana&timeframe=7d"));
    if (chart.coinId !== "solana" || chart.timeframe !== "7d" || !Array.isArray(chart.points) || !chart.points.length) {
      throw new CheckFailure("expected a seven-day Solana chart series");
    }
  });

  await c.check("CoinGecko ping excluded from proxy", async () => {
    expectStatus(await c.request("/api/coingecko/ping"), 404);
  });

  await c.check("Open Graph share image", async () => {
    const advertised = openGraphImage(home, c.base);
    const url = resolveShareImageUrl(advertised, c.base, c.expectSamples);
    const response = await c.image(url);
    expectStatus(response);
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!type?.startsWith("image/")) throw new CheckFailure("expected an image content type");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length) throw new CheckFailure("share image is empty");
    if (type === "image/png" && ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) {
      throw new CheckFailure("invalid PNG image signature");
    }
    if (url.origin === c.base.origin && advertised.origin !== c.base.origin) {
      return `served by checked origin (advertised ${advertised.host})`;
    }
    return url.origin === c.base.origin ? "served by checked origin" : "served by canonical image origin";
  });

  await c.check("Circle RWA data freshness", async () => {
    const { dataFreshness } = await jsonObject(await c.request("/api/rwa/circle-internet-group"));
    if (dataFreshness !== "live" && dataFreshness !== "saved_sample" && dataFreshness !== "partly_saved") {
      throw new CheckFailure("missing or unknown dataFreshness");
    }
    return `dataFreshness=${dataFreshness}, fully live=${dataFreshness === "live" ? "yes" : "no"}`;
  });

  for (const [path, marker] of [
    ["/robots.txt", /user-agent:/i], ["/sitemap.xml", /<urlset\b/i],
    ["/llms.txt", /\/api\/mcp\b/], ["/skill.md", /\/api\/agents\/register\b/],
  ] as const) {
    await c.check(`GET ${path}`, async () => {
      const response = await c.request(path);
      expectStatus(response);
      if (response.headers.get("content-type")?.includes("text/html") || !marker.test(await response.text())) {
        throw new CheckFailure("expected a discovery document");
      }
    });
  }
  await c.check("GET /actions.json", async () => {
    const { rules } = await jsonObject(await c.request("/actions.json"));
    if (!Array.isArray(rules) || !rules.some(rule => rule?.apiPath === "/api/actions/swap")) {
      throw new CheckFailure("missing swap Action mapping");
    }
  });
  await c.check("Swap Action CORS and version headers", async () => {
    const response = await c.request("/api/actions/swap");
    expectStatus(response);
    checkActionHeaders(response.headers);
  });

  if (c.expectSamples) await checkKeylessLongTailTools(c);
}
