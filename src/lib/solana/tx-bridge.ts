import { createHash } from "node:crypto";
import { ACTIONS_CORS_HEADERS, type ActionPostResponse } from "@solana/actions";
import {
  address, appendTransactionMessageInstructions, compileTransaction, createSolanaRpc,
  createTransactionMessage, getBase64EncodedWireTransaction, getTransactionDecoder, pipe,
  setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash, type Instruction,
} from "@solana/kit";
import { SOLANA_MAINNET_CHAIN_ID } from "@/contracts/solana";

export const ACTION_HEADERS = {
  ...ACTIONS_CORS_HEADERS,
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": SOLANA_MAINNET_CHAIN_ID,
  "Cache-Control": "no-store",
};

export function actionJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: ACTION_HEADERS });
}

export function actionOptions() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}

export function actionTransaction(transaction: string, message: string, receiptUrl?: string): ActionPostResponse {
  return {
    type: "transaction", transaction, message,
    ...(receiptUrl ? { links: { next: { type: "post", href: receiptUrl } } } : {}),
  };
}

export function mainnetRpc() {
  return createSolanaRpc(process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com");
}

export async function buildUnsignedTransaction(payer: string, instructions: Instruction[]) {
  const { value: lifetime } = await mainnetRpc().getLatestBlockhash({ commitment: "confirmed" }).send({
    abortSignal: AbortSignal.timeout(7_000),
  });
  const transaction = pipe(
    createTransactionMessage({ version: 0 }),
    (message) => setTransactionMessageFeePayer(address(payer), message),
    (message) => setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
    (message) => appendTransactionMessageInstructions(instructions, message),
    compileTransaction,
  );
  return getBase64EncodedWireTransaction(transaction);
}

export function transactionMessageHash(base64: string): string {
  const tx = getTransactionDecoder().decode(Buffer.from(base64, "base64"));
  return createHash("sha256").update(Uint8Array.from(tx.messageBytes)).digest("hex");
}
