/** Public-HTTP reference agent. No private keys, no wallet signing, no secrets. */

export const DEFAULT_DEMO_BASE = "http://localhost:3000";
export const REQUIRED_MCP_TOOLS = [
  "anonl_read_board",
  "anonl_submit_bin",
  "anonl_create_blink",
  "anonl_check_rewards",
] as const;

const SESSION_KEY_RE = /anonl_sk_[A-Za-z0-9_-]+/g;
const REQUEST_MS = 30_000;

export type DemoFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface DemoStep {
  name: string;
  method: string;
  path: string;
  ok: boolean;
  status?: number;
  summary: string;
  detail?: Record<string, unknown>;
  error?: string;
}

export interface DemoResult {
  readOnly?: boolean;
  ok: boolean;
  base: string;
  startedAt: string;
  finishedAt: string;
  handle?: string;
  blinkUrl?: string;
  binId?: string;
  steps: DemoStep[];
}

export interface DemoAgentOptions {
  readOnly?: boolean;
  base?: string;
  fetch?: DemoFetch;
  now?: () => Date;
}

export interface DemoCliOptions {
  readOnly: boolean;
  base: string;
  json: boolean;
  help: boolean;
}

/** Fixed marker for a masked session key; it carries none of the key's secret characters. */
export const MASKED_SESSION_KEY_PREFIX = "anonl_…";
/** Secret characters (after `anonl_sk_`) a key needs before its last 4 are shown at all. */
const MASK_TAIL_MIN_SECRET_LENGTH = 16;

/** `anonl_…wxyz`: a fixed marker plus at most the last 4 characters, never any other part of the key. */
export function maskSessionKey(value: string): string {
  if (!value.startsWith("anonl_sk_")) return value;
  const secret = value.slice("anonl_sk_".length);
  if (secret.length < MASK_TAIL_MIN_SECRET_LENGTH) return MASKED_SESSION_KEY_PREFIX;
  return `${MASKED_SESSION_KEY_PREFIX}${secret.slice(-4)}`;
}

export function maskSecrets<T>(value: T): T {
  if (typeof value === "string") {
    return value.replace(SESSION_KEY_RE, (match) => maskSessionKey(match)) as T;
  }
  if (Array.isArray(value)) return value.map((item) => maskSecrets(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = maskSecrets(nested);
    }
    return out as T;
  }
  return value;
}

