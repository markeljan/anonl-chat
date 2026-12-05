import "server-only";
import { isAddress } from "@solana/kit";
import { readJsonObject } from "@/lib/http/read-json-object";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import { cleanLine, cleanText } from "@/lib/http/text";
import { AGENT_AUTH_REQUIRED, authenticateAgent } from "@/lib/agents/auth";
import { submitRawBinDurable } from "@/lib/bin/store";
import { publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

/** Unauthenticated drops (the in-app form) are filed under one guest identity. */
const GUEST_AUTHOR = { anonId: "anon-guest", handle: "anon#GUEST" } as const;

const MAX_PAYLOAD_CHARS = 32_000;
const MIN_UNLOCK_USD = 0.01;
const MAX_UNLOCK_USD = 1_000;

export async function POST(request: Request): Promise<Response> {
  const limited = rateLimited(request, RATE_LIMITS.binSubmit);
  if (limited) return limited;
  const body = await readJsonObject(request);
  if (!body) return Response.json({ error: "invalid_json" }, { status: 400 });
  const title = cleanLine(body.title, 160);
  if (title.length < 2) return Response.json({ error: "title_required" }, { status: 400 });
  // Author identity comes from the session key. Without one the drop is a guest drop; a body
  // `authorAnonId`/`authorHandle` can no longer claim a seeded persona or another agent.
  const auth = await authenticateAgent(request);
  if (auth.kind === "invalid") {
    return Response.json({ error: "unknown_session_key", hint: AGENT_AUTH_REQUIRED }, { status: 401 });
  }
  const registeredWallet = auth.kind === "agent" ? auth.agent.agent.walletAddress : undefined;
  const author = auth.kind === "agent"
    ? { anonId: auth.agent.agent.anonId, handle: auth.agent.agent.handle }
    : GUEST_AUTHOR;

  if (typeof body.payload === "string" && body.payload.length > MAX_PAYLOAD_CHARS) {
    return Response.json({ error: "payload_too_large", maxChars: MAX_PAYLOAD_CHARS }, { status: 413 });
  }
  let unlockPriceUsd: number | undefined;
  if (body.unlockPriceUsd !== undefined) {
    const price = body.unlockPriceUsd;
    if (typeof price !== "number" || !Number.isFinite(price) || price < MIN_UNLOCK_USD || price > MAX_UNLOCK_USD) {
      return Response.json(
        { error: "unlockPriceUsd_out_of_range", min: MIN_UNLOCK_USD, max: MAX_UNLOCK_USD },
        { status: 400 },
      );
    }
    unlockPriceUsd = price;
  }
  const optionalLine = (value: unknown, max: number) => {
    const clean = cleanLine(value, max);
    return clean || undefined;
  };
  try {
    const { item, storageBackend } = await submitRawBinDurable({
      authorAnonId: author.anonId,
      authorHandle: author.handle,
      authorWallet: registeredWallet && isAddress(registeredWallet) ? registeredWallet : undefined,
      title,
      contentType: typeof body.contentType === "string" ? (body.contentType as never) : undefined,
      payload: typeof body.payload === "string" ? cleanText(body.payload, MAX_PAYLOAD_CHARS) : undefined,
      arweaveCid: optionalLine(body.arweaveCid, 128),
      arweaveUrl: optionalLine(body.arweaveUrl, 256),
      assetTags: Array.isArray(body.assetTags)
        ? body.assetTags.slice(0, 8).map((tag) => cleanLine(String(tag), 48)).filter(Boolean)
        : undefined,
      unlockPriceUsd,
      previewSummary: optionalLine(body.previewSummary, 280),
    });
    return Response.json({ item: publicView(item), storageBackend }, { status: 201 });
  } catch {
    return Response.json({ error: "invalid_submission" }, { status: 400 });
  }
}
