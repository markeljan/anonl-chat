import { createHash } from "node:crypto";
import { paidResponse, requirePayment } from "@/lib/x402/payment-engine";
import { currentBoardGrant, requireBoardGrant } from "@/lib/board/access";
import { readJsonObject } from "@/lib/http/read-json-object";
import { getBoardTeam, checkPostGate, recordPostForGate, getFeeConfig } from "@/lib/board/instance";
import { addBoardPost, BOARD_CHANNELS, flagBoardPost, listBoardPosts } from "@/lib/board/posts";

export const dynamic = "force-dynamic";

const paidPosts = new Map<string, ReturnType<typeof addBoardPost>>();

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
    } catch {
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
    const gate = checkPostGate(viewer);
    return Response.json({
      messages: listBoardPosts({
        channel,
        includeUnranked,
        includeFlagged,
        verifiedOnly,
        limit: Number.isFinite(limit) ? limit : 100,
      }),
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
    const gate = checkPostGate(authorAnonId);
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
        const { grantId } = payment.grant;
        const prior = paidPosts.get(grantId);
        if (prior) return paidResponse(payment, { post: prior, gate });
        const post = addBoardPost(postInput);
        paidPosts.set(grantId, post);
        recordPostForGate(authorAnonId);
        return paidResponse(payment, { post, gate });
      } catch {
        return json({ error: "Payment service unavailable" }, 503);
      }
    }
    const post = addBoardPost(postInput);
    recordPostForGate(authorAnonId);
    return json({ post, gate }, 201);
  }

  if (head === "flag" && request.method === "POST") {
    const body = await readJsonObject(request);
    if (!body) return json({ error: "invalid_json" }, 400);
    const postId = String(body.postId ?? "");
    if (!postId) return json({ error: "postId_required" }, 400);
    const post = flagBoardPost(
      postId,
      typeof body.reporterAnonId === "string" ? body.reporterAnonId : undefined,
    );
    if (!post) return json({ error: "post_not_found" }, 404);
    return json({ post });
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
  return team.fetch(request);
}

export const GET = route;
export const POST = route;
