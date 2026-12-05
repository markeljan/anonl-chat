import { rememberBinGrant } from "@/lib/bin/session";
import { getRawBin } from "@/lib/bin/vault";
import { checkReceiptStorage, ReceiptStoreUnavailable } from "@/lib/rewards/store";
import { z } from "zod";
import { paidResponse, requirePayment, unavailablePaymentStorage, unlockPaymentSpec } from "@/lib/x402/payment-engine";

const input = z.object({ id: z.string().regex(/^[\w-]{1,120}$/) });

async function handle(request: Request, value: unknown) {
  const parsed = input.safeParse(value);
  if (!parsed.success) return Response.json({ error: "An entry id is required" }, { status: 400 });
  const item = getRawBin(parsed.data.id);
  if (!item) return Response.json({ error: "Bin not found" }, { status: 404 });
  const spec = unlockPaymentSpec(item.id, item.unlockPriceUsd);
  try {
    await checkReceiptStorage();
    const payment = await requirePayment(request, spec);
    if (payment instanceof Response) return payment;
    return rememberBinGrant(paidResponse(payment, { id: item.id }), request, item.id, payment.grant);
  } catch (error) {
    if (error instanceof ReceiptStoreUnavailable) return unavailablePaymentStorage(request, spec);
    return Response.json({ error: "Payment service unavailable" }, { status: 503 });
  }
}

export function GET(request: Request) {
  return handle(request, { id: new URL(request.url).searchParams.get("id") });
}

export async function POST(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  return handle(request, id ? { id } : await request.json().catch(() => null));
}
