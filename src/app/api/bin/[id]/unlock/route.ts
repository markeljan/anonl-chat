import { PaymentRailSchema } from "@/contracts";
import { publicView, unlockRawBin } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // empty body is fine — defaults below
  }
  const rail = PaymentRailSchema.safeParse(body.rail ?? "anonl_credits");
  const viewerAnonId = String(body.viewerAnonId ?? "anon");
  if (!rail.success) {
    return Response.json({ error: "invalid_rail", rails: PaymentRailSchema.options }, { status: 400 });
  }
  try {
    const { item, payload } = unlockRawBin(id, {
      viewerAnonId,
      rail: rail.data,
      receipt: typeof body.receipt === "string" ? body.receipt : undefined,
    });
    return Response.json({ item: publicView(item), payload });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unlock_failed";
    const status = msg === "bin not found" ? 404 : msg === "payment required" ? 402 : 400;
    return Response.json({ error: msg }, { status });
  }
}
