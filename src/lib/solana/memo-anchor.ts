import "server-only";
import { createHash, createPublicKey, verify } from "node:crypto";
import { address, createNoopSigner, getBase58Decoder, getBase58Encoder, type Signature } from "@solana/kit";
import { getAddMemoInstruction, MEMO_PROGRAM_ADDRESS } from "@solana-program/memo";
import { buildUnsignedTransaction, mainnetRpc } from "./tx-bridge";

type AnchorProof = { dropId: string } & (
  | { cid: string; hmacSha256?: never }
  | { hmacSha256: string; cid?: never }
);

export function memoAnchorText(proof: AnchorProof) {
  const valid = proof.hmacSha256 !== undefined
    ? proof.cid === undefined && /^[a-f0-9]{64}$/.test(proof.hmacSha256)
    : /^[A-Za-z0-9_-]{1,120}$/.test(proof.cid ?? "");
  if (!valid) {
    throw new RangeError("Invalid vault commitment or Arweave ID");
  }
  // Equal content can belong to separate drops. Bind the receipt to this stored drop as well.
  const dropHash = createHash("sha256").update(proof.dropId, "utf8").digest("hex");
  return JSON.stringify({ app: "anonl", dropHash, cid: proof.cid, hmacSha256: proof.hmacSha256 });
}

export function buildMemoAnchorTransaction(wallet: string, proof: AnchorProof) {
  return buildUnsignedTransaction(wallet, [getAddMemoInstruction({
    memo: memoAnchorText(proof), signers: [createNoopSigner(address(wallet))],
  })], mainnetRpc({ verifyGenesis: true }));
}

export async function verifyMemoAnchor(signature: Signature, memo: string, expectedPayer?: string) {
  const result = await mainnetRpc({ verifyGenesis: true }).getTransaction(signature, {
    commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 1,
  }).send({ abortSignal: AbortSignal.timeout(7_000) });
  if (!result) return "transaction_not_finalized";
  if (!result.meta || result.meta.err !== null) return "transaction_unsuccessful";

  const { message, signatures } = result.transaction;
  const payer = message.accountKeys[0];
  if (signatures[0] !== signature || !payer?.signer || (expectedPayer && payer.pubkey !== expectedPayer)) {
    return "transaction_signer_mismatch";
  }

  // Providers without a parser for the current Memo program return the raw base58 data.
  const data = getBase58Decoder().decode(new TextEncoder().encode(memo));
  const matches = message.instructions.some(instruction =>
    instruction.programId === MEMO_PROGRAM_ADDRESS &&
    ("parsed" in instruction ? (instruction.parsed as unknown) === memo : instruction.data === data),
  );
  return matches ? "verified" : "memo_mismatch";
}

export function verifyEd25519Signature(wallet: string, message: Uint8Array | string, signature: string): boolean {
  try {
    const bytes = getBase58Encoder().encode(address(wallet));
    const sig = getBase58Encoder().encode(signature);
    if (sig.length !== 64) return false;
    const key = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(bytes)]),
      format: "der", type: "spki",
    });
    return verify(null, Buffer.from(typeof message === "string" ? new TextEncoder().encode(message) : message), key, Buffer.from(sig));
  } catch {
    return false;
  }
}
