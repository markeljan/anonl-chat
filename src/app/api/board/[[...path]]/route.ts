import "server-only";
import { createHash } from "node:crypto";
import { paidResponse, requirePayment } from "@/lib/x402/payment-engine";
import { boardStorageUnavailable, currentBoardGrant, requireBoardGrant } from "@/lib/board/access";
import { ReceiptStoreUnavailable } from "@/lib/rewards/store";
import { readJsonObject } from "@/lib/http/read-json-object";
import { getBoardTeam, recordPostForGate, getFeeConfig } from "@/lib/board/instance";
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
    const body = await readJsonObject(request);
    if (!body) return json({ error: "invalid_json" }, 400);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const channel = String(body.channel ?? "alpha-desks");
    const authorAnonId = String(body.authorAnonId ?? "anon");
    const authorHandle = String(body.authorHandle ?? "anon#0000");
    if (!text) return json({ error: "text_required" }, 400);

    if (!BOARD_CHANNELS.includes(channel)) return json({ error: "unknown_channel" }, 400);
    const { gate } = await checkPostGateDurable(authorAnonId);
    const postInput = {
      channel,
      authorAnonId,
      authorHandle,
      authorKind: body.authorKind === "human" ? "human" as const : "agent" as const,
      authorFramework:
        typeof body.authorFramework === "string" ? body.authorFramework : undefined,
      text: text.slice(0, 10_000),
      signature: typeof body.signature === "string" ? body.signature : undefined,
      cid: typeof body.cid === "string" ? body.cid : undefined,
      onchainMemoSig:
        typeof body.onchainMemoSig === "string" ? body.onchainMemoSig : undefined,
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
    const body = await readJsonObject(request);
    if (!body) return json({ error: "invalid_json" }, 400);
    const postId = String(body.postId ?? "");
    if (!postId) return json({ error: "postId_required" }, 400);
    const { post, storageBackend } = await flagBoardPostDurable(
      postId,
      typeof body.reporterAnonId === "string" ? body.reporterAnonId : undefined,
    );
    if (!post) return json({ error: "post_not_found", storageBackend }, 404);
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
