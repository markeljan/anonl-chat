import { PaymentRailSchema, type PaymentRail } from "@/contracts";
import { getRawBin, publicView, unlockRawBin } from "@/lib/bin/vault";
import { binGrantCookie, rememberBinGrant } from "@/lib/bin/session";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";
import { boardGrantId, currentBoardGrant } from "@/lib/board/access";
import { checkReceiptStorage, ReceiptStoreUnavailable } from "@/lib/rewards/store";
import { readJsonObject } from "@/lib/http/read-json-object";
import { authorizeWallet } from "@/lib/solana/wallet-proof";
import { paidResponse, readPaymentGrant, requirePayment, unavailablePaymentStorage, unlockPaymentSpec } from "@/lib/x402/payment-engine";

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
    const grantId = typeof body.grantId === "string" ? body.grantId : binGrantCookie(request);
    const grant = grantId ? await readPaymentGrant(grantId, spec.scope) : undefined;
    if (grant) {
      const response = Response.json(content(grant.viewerId, grant.rail, grant.grantId), {
        headers: { "Cache-Control": "private, no-store" },
      });
      return rememberBinGrant(response, request, id, grant);
    }
    if (id === SAMPLE_BIN_CARD.submissionId) {
      const board = await currentBoardGrant(request);
      if (board) return Response.json(content(board.viewerId, board.rail, board.grantId), {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    await checkReceiptStorage();
    const payment = await requirePayment(request, spec);
    if (payment instanceof Response) return payment;
    const response = paidResponse(payment, content(payment.grant.viewerId, payment.grant.rail, payment.grant.grantId));
    return rememberBinGrant(response, request, id, payment.grant);
  } catch (error) {
    if (error instanceof ReceiptStoreUnavailable) {
      const hasGrant = Boolean(body.grantId || binGrantCookie(request) ||
        (id === SAMPLE_BIN_CARD.submissionId && boardGrantId(request)));
      return unavailablePaymentStorage(request, spec, hasGrant);
    }
    return Response.json({ error: "Unable to unlock this drop" }, { status: 503 });
  }
}
