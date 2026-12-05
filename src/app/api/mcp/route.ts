import { NextResponse } from "next/server";
import { handleMcpRequest, listMcpToolNames } from "@/lib/agents/mcp";
import { AGENT_CORS_HEADERS } from "@/lib/agents/origin";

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
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const result = await handleMcpRequest(body);
  if (result.json === null) {
    return new NextResponse(null, { status: result.status, headers: AGENT_CORS_HEADERS });
  }
  return NextResponse.json(result.json, { status: result.status, headers: AGENT_CORS_HEADERS });
}
