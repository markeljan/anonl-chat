import "server-only";
import type { BoardAccessGrant } from "@/contracts/board";
import { boardPaymentSpec, readPaymentGrant, requirePayment } from "@/lib/x402/payment-engine";

const cookieName = "anonl_board_grant";

export function currentBoardGrant(request: Request) {
  const cookie = request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  const grantId = request.headers.get("x-board-grant") ?? cookie;
  return grantId ? readPaymentGrant(grantId, boardPaymentSpec().scope) : undefined;
}

export function boardSessionHeaders(request: Request, grant: BoardAccessGrant, paymentResponse?: string) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return {
    "Cache-Control": "private, no-store",
    "Set-Cookie": cookieName + "=" + grant.grantId + "; Path=/api; HttpOnly; SameSite=Strict; Expires=" +
      new Date(grant.expiresAt).toUTCString() + secure,
    ...(paymentResponse ? { "PAYMENT-RESPONSE": paymentResponse } : {}),
  };
}

export async function requireBoardGrant(request: Request) {
  try {
    const grant = await currentBoardGrant(request);
    if (grant) return { grant, headers: { "Cache-Control": "private, no-store" } };
    const payment = await requirePayment(request, boardPaymentSpec());
    if (payment instanceof Response) return payment;
    return { grant: payment.grant, headers: boardSessionHeaders(request, payment.grant, payment.paymentResponse) };
  } catch {
    return Response.json({ error: "Board access service unavailable" }, { status: 503 });
  }
}
