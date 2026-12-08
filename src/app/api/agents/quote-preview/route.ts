import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AGENT_CORS_HEADERS } from "@/lib/agents/origin";
import { QUOTE_PREVIEW_RATE_LIMIT, quotePreview, quotePreviewIssues } from "@/lib/agents/quote-preview";
import { clientAddress, rateLimited } from "@/lib/http/rate-limit";
import { logInternalError } from "@/lib/http/safe-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { ...AGENT_CORS_HEADERS, "Cache-Control": "private, no-store" };
const ALLOWED = new Set(["mint", "amountSol"]);

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: AGENT_CORS_HEADERS });
}

/**
 * HTTP twin of MCP `anonl_quote_preview`: a read-only Jupiter quote for SOL -> any Solana mint.
 * Never returns a transaction, a Blink or anything to sign. 200 for a quote and for "no route";
 * 400 for bad input; 429 over the per-client limit; 503 when Jupiter could not be asked.
 */
export async function GET(request: Request): Promise<Response> {
  const client = clientAddress(request);
  const limited = rateLimited(request, QUOTE_PREVIEW_RATE_LIMIT, client, AGENT_CORS_HEADERS);
  if (limited) return limited;
  const params = new URL(request.url).searchParams;
  const unknown = [...new Set(params.keys())].filter((key) => !ALLOWED.has(key));
  if (unknown.length > 0) {
    return NextResponse.json(
      { error: "invalid_request", issues: [{ path: "", message: `Unknown query parameter(s): ${unknown.join(", ")}. Accepted: mint, amountSol.` }] },
      { status: 400, headers: HEADERS },
    );
  }
  const amount = params.get("amountSol");
  try {
    const result = await quotePreview(
      {
        mint: params.get("mint") ?? undefined,
        // A non-numeric string becomes NaN, which the schema rejects with the fix-it message.
        ...(amount === null || amount.trim() === "" ? {} : { amountSol: Number(amount) }),
      },
      { callerKey: client },
    );
    const upstreamDown = result.routeFound === false && result.reason !== "no_route";
    return NextResponse.json(result, {
      status: upstreamDown ? 503 : 200,
      headers:
        upstreamDown && typeof result.retryAfterSeconds === "number"
          ? { ...HEADERS, "Retry-After": String(result.retryAfterSeconds) }
          : HEADERS,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "invalid_request", issues: quotePreviewIssues(error) }, { status: 400, headers: HEADERS });
    }
    // Upstream text can carry URLs or keys: never echo it.
    return NextResponse.json({ error: "internal_error", errorId: logInternalError("quote-preview", error) }, { status: 500, headers: HEADERS });
  }
}
