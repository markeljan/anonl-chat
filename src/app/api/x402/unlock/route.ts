import { getRawBin } from "@/lib/bin/vault";
import { z } from "zod";
import { paidResponse, requirePayment, unlockPaymentSpec } from "@/lib/x402/payment-engine";

const input = z.object({ id: z.string().regex(/^[\w-]{1,120}$/) });

async function handle(request: Request, value: unknown) {
  const parsed = input.safeParse(value);
  if (!parsed.success) return Response.json({ error: "An entry id is required" }, { status: 400 });
  try {
    const item = getRawBin(parsed.data.id);
    if (!item) return Response.json({ error: "Bin not found" }, { status: 404 });
    const payment = await requirePayment(request, unlockPaymentSpec(item.id, item.unlockPriceUsd));
    return payment instanceof Response ? payment : paidResponse(payment, { id: parsed.data.id });
  } catch {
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
