import { CheckFailure, type DeployChecks } from "./checks";

const COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field.";
const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * MCP tools/call payload: prefer structuredContent, else JSON in content[0].text.
 */
export function parseMcpToolResult(body: unknown): Record<string, unknown> {
  if (!record(body) || !record(body.result)) throw new CheckFailure("expected MCP result object");
  const result = body.result;
  if (result.isError === true) throw new CheckFailure("MCP tool returned an error");
  if (record(result.structuredContent)) return result.structuredContent;
  const content = result.content;
  if (Array.isArray(content) && record(content[0]) && typeof content[0].text === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content[0].text);
    } catch {
      throw new CheckFailure("MCP tool text was not JSON");
    }
    if (record(parsed)) return parsed;
  }
  throw new CheckFailure("expected MCP structured content");
}

function attributionLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (record(value) && typeof value.label === "string") return value.label;
  return "";
}

function disclaimerText(payload: Record<string, unknown>): string {
  if (typeof payload.computedDisclaimer === "string") return payload.computedDisclaimer;
  if (typeof payload.disclaimer === "string") return payload.disclaimer;
  return "";
}

function freshnessOf(payload: Record<string, unknown>): unknown {
  return payload.dataFreshness ?? payload.freshness;
}

function assertSavedSample(payload: Record<string, unknown>) {
  if (freshnessOf(payload) !== "saved_sample") throw new CheckFailure("expected dataFreshness saved_sample");
  const attribution = attributionLabel(payload.attribution);
  if (!attribution.includes("Data by CoinGecko API")) throw new CheckFailure("missing CoinGecko attribution");
  if (!/saved sample/i.test(attribution)) throw new CheckFailure("attribution does not say saved sample");
  if (disclaimerText(payload) !== COMPUTED_DISCLAIMER) throw new CheckFailure("missing app-computed disclaimer");
}

async function callTool(c: DeployChecks, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await c.request("/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (response.status !== 200) throw new CheckFailure(`expected HTTP 200, got ${response.status}`);
  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!type.includes("application/json")) throw new CheckFailure("expected JSON content type");
  const body: unknown = await response.json().catch(() => null);
  return parseMcpToolResult(body);
}

/**
 * Keyless long-tail MCP probes. Run only with `--expect-samples` (smoke / CI on this
 * build). Production `check:deploy` against https://anonl.fun omits that flag, so an
 * older hosted build without these tools is unchanged.
 */
export async function checkKeylessLongTailTools(c: DeployChecks) {
  await c.check("MCP anonl_scan_pools saved sample", async () => {
    const payload = await callTool(c, "anonl_scan_pools", { mode: "new" });
    assertSavedSample(payload);
    if (typeof payload.asOf !== "string" || !Number.isFinite(Date.parse(payload.asOf))) {
      throw new CheckFailure("missing capture time");
    }
    if (!Array.isArray(payload.rows) || payload.rows.length < 1 || payload.rows.length > 6) {
      throw new CheckFailure("expected 1 to 6 recorded rows");
    }
    const note = typeof payload.note === "string" ? payload.note : "";
    if (!/saved sample, not live/i.test(note)) throw new CheckFailure("scan note does not say saved sample");
    if (/\blive CoinGecko onchain data\b/i.test(note) && !/unavailable/i.test(note)) {
      throw new CheckFailure("scan note claims live data");
    }
    return `saved_sample, ${payload.rows.length} rows, asOf=${payload.asOf}`;
  });

  await c.check("MCP anonl_token_dossier saved sample", async () => {
    const payload = await callTool(c, "anonl_token_dossier", { mint: WIF_MINT });
    assertSavedSample(payload);
    if (payload.found !== true && payload.found !== undefined) throw new CheckFailure("expected a dossier card");
    const note = typeof payload.note === "string" ? payload.note : "";
    if (!/saved sample, not live/i.test(note)) throw new CheckFailure("dossier note does not say saved sample");
    if (disclaimerText(payload) !== COMPUTED_DISCLAIMER) throw new CheckFailure("missing app-computed disclaimer");
    return `saved_sample, asOf=${typeof payload.asOf === "string" ? payload.asOf : "n/a"}`;
  });

  await c.check("MCP anonl_scout_log saved sample", async () => {
    const payload = await callTool(c, "anonl_scout_log", { mode: "new" });
    assertSavedSample(payload);
    if (payload.status !== "not_live") throw new CheckFailure("expected status not_live");
    if (typeof payload.readOnlyNote !== "string" || !/nothing here is posted/i.test(payload.readOnlyNote)) {
      throw new CheckFailure("missing read-only posting disclaimer");
    }
    if (Array.isArray(payload.events) && payload.events.length > 0) {
      throw new CheckFailure("saved sample must not produce scout findings");
    }
    const note = typeof payload.note === "string" ? payload.note : "";
    if (!/saved sample, not live/i.test(note)) throw new CheckFailure("scout note does not say saved sample");
    return "saved_sample, not_live, nothing posted";
  });
}
