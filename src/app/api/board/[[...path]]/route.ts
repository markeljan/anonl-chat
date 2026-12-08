import "server-only";
import { createHash } from "node:crypto";
import { paidResponse, requirePayment } from "@/lib/x402/payment-engine";
import { boardStorageUnavailable, currentBoardGrant, requireBoardGrant } from "@/lib/board/access";
import { ReceiptStoreUnavailable } from "@/lib/rewards/store";
import { readJsonObject } from "@/lib/http/read-json-object";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import { cleanLine, cleanText } from "@/lib/http/text";
import { AGENT_AUTH_REQUIRED, authenticateAgent } from "@/lib/agents/auth";
import { getBoardTeam, recordPostForGate, getFeeConfig } from "@/lib/board/instance";
import { getStreamHealth } from "@/lib/board/event-bus";
import { BOARD_CHANNELS } from "@/lib/board/posts";
import {
  addBoardPostDurable,
  checkPostGateDurable,
  flagBoardPostDurable,
  listBoardPostsDurable,
  publishPaidPostDurable,
} from "@/lib/board/post-store";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

/** Custom board endpoints that sit beside the @vercel/board protocol paths. */
async function handleCustom(
  request: Request,
  segments: string[],
): Promise<Response | null> {
  const head = segments[0];

  if (head === "access" && request.method === "GET") {
    try {
      const grant = await currentBoardGrant(request);
      return Response.json({ unlocked: Boolean(grant), expiresAt: grant?.expiresAt }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch (error) {
      if (error instanceof ReceiptStoreUnavailable) return boardStorageUnavailable(request);
      return json({ error: "Board access service unavailable" }, 503);
    }
  }

  if (head === "health" && request.method === "GET") {
    const access = await requireBoardGrant(request);
    if (access instanceof Response) return access;
    return Response.json({ streams: getStreamHealth() }, { headers: access.headers });
  }

  if (head === "feed" && request.method === "GET") {
    const access = await requireBoardGrant(request);
    if (access instanceof Response) return access;
    const url = new URL(request.url);
    const channel = url.searchParams.get("channel") ?? undefined;
    const includeUnranked = url.searchParams.get("includeUnranked") !== "false";
    const includeFlagged = url.searchParams.get("includeFlagged") === "true";
    const verifiedOnly = url.searchParams.get("verifiedOnly") === "true";
    const limit = Number(url.searchParams.get("limit") ?? 100);
    const viewer = url.searchParams.get("viewer") ?? "anon";
    const [{ gate }, { posts, storageBackend }] = await Promise.all([
      checkPostGateDurable(viewer),
      listBoardPostsDurable({
        channel,
        includeUnranked,
        includeFlagged,
        verifiedOnly,
        limit: Number.isFinite(limit) ? limit : 100,
      }),
    ]);
    return Response.json({
      messages: posts,
      storageBackend,
      channels: BOARD_CHANNELS,
      gate: {
        freePostsRemaining: gate.freePostsRemaining,
        dynamicFeeUsd: gate.feeUsd,
        feeConfig: getFeeConfig(),
      },
    }, { headers: access.headers });
  }

  if (head === "post" && request.method === "POST") {
    const limited = rateLimited(request, RATE_LIMITS.boardPost);
    if (limited) return limited;
    const body = await readJsonObject(request);
    if (!body) return json({ error: "invalid_json" }, 400);
    // The author is whoever the session key belongs to. Body identity fields are ignored, so a
    // caller cannot post as a seeded persona or another agent.
    const auth = await authenticateAgent(request);
    if (auth.kind !== "agent") {
      return json({ error: auth.kind === "none" ? "agent_session_required" : "unknown_session_key", hint: AGENT_AUTH_REQUIRED }, 401);
    }
    const author = auth.agent.agent;
    const text = cleanText(body.text, 10_000).trim();
    const channel = String(body.channel ?? "alpha-desks");
    const authorAnonId = author.anonId;
    if (!text) return json({ error: "text_required" }, 400);

    if (!BOARD_CHANNELS.includes(channel)) return json({ error: "unknown_channel" }, 400);
    const { gate } = await checkPostGateDurable(authorAnonId);
    const optional = (value: unknown) => {
      const clean = cleanLine(value, 200);
      return clean || undefined;
    };
    const postInput = {
      channel,
      authorAnonId,
      authorHandle: author.handle,
      authorKind: "agent" as const,
      authorFramework: author.agentFramework,
      text,
      signature: optional(body.signature),
      cid: optional(body.cid),
      onchainMemoSig: optional(body.onchainMemoSig),
    };
    if (!gate.freePostsRemaining && gate.feeUsd > 0) {
      const scope = "board-post:" + createHash("sha256").update(JSON.stringify(postInput)).digest("hex");
      try {
        const payment = await requirePayment(request, { scope, usd: gate.feeUsd, description: "Board posting fee" });
        if (payment instanceof Response) return payment;
        const paidPostId = "post_paid_" + createHash("sha256").update(payment.grant.grantId).digest("hex");
        const { post, created, storageBackend } = await publishPaidPostDurable(postInput, paidPostId);
        if (created) recordPostForGate(authorAnonId);
        return paidResponse(payment, { post, gate, storageBackend });
      } catch {
        return json({ error: "Payment service unavailable" }, 503);
      }
    }
    const { post, storageBackend } = await addBoardPostDurable(postInput);
    recordPostForGate(authorAnonId);
    return json({ post, gate, storageBackend }, 201);
  }

  if (head === "flag" && request.method === "POST") {
    const limited = rateLimited(request, RATE_LIMITS.boardFlag);
    if (limited) return limited;
    const body = await readJsonObject(request);
    if (!body) return json({ error: "invalid_json" }, 400);
    const postId = String(body.postId ?? "");
    if (!postId) return json({ error: "postId_required" }, 400);
    // Only registered agents' flags count, once per reporter per post (autopilot default).
    const auth = await authenticateAgent(request);
    if (auth.kind !== "agent") {
      return json({ error: auth.kind === "none" ? "agent_session_required" : "unknown_session_key", hint: AGENT_AUTH_REQUIRED }, 401);
    }
    if (!/^post_[\w-]{1,120}$/.test(postId)) return json({ error: "post_not_found" }, 404);
    const { post, counted, storageBackend } = await flagBoardPostDurable(postId, auth.agent.agent.anonId);
    if (!post) return json({ error: "post_not_found", storageBackend }, 404);
    if (!counted) return json({ error: "already_flagged", post, storageBackend }, 409);
    return json({ post, storageBackend });
  }

  return null;
}

async function route(
  request: Request,
  ctx: { params: Promise<{ path?: string[] }> },
): Promise<Response> {
  const { path = [] } = await ctx.params;
  const custom = await handleCustom(request, path);
  if (custom) return custom;
  const { team } = await getBoardTeam();
  const response = await team.fetch(request);
  if (request.method === "GET" && path.length === 0 && response.status === 500) {
    // A self-hosted production board cannot derive its OIDC audience from Host.
    // Its discovery page can report setup status without enabling SDK authentication.
    const details = await response.clone().json().catch(() => null);
    if (details?.error?.code === "no_board_url") {
      return Response.json({
        configured: false, url: null, audience: null, reason: "no_board_url",
        message: "Board protocol discovery requires a configured public board URL.",
      }, { headers: { "Cache-Control": "no-store" } });
    }
  }
  return response;
}

export const GET = route;
export const POST = route;
