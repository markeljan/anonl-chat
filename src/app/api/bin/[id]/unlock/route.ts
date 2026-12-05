import { PaymentRailSchema, type PaymentRail } from "@/contracts";
import { getRawBin, publicView, unlockRawBin } from "@/lib/bin/vault";
import { readJsonObject } from "@/lib/http/read-json-object";
import { authorizeWallet } from "@/lib/solana/wallet-proof";
import { paidResponse, readPaymentGrant, requirePayment, unlockPaymentSpec } from "@/lib/x402/payment-engine";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  const body = await readJsonObject(request);
  if (!body) return Response.json({ error: "invalid_json" }, { status: 400 });
  if (body.rail !== undefined && !PaymentRailSchema.safeParse(body.rail).success) {
    return Response.json({ error: "invalid_rail", rails: PaymentRailSchema.options }, { status: 400 });
  }
  const item = getRawBin(id);
  if (!item) return Response.json({ error: "bin not found" }, { status: 404 });
  const spec = unlockPaymentSpec(id, item.unlockPriceUsd);
  const content = (viewerAnonId: string, rail: PaymentRail, receipt?: string) => {
    const { payload } = unlockRawBin(id, { viewerAnonId, rail, receipt });
    return { item: publicView(item), payload };
  };
  try {
    const owner = item.authorWallet && authorizeWallet(request, spec.scope);
    if (owner && owner.wallet === item.authorWallet) {
      return Response.json(content(item.authorAnonId, "crypto"), { headers: { "Cache-Control": "private, no-store" } });
    }
    const grant = typeof body.grantId === "string" ? await readPaymentGrant(body.grantId, spec.scope) : undefined;
    if (grant) {
      return Response.json(content(grant.viewerId, grant.rail, grant.grantId), { headers: { "Cache-Control": "private, no-store" } });
    }
    const payment = await requirePayment(request, spec);
    if (payment instanceof Response) return payment;
    return paidResponse(payment, content(payment.grant.viewerId, payment.grant.rail, payment.grant.grantId));
  } catch {
    return Response.json({ error: "Unable to unlock this drop" }, { status: 503 });
  }
}
