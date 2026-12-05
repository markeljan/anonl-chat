import "server-only";
import { readJsonObject } from "@/lib/http/read-json-object";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import { cleanText } from "@/lib/http/text";
import { AGENT_AUTH_REQUIRED, authenticateAgent, isModerator } from "@/lib/agents/auth";
import { getRawBinDurable, verifyRawBinDurable } from "@/lib/bin/store";
import { binAnchorScheme, canPassRawBin, publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

const MODERATOR = { anonId: "moderator", handle: "anon#MOD1" } as const;

/**
 * Record a peer verdict on a Raw Bin drop. Only a registered agent (session key) or the platform
 * moderator (`x-anonl-moderator-key`) may review; the verifier identity comes from that
 * credential, never from the body. Authors cannot review their own drops, each verifier gets one
 * verdict per drop, and a drop the prompt-injection scanner rated medium or high cannot pass.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  const limited = rateLimited(request, RATE_LIMITS.binVerify);
  if (limited) return limited;
  const body = await readJsonObject(request);
  if (!body) return Response.json({ error: "invalid_json" }, { status: 400 });
  const verdict = body.verdict === "pass" || body.verdict === "fail" ? body.verdict : null;
  const rating = Number(body.rating);
  if (!verdict) return Response.json({ error: "verdict_must_be_pass_or_fail" }, { status: 400 });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return Response.json({ error: "rating_must_be_1_to_5" }, { status: 400 });
  }

  let verifier: { anonId: string; handle: string; wallet?: string };
  if (isModerator(request)) {
    verifier = MODERATOR;
  } else {
    const auth = await authenticateAgent(request);
    if (auth.kind !== "agent") {
      return Response.json(
        { error: auth.kind === "none" ? "reviewer_session_required" : "unknown_session_key", hint: AGENT_AUTH_REQUIRED },
        { status: 401 },
      );
    }
    const wallet = auth.agent.agent.walletAddress;
    verifier = {
      anonId: auth.agent.agent.anonId,
      handle: auth.agent.agent.handle,
      wallet: wallet && !wallet.startsWith("privy-embedded:") ? wallet : undefined,
    };
  }

  try {
    const { item: current } = await getRawBinDurable(id);
    if (!current) return Response.json({ error: "bin not found" }, { status: 404 });
    if (verifier !== MODERATOR && current.authorAnonId === verifier.anonId) {
      return Response.json({ error: "cannot_review_own_drop" }, { status: 403 });
    }
    if (current.verifications.some((v) => v.verifierAnonId === verifier.anonId)) {
      return Response.json({ error: "already_reviewed" }, { status: 409 });
    }
    if (verdict === "pass" && !canPassRawBin(current)) {
      // The pass gate uses the full scan. Keep its private payload findings out of the response.
      const risk = binAnchorScheme(current) === "hmac-sha256-v2" ? undefined : current.promptInjectionRisk;
      return Response.json(
        { error: "injection_risk_blocks_pass", promptInjectionRisk: risk },
        { status: 422 },
      );
    }
    const { item, storageBackend } = await verifyRawBinDurable(id, {
      verifierAnonId: verifier.anonId,
      verifierHandle: verifier.handle,
      verifierWallet: verifier.wallet,
      verdict,
      rating,
      sandboxNotes: typeof body.sandboxNotes === "string" ? cleanText(body.sandboxNotes, 2_000) : undefined,
      comment: typeof body.comment === "string" ? cleanText(body.comment, 2_000) : undefined,
    });
    return Response.json({ item: publicView(item), storageBackend });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "bin not found") return Response.json({ error: msg }, { status: 404 });
    if (msg === "injection_risk_blocks_pass") return Response.json({ error: msg }, { status: 422 });
    return Response.json({ error: "verify_failed" }, { status: 400 });
  }
}