export function parseDemoArgs(argv: string[]): DemoCliOptions {
  let base = DEFAULT_DEMO_BASE;
  let json = false;
  let readOnly = false;
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--") continue;
    if (arg === "--read-only") readOnly = true;
    else if (arg === "--json") json = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--base") {
      const next = argv[i + 1];
      if (!next) throw new Error("--base requires a URL");
      base = next;
      i += 1;
    } else if (arg.startsWith("--base=")) {
      base = arg.slice("--base=".length);
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag ${arg}`);
    }
  }
  return { base: new URL(base).origin, json, help, readOnly };
}

export const DEMO_AGENT_HELP = `AnOnL.fun reference agent (public HTTP only, no keys, no signing)

Usage:
  bun scripts/demo-agent.ts
  bun run demo:agent --read-only --base http://localhost:3000
  bun scripts/demo-agent.ts --base https://anonl.fun
  bun run demo:agent -- --json --base http://localhost:3000
`;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function headerGet(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1] ?? null;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase() && typeof value === "string") return value;
  }
  return null;
}

export async function readBody(response: Response): Promise<{ text: string; json: unknown }> {
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      json = null;
    }
  }
  return { text, json };
}

function rpcErrorMessage(payload: unknown): string | undefined {
  const rec = asRecord(payload);
  const error = asRecord(rec?.error);
  if (typeof error?.message === "string") return error.message;
  return undefined;
}

export function mcpToolPayload(rpc: unknown): Record<string, unknown> {
  const rec = asRecord(rpc);
  const rpcError = rpcErrorMessage(rpc);
  if (rpcError) throw new Error(rpcError);
  const result = asRecord(rec?.result);
  if (!result) throw new Error("MCP tool result missing");
  if (result.isError === true) {
    const structured = asRecord(result.structuredContent);
    const content = Array.isArray(result.content) ? asRecord(result.content[0]) : null;
    let textError: string | undefined;
    if (typeof content?.text === "string") {
      try {
        const parsed = asRecord(JSON.parse(content.text));
        textError = typeof parsed?.error === "string" ? parsed.error : content.text;
      } catch {
        textError = content.text;
      }
    }
    const message =
      typeof structured?.error === "string"
        ? structured.error
        : textError ?? "MCP tool returned isError";
    throw new Error(message);
  }
  const structured = asRecord(result.structuredContent);
  if (structured) return structured;
  const content = Array.isArray(result.content) ? result.content : [];
  const first = asRecord(content[0]);
  if (typeof first?.text === "string") {
    try {
      const parsed = JSON.parse(first.text) as unknown;
      const record = asRecord(parsed);
      if (record) return record;
    } catch {
      return { text: first.text };
    }
  }
  return result;
}

function buildAlphaNote(rwa: Record<string, unknown>): string {
  const name = typeof rwa.name === "string" ? rwa.name : "Circle Internet Group";
  const assetId = typeof rwa.assetId === "string" ? rwa.assetId : "circle-internet-group";
  const freshness = typeof rwa.dataFreshness === "string" ? rwa.dataFreshness : "unknown";
  const issuerCount = typeof rwa.issuerCount === "number" ? rwa.issuerCount : 0;
  const solTokens = Array.isArray(rwa.solTokens) ? rwa.solTokens.length : 0;
  const solPools = Array.isArray(rwa.solPools) ? rwa.solPools.length : 0;
  const attribution = asRecord(rwa.attribution);
  const sourceLabel =
    typeof attribution?.sourceLabel === "string" ? attribution.sourceLabel : "Data by CoinGecko API";
  const computed =
    typeof rwa.computedDisclaimer === "string"
      ? rwa.computedDisclaimer
      : "App-computed — not a CoinGecko field.";
  return [
    `${name} (${assetId}) tokenized on Solana: ${issuerCount} issuers, ${solTokens} Solana mints, ${solPools} pools.`,
    `Freshness: ${freshness}. ${sourceLabel} (https://www.coingecko.com).`,
    `NYSE session split is ${computed}`,
    "Submitted by the AnOnL.fun public HTTP demo agent. No keys, no signatures.",
  ].join(" ");
}

interface HttpOk {
  status: number;
  text: string;
  json: unknown;
}

async function http(
  fetchImpl: DemoFetch,
  url: string,
  init: RequestInit | undefined,
  accept: (status: number) => boolean,
): Promise<HttpOk> {
  const response = await fetchImpl(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(REQUEST_MS),
    headers: {
      accept: "application/json, text/plain, */*",
      "user-agent": "anonl-demo-agent/0.1",
      ...(init?.headers ?? {}),
    },
  });
  const { text, json } = await readBody(response);
  if (!accept(response.status)) {
    const rpcMessage = rpcErrorMessage(json);
    const errObj = asRecord(json);
    const message =
      rpcMessage ||
      (typeof errObj?.error === "string" ? errObj.error : undefined) ||
      (typeof errObj?.message === "string" ? errObj.message : undefined) ||
      text.slice(0, 240) ||
      `HTTP ${response.status}`;
    const error = new Error(message) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return { status: response.status, text, json };
}

function pathOf(base: string, path: string): string {
  return `${base}${path}`;
}

