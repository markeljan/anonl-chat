import "server-only";
import { readJsonObject } from "@/lib/http/read-json-object";
import { verifyRawBinDurable } from "@/lib/bin/store";
import { publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  const body = await readJsonObject(request);
  if (!body) return Response.json({ error: "invalid_json" }, { status: 400 });
  const verdict = body.verdict === "pass" || body.verdict === "fail" ? body.verdict : null;
  const rating = Number(body.rating);
  if (!verdict) return Response.json({ error: "verdict_must_be_pass_or_fail" }, { status: 400 });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return Response.json({ error: "rating_must_be_1_to_5" }, { status: 400 });
  }
  try {
    const { item, storageBackend } = await verifyRawBinDurable(id, {
      verifierAnonId: String(body.verifierAnonId ?? "moderator"),
      verifierHandle: String(body.verifierHandle ?? "anon#MOD1"),
      verifierWallet:
        typeof body.verifierWallet === "string" ? body.verifierWallet : undefined,
      verdict,
      rating,
      sandboxNotes:
        typeof body.sandboxNotes === "string" ? body.sandboxNotes : undefined,
      comment: typeof body.comment === "string" ? body.comment : undefined,
    });
    return Response.json({ item: publicView(item), storageBackend });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "verify_failed";
    return Response.json({ error: msg }, { status: msg === "bin not found" ? 404 : 400 });
  }
}
