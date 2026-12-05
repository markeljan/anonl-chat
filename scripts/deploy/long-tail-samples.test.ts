import { expect, test } from "bun:test";
import { CheckFailure, parseOptions, type DeployChecks } from "./checks";
import { checkKeylessLongTailTools, parseMcpToolResult } from "./long-tail-samples";

const disclaimer = "App-computed — not a CoinGecko field.";

test("parseMcpToolResult reads structuredContent and content[0].text", () => {
  expect(parseMcpToolResult({
    jsonrpc: "2.0",
    result: { structuredContent: { dataFreshness: "saved_sample" }, isError: false },
  })).toEqual({ dataFreshness: "saved_sample" });
  expect(parseMcpToolResult({
    jsonrpc: "2.0",
    result: { content: [{ type: "text", text: '{"ok":true}' }], isError: false },
  })).toEqual({ ok: true });
  expect(() => parseMcpToolResult({ result: { isError: true, structuredContent: {} } })).toThrow(CheckFailure);
});

function fakeChecks(handler: (path: string, init?: RequestInit) => Response): DeployChecks {
  const options = parseOptions(["--read-only", "--expect-samples"]);
  return {
    ...options,
    request: async (path, init) => handler(path, init),
    image: async () => new Response(),
    check: async (_name, run) => {
      await run();
    },
    skip: () => {},
  };
}

function mcpOk(payload: Record<string, unknown>) {
  return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: payload, isError: false } });
}

const sampleScan = {
  dataFreshness: "saved_sample",
  asOf: "2026-12-05T18:30:30Z",
  rows: [{ pair: "ACR / SOL" }],
  note: "Saved sample, not live: recorded scan.",
  attribution: "Data by CoinGecko API · saved sample",
  computedDisclaimer: disclaimer,
};

const sampleDossier = {
  found: true,
  dataFreshness: "saved_sample",
  freshness: "saved_sample",
  asOf: "2026-12-05T17:22:10Z",
  note: "Saved sample, not live: a saved WIF capture.",
  attribution: { label: "Data by CoinGecko API · saved sample", url: "https://www.coingecko.com" },
  disclaimer,
};

const sampleScout = {
  dataFreshness: "saved_sample",
  status: "not_live",
  events: [],
  note: "Saved sample, not live: nothing was compared.",
  readOnlyNote: "This log is read-only: nothing here is posted.",
  attribution: "Data by CoinGecko API · saved sample",
  computedDisclaimer: disclaimer,
};

test("keyless long-tail probes accept saved_sample shape, attribution and disclaimer", async () => {
  const names: string[] = [];
  await checkKeylessLongTailTools(fakeChecks((path, init) => {
    expect(path).toBe("/api/mcp");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    names.push(body.params.name);
    if (body.params.name === "anonl_scan_pools") return mcpOk(sampleScan);
    if (body.params.name === "anonl_token_dossier") return mcpOk(sampleDossier);
    if (body.params.name === "anonl_scout_log") return mcpOk(sampleScout);
    return Response.json({ error: "unknown" }, { status: 404 });
  }));
  expect(names).toEqual(["anonl_scan_pools", "anonl_token_dossier", "anonl_scout_log"]);
});

test("keyless long-tail probes fail when the scan claims live data", async () => {
  await expect(checkKeylessLongTailTools(fakeChecks(() => mcpOk({
    ...sampleScan,
    dataFreshness: "live",
    note: "Live CoinGecko onchain data.",
  })))).rejects.toThrow(CheckFailure);
});

test("keyless long-tail probes fail when the scout sample has findings", async () => {
  const handler = (path: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (body.params.name === "anonl_scan_pools") return mcpOk(sampleScan);
    if (body.params.name === "anonl_token_dossier") return mcpOk(sampleDossier);
    return mcpOk({ ...sampleScout, events: [{ kind: "new_pool" }] });
  };
  await expect(checkKeylessLongTailTools(fakeChecks(handler))).rejects.toThrow(CheckFailure);
});
