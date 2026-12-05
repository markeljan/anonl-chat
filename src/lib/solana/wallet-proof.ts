import { address } from "@solana/kit";
import { verifyEd25519Signature } from "./memo-anchor";

import { walletProofMessage } from "./wallet-message";

export function authorizeWallet(request: Request, scope: string) {
  const wallet = request.headers.get("x-wallet-address");
  const signature = request.headers.get("x-wallet-signature");
  const timestamp = request.headers.get("x-wallet-timestamp");
  const nonce = request.headers.get("x-wallet-nonce");
  if (!wallet || !signature || !timestamp || !nonce || !/^[a-zA-Z0-9_-]{16,80}$/.test(nonce) ||
      signature.length > 90 || !/^\d{13}$/.test(timestamp)) return;
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin;
  const time = Number(timestamp);
  if (time > Date.now() + 5_000 || time < Date.now() - 300_000) return;
  if (verifyEd25519Signature(wallet, walletProofMessage(origin, wallet, scope, timestamp, nonce), signature)) {
    return { wallet: address(wallet), nonce };
  }
}