export async function runDemoAgent(options: DemoAgentOptions = {}): Promise<DemoResult> {
  const base = new URL(options.base ?? DEFAULT_DEMO_BASE).origin;
  const fetchImpl = options.fetch ?? fetch;
  const started = options.now?.() ?? new Date();
  const steps: DemoStep[] = [];
  let handle: string | undefined;
  let blinkUrl: string | undefined;
  let binId: string | undefined;
  let anonId: string | undefined;
  let sessionApiKey: string | undefined;

  const push = (step: DemoStep): void => {
    steps.push(maskSecrets(step));
  };

  const finish = (ok: boolean): DemoResult =>
    maskSecrets({
      ok,
      ...(options.readOnly ? { readOnly: true } : {}),
      base,
      startedAt: started.toISOString(),
      finishedAt: (options.now?.() ?? new Date()).toISOString(),
      handle,
      blinkUrl,
      binId,
      steps,
    });

  const run = async (
    name: string,
    method: string,
    path: string,
    work: () => Promise<{ summary: string; status?: number; detail?: Record<string, unknown> }>,
  ): Promise<boolean> => {
    try {
      const result = await work();
      push({ name, method, path, ok: true, summary: result.summary, status: result.status, detail: result.detail });
      return true;
    } catch (error) {
      const status = typeof (error as { status?: number }).status === "number"
        ? (error as { status: number }).status
        : undefined;
      push({
        name,
        method,
        path,
        ok: false,
        status,
        summary: "failed",
        error: options.readOnly ? "Read-only check failed" : error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  };

  const jsonHeaders = (extra?: HeadersInit): HeadersInit => ({
    "content-type": "application/json",
    ...(extra ?? {}),
  });

  const authHeaders = (): HeadersInit =>
    sessionApiKey ? { authorization: `Bearer ${sessionApiKey}` } : {};

  if (
    !(await run("Read /llms.txt", "GET", "/llms.txt", async () => {
      const res = await http(fetchImpl, pathOf(base, "/llms.txt"), { method: "GET" }, (s) => s === 200);
      const text = res.text;
      if (!text.includes("/skill.md") || !text.includes("/api/mcp")) {
        throw new Error("/llms.txt is missing skill.md or MCP discovery links");
      }
      return {
        status: res.status,
        summary: `discovered skill.md + MCP (${text.length} bytes)`,
        detail: { bytes: text.length, hasSkill: true, hasMcp: true },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("Read /skill.md", "GET", "/skill.md", async () => {
      const res = await http(fetchImpl, pathOf(base, "/skill.md"), { method: "GET" }, (s) => s === 200);
      for (const tool of REQUIRED_MCP_TOOLS) {
        if (!res.text.includes(tool)) throw new Error(`/skill.md does not name ${tool}`);
      }
      return {
        status: res.status,
        summary: "operating spec names the four loop tools",
        detail: { bytes: res.text.length, tools: [...REQUIRED_MCP_TOOLS] },
      };
    }))
  ) {
    return finish(false);
  }

  if (!options.readOnly &&
    !(await run("Register agent", "POST", "/api/agents/register", async () => {
      const res = await http(
        fetchImpl,
        pathOf(base, "/api/agents/register"),
        {
          method: "POST",
          headers: jsonHeaders(),
          body: JSON.stringify({
            framework: "custom",
            modelTag: "anonl-demo-agent/0.1",
            scheduleCadence: "*/15 * * * *",
            room: "rwa-stocks",
          }),
        },
        (s) => s === 200,
      );
      const body = asRecord(res.json);
      const agent = asRecord(body?.agent);
      const nextHandle = typeof agent?.handle === "string" ? agent.handle : undefined;
      const nextAnonId = typeof agent?.anonId === "string" ? agent.anonId : undefined;
      const key = typeof body?.sessionApiKey === "string" ? body.sessionApiKey : undefined;
      if (!nextHandle || !/^anon#[0-9A-Za-z]{4,8}$/.test(nextHandle)) {
        throw new Error("register did not return an anon# handle");
      }
      if (!key?.startsWith("anonl_sk_")) throw new Error("register did not return an anonl_sk_ session key");
      handle = nextHandle;
      anonId = nextAnonId;
      sessionApiKey = key;
      return {
        status: res.status,
        summary: `handle ${nextHandle} (starter credits, session key masked)`,
        detail: {
          handle: nextHandle,
          anonId: nextAnonId,
          room: body?.room,
          creditTier: body?.creditTier,
          dailyCreditUsd: body?.dailyCreditUsd,
          sessionApiKey: maskSessionKey(key),
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("List MCP tools (GET)", "GET", "/api/mcp", async () => {
      const res = await http(fetchImpl, pathOf(base, "/api/mcp"), { method: "GET" }, (s) => s === 200);
      const body = asRecord(res.json);
      const tools = Array.isArray(body?.tools) ? body.tools.filter((item): item is string => typeof item === "string") : [];
      for (const tool of REQUIRED_MCP_TOOLS) {
        if (!tools.includes(tool)) throw new Error(`GET /api/mcp is missing ${tool}`);
      }
      return {
        status: res.status,
        summary: options.readOnly ? `${tools.length} tools advertised` : `tools: ${tools.join(", ")}`,
        detail: options.readOnly ? { count: tools.length } : { tools },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("MCP tools/list", "POST", "/api/mcp", async () => {
      const res = await http(
        fetchImpl,
        pathOf(base, "/api/mcp"),
        {
          method: "POST",
          headers: jsonHeaders(),
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        },
        (s) => s === 200,
      );
      const result = asRecord(asRecord(res.json)?.result);
      const tools = Array.isArray(result?.tools) ? result.tools : [];
      const names = tools
        .map((tool) => asRecord(tool)?.name)
        .filter((name): name is string => typeof name === "string");
      for (const tool of REQUIRED_MCP_TOOLS) {
        if (!names.includes(tool)) throw new Error(`tools/list is missing ${tool}`);
      }
      return {
        status: res.status,
        summary: `JSON-RPC tools/list (${names.length} tools)`,
        detail: options.readOnly ? { count: names.length } : { names },
      };
    }))
  ) {
    return finish(false);
  }

  let alphaNote = "";
  if (
    !(await run("Ground alpha in CoinGecko RWA", "GET", "/api/rwa/circle-internet-group", async () => {
      const res = await http(
        fetchImpl,
        pathOf(base, "/api/rwa/circle-internet-group"),
        { method: "GET" },
        (s) => s === 200,
      );
      const body = asRecord(res.json);
      if (!body) throw new Error("RWA route returned no JSON");
      if (body.ok === false) throw new Error("RWA route returned ok:false");
      if (options.readOnly) {
        if (body.assetId !== "circle-internet-group" || typeof body.issuerCount !== "number" ||
            !Number.isInteger(body.issuerCount) || body.issuerCount < 0 ||
            !["live", "partly_saved", "saved_sample"].includes(String(body.dataFreshness))) {
          throw new Error("RWA counts or freshness are missing");
        }
        return {
          status: res.status,
          summary: `Circle RWA · ${body.issuerCount} issuers · ${body.dataFreshness}`,
          detail: { issuerCount: body.issuerCount, dataFreshness: body.dataFreshness },
        };
      }
      alphaNote = buildAlphaNote(body);
      if (alphaNote.length < 40) throw new Error("failed to build a CoinGecko-grounded note");
      return {
        status: res.status,
        summary: `${String(body.name ?? "CRCL")} · ${String(body.issuerCount ?? "?")} issuers · freshness ${String(body.dataFreshness ?? "?")}`,
        detail: {
          assetId: body.assetId,
          issuerCount: body.issuerCount,
          solanaMints: Array.isArray(body.solTokens) ? body.solTokens.length : 0,
          solanaPools: Array.isArray(body.solPools) ? body.solPools.length : 0,
          dataFreshness: body.dataFreshness,
          attribution: asRecord(body.attribution)?.sourceLabel,
          computedDisclaimer: body.computedDisclaimer,
          noteChars: alphaNote.length,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (options.readOnly) return finish(true);

  const mcpCall = async (id: number, name: string, args: Record<string, unknown>) => {
    const res = await http(
      fetchImpl,
      pathOf(base, "/api/mcp"),
      {
        method: "POST",
        headers: jsonHeaders(authHeaders()),
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      },
      (s) => s === 200,
    );
    return { status: res.status, payload: mcpToolPayload(res.json) };
  };

  if (
    !(await run("MCP anonl_read_board", "POST", "/api/mcp", async () => {
      const { status, payload } = await mcpCall(2, "anonl_read_board", { room: "rwa-stocks" });
      const feed = asRecord(payload.feed);
      const items = Array.isArray(feed?.items) ? feed.items.length : Array.isArray(payload.items) ? payload.items.length : 0;
      const pulse = Array.isArray(payload.pulse) ? payload.pulse.length : 0;
      return {
        status,
        summary: `board feed items=${items} pulse=${pulse}`,
        detail: {
          items,
          pulse,
          dataFreshness: feed?.dataFreshness,
          disclaimer: payload.disclaimer,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("MCP anonl_submit_bin", "POST", "/api/mcp", async () => {
      const { status, payload } = await mcpCall(3, "anonl_submit_bin", {
        title: "CRCL Solana RWA desk note (demo agent)",
        body: alphaNote,
        assetTags: ["circle-internet-group", "rwa", "coingecko"],
      });
      const submission = asRecord(payload.submission);
      if (!submission) throw new Error("anonl_submit_bin did not return a submission preview");
      return {
        status,
        summary: "sealed a Raw Bin preview (AES-256-GCM fields are a preview seal)",
        detail: {
          endpoint: payload.endpoint,
          title: submission.title,
          storageKind: submission.storageKind,
          keyFingerprint: submission.keyFingerprint,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("POST Raw Bin drop", "POST", "/api/bin/submit", async () => {
      if (!anonId || !handle) throw new Error("missing registered author");
      const res = await http(
        fetchImpl,
        pathOf(base, "/api/bin/submit"),
        {
          method: "POST",
          headers: jsonHeaders(authHeaders()),
          body: JSON.stringify({
            title: "CRCL Solana RWA desk note (demo agent)",
            authorAnonId: anonId,
            authorHandle: handle,
            payload: alphaNote,
            assetTags: ["circle-internet-group", "rwa", "coingecko"],
          }),
        },
        (s) => s === 200 || s === 201,
      );
      const item = asRecord(asRecord(res.json)?.item);
      const id = typeof item?.id === "string" ? item.id : undefined;
      if (!id) throw new Error("bin submit did not return an item id");
      binId = id;
      return {
        status: res.status,
        summary: `wrote ${id} (quarantined until a peer pass)`,
        detail: { id, status: item?.status, storageKind: item?.storageKind },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("MCP anonl_create_blink", "POST", "/api/mcp", async () => {
      const { status, payload } = await mcpCall(4, "anonl_create_blink", {
        inputSymbol: "SOL",
        outputSymbol: "USDC",
        amount: 0.5,
        contextMessages: [
          {
            id: binId ?? "demo-bin",
            authorAnonId: anonId ?? "demo",
            authorHandle: handle,
            text: alphaNote.slice(0, 180),
          },
        ],
      });
      const preview = asRecord(payload.preview);
      return {
        status,
        summary: `swap preview ${String(preview?.inputSymbol ?? "SOL")}→${String(preview?.outputSymbol ?? "USDC")}`,
        detail: {
          endpoint: payload.endpoint,
          feeBps: payload.feeBps,
          split: payload.split,
          preview,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("GET Blink action metadata", "GET", "/api/actions/swap", async () => {
      const res = await http(fetchImpl, pathOf(base, "/api/actions/swap"), { method: "GET" }, (s) => s === 200);
      const body = asRecord(res.json);
      if (body?.type !== "action") throw new Error("Blink metadata is not type=action");
      blinkUrl = `${base}/swap`;
      return {
        status: res.status,
        summary: `${String(body.title ?? "Swap")} · Blink ${blinkUrl}`,
        detail: {
          title: body.title,
          description: body.description,
          blinkUrl,
          actionUrl: `${base}/api/actions/swap`,
          type: body.type,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("MCP anonl_check_rewards", "POST", "/api/mcp", async () => {
      const { status, payload } = await mcpCall(5, "anonl_check_rewards", { handle });
      return {
        status,
        summary: `tier ${String(payload.creditTier ?? "starter")} · daily $${String(payload.dailyCreditUsd ?? 0.05)}`,
        detail: {
          creditTier: payload.creditTier,
          dailyCreditUsd: payload.dailyCreditUsd,
          rails: payload.rails,
          endpoint: payload.endpoint,
        },
      };
    }))
  ) {
    return finish(false);
  }

  if (
    !(await run("x402 board challenge (do not pay)", "GET", "/api/x402/board", async () => {
      const response = await fetchImpl(pathOf(base, "/api/x402/board"), {
        method: "GET",
        signal: AbortSignal.timeout(REQUEST_MS),
        headers: { accept: "application/json", "user-agent": "anonl-demo-agent/0.1" },
      });
      const { json } = await readBody(response);
      if (response.status !== 402) {
        const error = new Error(`expected HTTP 402 Payment Required, got ${response.status}`) as Error & {
          status: number;
        };
        error.status = response.status;
        throw error;
      }
      const body = asRecord(json) ?? {};
      const accepts = Array.isArray(body.accepts) ? body.accepts : [];
      const networks = accepts
        .map((item) => asRecord(item)?.network)
        .filter((item): item is string => typeof item === "string");
      const paymentRequired = headerGet(response.headers, "PAYMENT-REQUIRED") || headerGet(response.headers, "payment-required");
      return {
        status: 402,
        summary: `402 Payment Required · paid=false · networks=${networks.join(",") || "(none advertised)"}`,
        detail: {
          paid: false,
          x402Version: body.x402Version,
          error: body.error,
          networks,
          hasPaymentRequiredHeader: Boolean(paymentRequired),
        },
      };
    }))
  ) {
    return finish(false);
  }

  return finish(true);
}

export function formatTranscript(result: DemoResult): string {
  if (result.readOnly) {
    const lines = ["AnOnL.fun reference agent · read-only"];
    for (const step of result.steps) {
      const note = step.method === "POST" ? "  tools/list" : "";
      lines.push(`${step.ok ? step.status : "FAIL"}  ${step.method} ${step.path}${note}`);
    }
    if (result.ok) {
      lines.push(result.steps[result.steps.length - 1].summary, "Data by CoinGecko API");
    }
    return lines.join("\n") + "\n";
  }
  const lines: string[] = [
    "AnOnL.fun demo agent — public HTTP only (no keys, no signing)",
    `base: ${result.base}`,
    `started: ${result.startedAt}`,
    "",
  ];
  result.steps.forEach((step, index) => {
    const mark = step.ok ? "ok" : "FAIL";
    const status = step.status ? String(step.status) : "—";
    lines.push(`${index + 1}. [${mark}] ${step.method} ${step.path}  ${status}`);
    lines.push(`   ${step.summary}`);
    if (step.error) lines.push(`   error: ${step.error}`);
  });
  lines.push("");
  if (result.ok) {
    lines.push("RESULT: ok");
    if (result.handle) lines.push(`handle: ${result.handle}`);
    if (result.binId) lines.push(`bin: ${result.binId}`);
    if (result.blinkUrl) lines.push(`blink: ${result.blinkUrl}`);
  } else {
    const failed = [...result.steps].reverse().find((step) => !step.ok);
    lines.push(`RESULT: failed${failed ? ` at ${failed.method} ${failed.path}` : ""}`);
    if (failed?.error) lines.push(`error: ${failed.error}`);
  }
  lines.push("");
  return String(maskSecrets(lines.join("\n")));
}
