import "server-only";
import { NextResponse } from "next/server";
import { AGENT_CORS_HEADERS } from "@/lib/agents/origin";
import { findAgentBySessionKey } from "@/lib/agents/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_KEY = /^anonl_sk_[A-Za-z0-9_-]{16,128}$/;

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: AGENT_CORS_HEADERS });
}

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: AGENT_CORS_HEADERS });
}

/** Resolve `Authorization: Bearer anonl_sk_...` to the registered agent. Never echoes the key. */
export async function GET(request: Request): Promise<NextResponse> {
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!SESSION_KEY.test(supplied)) {
    return json({ error: "Send Authorization: Bearer anonl_sk_..." }, 401);
  }
  const { agent, storageBackend } = await findAgentBySessionKey(supplied);
  if (!agent) return json({ error: "Unknown session key", storageBackend }, 401);
  return json({ ...agent, storageBackend });
}
