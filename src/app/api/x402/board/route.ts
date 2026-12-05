import { boardPaymentSpec, paidResponse, requirePayment } from "@/lib/x402/payment-engine";

export async function GET(request: Request) {
  try {
    const payment = await requirePayment(request, boardPaymentSpec());
    return payment instanceof Response ? payment : paidResponse(payment);
  } catch {
    return Response.json({ error: "Payment service unavailable" }, { status: 503 });
  }
}
export const POST = GET;
