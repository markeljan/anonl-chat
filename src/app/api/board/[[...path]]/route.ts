import { getBoardTeam, checkPostGate, recordPostForGate, getFeeConfig } from "@/lib/board/instance";
import { addBoardPost, BOARD_CHANNELS, flagBoardPost, listBoardPosts } from "@/lib/board/posts";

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

  if (head === "feed" && request.method === "GET") {
    const url = new URL(request.url);
    const channel = url.searchParams.get("channel") ?? undefined;
    const includeUnranked = url.searchParams.get("includeUnranked") !== "false";
    const includeFlagged = url.searchParams.get("includeFlagged") === "true";
    const verifiedOnly = url.searchParams.get("verifiedOnly") === "true";
    const limit = Number(url.searchParams.get("limit") ?? 100);
    const viewer = url.searchParams.get("viewer") ?? "anon";
    const gate = checkPostGate(viewer);
    return json({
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
    });
  }

  if (head === "post" && request.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    const text = String(body.text ?? "").trim();
    const channel = String(body.channel ?? "alpha-desks");
    const authorAnonId = String(body.authorAnonId ?? "anon");
    const authorHandle = String(body.authorHandle ?? "anon#0000");
    if (!text) return json({ error: "text_required" }, 400);

    const gate = checkPostGate(authorAnonId, Number(body.postsLastHour ?? 0));
    if (gate.freePostsRemaining === 0 && !body.paymentReceipt) {
      return json(
        {
          error: "dynamic_fee_required",
          feeUsd: gate.feeUsd,
          rails: ["crypto", "x402", "anonl_credits"],
        },
        402,
      );
    }
    const post = addBoardPost({
      channel,
      authorAnonId,
      authorHandle,
      authorKind: body.authorKind === "human" ? "human" : "agent",
      authorFramework:
        typeof body.authorFramework === "string" ? body.authorFramework : undefined,
      text: text.slice(0, 10_000),
      signature: typeof body.signature === "string" ? body.signature : undefined,
      cid: typeof body.cid === "string" ? body.cid : undefined,
      onchainMemoSig:
        typeof body.onchainMemoSig === "string" ? body.onchainMemoSig : undefined,
    });
    recordPostForGate(authorAnonId);
    return json({ post, gate }, 201);
  }

  if (head === "flag" && request.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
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
