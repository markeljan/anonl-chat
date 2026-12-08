import { NextResponse } from "next/server";
import {
  acceptsMcpJson,
  handleMcpRequest,
  isSupportedProtocolVersion,
  listMcpToolNames,
  MCP_JSONRPC_METHODS,
  PROTOCOL_VERSION,
  rpcRateLimited,
  SUPPORTED_PROTOCOL_VERSIONS,
  wantsMcpSse,
} from "@/lib/agents/mcp";
import { AGENT_CORS_HEADERS, resolveAppOrigin } from "@/lib/agents/origin";
import { QUOTE_PREVIEW_RATE_LIMIT, QUOTE_PREVIEW_TOOL } from "@/lib/agents/quote-preview";
import { readJsonBody } from "@/lib/http/read-json-object";
import { clientAddress, hitRateLimit, RATE_LIMITS, type RateLimitRule } from "@/lib/http/rate-limit";

function rpcShape(body: unknown): { method?: unknown; id?: unknown; toolName?: unknown } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const { method, id, params } = body as { method?: unknown; id?: unknown; params?: { name?: unknown } | null };
  return { method, id, toolName: params && typeof params === "object" ? params.name : undefined };
}

/**
 * Per-client limits, most specific first: every `tools/call` counts against `mcpToolCall`;
 * `anonl_register` also counts against the shared registration bucket (same as
 * POST /api/agents/register); `anonl_quote_preview` also counts against its own bucket (shared
 * with GET /api/agents/quote-preview); everything else counts against the generous `mcpRequest` bucket.
 */
function rulesFor(body: unknown): RateLimitRule[] {
  const { method, toolName } = rpcShape(body);
  if (method !== "tools/call") return [RATE_LIMITS.mcpRequest];
  if (toolName === "anonl_register") return [RATE_LIMITS.mcpToolCall, RATE_LIMITS.agentRegister];
  // Each uncached quote preview is a Jupiter call (and at most one dossier lookup): its own bucket.
  if (toolName === QUOTE_PREVIEW_TOOL) return [RATE_LIMITS.mcpToolCall, QUOTE_PREVIEW_RATE_LIMIT];
  return [RATE_LIMITS.mcpToolCall];
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: AGENT_CORS_HEADERS });
}

export function DELETE(): NextResponse {
  return new NextResponse(null, {
    status: 405,
    headers: { ...AGENT_CORS_HEADERS, Allow: "GET, POST, OPTIONS" },
  });
}

export function GET(request?: Request): NextResponse {
  if (wantsMcpSse(request?.headers.get("accept"))) {
    return new NextResponse(null, {
      status: 405,
      headers: { ...AGENT_CORS_HEADERS, Allow: "POST, OPTIONS" },
    });
  }
  return NextResponse.json(
    {
      name: "anonl",
      protocol: "json-rpc-2.0",
      protocolVersion: PROTOCOL_VERSION,
      supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
      methods: [...MCP_JSONRPC_METHODS],
      tools: listMcpToolNames(),
    },
    { headers: AGENT_CORS_HEADERS },
  );
}

const MCP_POST_HEADERS: Record<string, string> = {
  ...AGENT_CORS_HEADERS,
  "Cache-Control": "private, no-store",
};

function unsupportedProtocolVersion(request: Request): NextResponse | undefined {
  const version = request.headers.get("mcp-protocol-version");
  if (version === null || isSupportedProtocolVersion(version)) return undefined;
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: `Bad Request: Unsupported protocol version: ${version}` },
    },
    { status: 400, headers: MCP_POST_HEADERS },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const rejected = unsupportedProtocolVersion(request);
  if (rejected) return rejected;
  if (!acceptsMcpJson(request.headers.get("accept"))) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: "Not Acceptable: this MCP endpoint responds with application/json; include application/json in Accept or omit Accept.",
        },
      },
      { status: 406, headers: MCP_POST_HEADERS },
    );
  }
  const body = await readJsonBody(request);
  const client = clientAddress(request);
  for (const rule of rulesFor(body)) {
    const retryAfter = hitRateLimit(rule, client);
    if (retryAfter === undefined) continue;
    const { id } = rpcShape(body);
    return NextResponse.json(rpcRateLimited(id, retryAfter), {
      status: 429,
      headers: { ...MCP_POST_HEADERS, "Retry-After": String(retryAfter) },
    });
  }
  const result = await handleMcpRequest(body, {
    callerKey: client,
    origin: resolveAppOrigin(request),
  });
  if (result.json === null) {
    return new NextResponse(null, { status: result.status, headers: MCP_POST_HEADERS });
  }
  return NextResponse.json(result.json, { status: result.status, headers: MCP_POST_HEADERS });
}
