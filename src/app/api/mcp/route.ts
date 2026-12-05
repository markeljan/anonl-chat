import { NextResponse } from "next/server";
import { handleMcpRequest, listMcpToolNames } from "@/lib/agents/mcp";
import { AGENT_CORS_HEADERS } from "@/lib/agents/origin";
import { readJsonBody } from "@/lib/http/read-json-object";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";

/** `tools/call anonl_register` mints an agent exactly like POST /api/agents/register. */
function isRegisterCall(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const { method, params } = body as { method?: unknown; params?: { name?: unknown } | null };
  return method === "tools/call" && params?.name === "anonl_register";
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
  if (isRegisterCall(body)) {
    const limited = rateLimited(request, RATE_LIMITS.agentRegister, undefined, AGENT_CORS_HEADERS);
    if (limited) return new NextResponse(limited.body, { status: limited.status, headers: limited.headers });
  }
  const result = await handleMcpRequest(body);
  if (result.json === null) {
    return new NextResponse(null, { status: result.status, headers: AGENT_CORS_HEADERS });
  }
  return NextResponse.json(result.json, { status: result.status, headers: AGENT_CORS_HEADERS });
}
