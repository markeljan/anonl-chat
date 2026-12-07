import "server-only";
import { createHash } from "node:crypto";
import { ACTIONS_CORS_HEADERS, type ActionPostResponse } from "@solana/actions";
import {
  address, appendTransactionMessageInstructions, compileTransaction, createDefaultRpcTransport,
  createSolanaRpcFromTransport, createTransactionMessage, getBase64EncodedWireTransaction, getTransactionDecoder, pipe,
  setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash, type Instruction, type RpcTransport,
} from "@solana/kit";
import { SOLANA_MAINNET_CHAIN_ID } from "@/contracts/solana";
import { isLoopbackHttpUrl } from "@/lib/http/loopback-url";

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

const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const MAINNET_CHAIN_REFERENCE = SOLANA_MAINNET_CHAIN_ID.slice("solana:".length);
const genesisChecks = new Map<string, Promise<void>>();

/** RPC endpoints. `SOLANA_RPC_ONLY=1` skips public mainnet only when every configured URL is loopback. */
export function mainnetRpcUrls(): string[] {
  const configured = [process.env.SOLANA_RPC_URL, process.env.SOLANA_RPC_FALLBACK_URL, process.env.NEXT_PUBLIC_SOLANA_RPC_URL]
    .map((url) => url?.trim())
    .filter((url): url is string => Boolean(url));
  const pinLoopback =
    process.env.SOLANA_RPC_ONLY === "1" && configured.length > 0 && configured.every((url) => isLoopbackHttpUrl(url));
  if (!pinLoopback) configured.push(PUBLIC_MAINNET_RPC);
  return Array.from(new Set(configured));
}

function checkMainnetGenesis(url: string, transport: RpcTransport): Promise<void> {
  const cached = genesisChecks.get(url);
  if (cached) return cached;
  // Use the exact transport that will perform the read, including on failover. Concurrent
  // requests share the in-flight check. Keep successes and allow failed checks to retry.
  const check = createSolanaRpcFromTransport(transport).getGenesisHash()
    .send({ abortSignal: AbortSignal.timeout(2_000) })
    .then(hash => {
      if (!hash.startsWith(MAINNET_CHAIN_REFERENCE)) throw new Error("Solana RPC is not on mainnet");
    })
    .catch(error => {
      genesisChecks.delete(url);
      throw error;
    });
  genesisChecks.set(url, check);
  return check;
}

export function mainnetRpc({ verifyGenesis = false } = {}) {
  const urls = mainnetRpcUrls();
  const endpoints = urls.map(url => ({ url, transport: createDefaultRpcTransport({ url }) }));
  const failover: RpcTransport = async request => {
    let lastError: unknown;
    for (const { url, transport } of endpoints) {
      request.signal?.throwIfAborted();
      try {
        if (verifyGenesis) {
          await checkMainnetGenesis(url, transport);
          const timeout = AbortSignal.timeout(3_000);
          const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
          return await transport({ ...request, signal });
        }
        return await transport(request);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };
  return createSolanaRpcFromTransport(failover);
}

export async function buildUnsignedTransaction(payer: string, instructions: Instruction[], rpc = mainnetRpc()) {
  const { value: lifetime } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send({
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
