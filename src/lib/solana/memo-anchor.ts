import { createPublicKey, verify } from "node:crypto";
import { address, createNoopSigner, getBase58Encoder } from "@solana/kit";
import { getAddMemoInstruction } from "@solana-program/memo";
import { buildUnsignedTransaction } from "./tx-bridge";

export function buildMemoAnchorTransaction(wallet: string, proof: { cid?: string; contentHash?: string }) {
  if ((!proof.cid && !proof.contentHash) ||
      (proof.contentHash !== undefined && !/^[a-fA-F0-9]{64}$/.test(proof.contentHash)) ||
      (proof.cid !== undefined && !/^[A-Za-z0-9_-]{1,120}$/.test(proof.cid))) {
    throw new RangeError("Invalid content hash or CID");
  }
  const memo = JSON.stringify({ app: "anonl", cid: proof.cid, sha256: proof.contentHash?.toLowerCase() });
  return buildUnsignedTransaction(wallet, [getAddMemoInstruction({
    memo, signers: [createNoopSigner(address(wallet))],
  })]);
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
