import "server-only";
import { checkReceiptStorage, ReceiptStoreUnavailable } from "@/lib/rewards/store";
import type { BoardAccessGrant } from "@/contracts/board";
import { boardPaymentSpec, readPaymentGrant, requirePayment, unavailablePaymentStorage } from "@/lib/x402/payment-engine";

const cookieName = "anonl_board_grant";

export function boardGrantId(request: Request) {
  const cookie = request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  return request.headers.get("x-board-grant") ?? cookie;
}

export function currentBoardGrant(request: Request) {
  const grantId = boardGrantId(request);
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
    await checkReceiptStorage();
    const payment = await requirePayment(request, boardPaymentSpec());
    if (payment instanceof Response) return payment;
    return { grant: payment.grant, headers: boardSessionHeaders(request, payment.grant, payment.paymentResponse) };
  } catch (error) {
    if (error instanceof ReceiptStoreUnavailable) return boardStorageUnavailable(request);
    return Response.json({ error: "Board access service unavailable" }, {
      status: 503, headers: { "Cache-Control": "private, no-store" },
    });
  }
}

export function boardStorageUnavailable(request: Request) {
  const hasGrant = Boolean(boardGrantId(request));
  return unavailablePaymentStorage(request, boardPaymentSpec(), hasGrant);
}
