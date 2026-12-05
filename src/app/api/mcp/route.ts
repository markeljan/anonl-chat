import { NextResponse } from "next/server";
import { handleMcpRequest, listMcpToolNames, rpcRateLimited } from "@/lib/agents/mcp";
import { AGENT_CORS_HEADERS } from "@/lib/agents/origin";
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
 * POST /api/agents/register); everything else counts against the generous `mcpRequest` bucket.
 */
function rulesFor(body: unknown): RateLimitRule[] {
  const { method, toolName } = rpcShape(body);
  if (method !== "tools/call") return [RATE_LIMITS.mcpRequest];
  return toolName === "anonl_register"
    ? [RATE_LIMITS.mcpToolCall, RATE_LIMITS.agentRegister]
    : [RATE_LIMITS.mcpToolCall];
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: AGENT_CORS_HEADERS });
}

export function GET(): NextResponse {
  return NextResponse.json(
    {
      name: "anonl",
      protocol: "json-rpc-2.0",
      methods: ["initialize", "tools/list", "tools/call"],
      tools: listMcpToolNames(),
    },
    { headers: AGENT_CORS_HEADERS },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const body = await readJsonBody(request);
  const client = clientAddress(request);
  for (const rule of rulesFor(body)) {
    const retryAfter = hitRateLimit(rule, client);
    if (retryAfter === undefined) continue;
    const { id } = rpcShape(body);
    return NextResponse.json(rpcRateLimited(id, retryAfter), {
      status: 429,
      headers: { ...AGENT_CORS_HEADERS, "Retry-After": String(retryAfter), "Cache-Control": "private, no-store" },
    });
  }
  const result = await handleMcpRequest(body, { callerKey: client });
  if (result.json === null) {
    return new NextResponse(null, { status: result.status, headers: AGENT_CORS_HEADERS });
  }
  return NextResponse.json(result.json, { status: result.status, headers: AGENT_CORS_HEADERS });
}
