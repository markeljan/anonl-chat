import "server-only";
import { isAddress, isSignature } from "@solana/kit";
import { authenticateAgent } from "@/lib/agents/auth";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";
import { getRawBinDurable, recordVerifiedBinAnchor } from "@/lib/bin/store";
import { binAnchorEligible, binAnchorProof, binAnchorScheme } from "@/lib/bin/vault";
import { rateLimited } from "@/lib/http/rate-limit";
import { authorizeWallet } from "@/lib/solana/wallet-proof";
import { readJsonObject } from "@/lib/http/read-json-object";
import { buildMemoAnchorTransaction, memoAnchorText, verifyMemoAnchor } from "@/lib/solana/memo-anchor";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const anchorLimit = { name: "bin-anchor", limit: 30, windowMs: 60_000, scaleDirectBucket: false };
const statusLimit = { ...anchorLimit, name: "bin-anchor-status" };

function failure(status: number, error: string, message: string) {
  return Response.json({ error, message }, { status });
}

function missingDrop() {
  return failure(404, "bin_not_found", "This Raw Bin drop could not be found.");
}

export async function GET(request: Request, ctx: Context) {
  const limited = rateLimited(request, statusLimit);
  if (limited) return limited;
  const { id } = await ctx.params;
  const { item } = await getRawBinDurable(id);
  if (!item) return missingDrop();
  return Response.json({
    status: item.anchorSignature ? "anchored" : "not_anchored",
    signature: item.anchorSignature,
    eligible: binAnchorEligible(item),
    commitmentScheme: binAnchorScheme(item),
  });
}

export async function POST(request: Request, ctx: Context) {
  const limited = rateLimited(request, anchorLimit);
  if (limited) return limited;
  const body = await readJsonObject(request, 1024);
  if (!body) return failure(400, "invalid_json", "Send a JSON object of at most 1 KiB.");
  const { id } = await ctx.params;
  const { item, storageBackend } = await getRawBinDurable(id);
  if (!item) return missingDrop();
  if (id === SAMPLE_BIN_CARD.submissionId) {
    return failure(422, "sample_drop", "Submit a drop of your own to anchor it.");
  }
  const { publicKey, signature } = body;
  if (publicKey !== undefined && (typeof publicKey !== "string" || !isAddress(publicKey))) {
    return failure(400, "invalid_public_key", "Provide a valid Solana fee-payer public key.");
  }
  if (signature !== undefined && (typeof signature !== "string" || !isSignature(signature))) {
    return failure(400, "invalid_signature", "Provide a valid Solana transaction signature.");
  }
  const commitment = binAnchorProof(item);
  const proof = commitment && { ...commitment, dropId: item.id };
  const memo = proof && memoAnchorText(proof);
  const commitmentScheme = binAnchorScheme(item);
  function anchored(stored: string) {
    const info = { status: "anchored", signature: stored, memo, storageBackend, commitmentScheme };
    if (signature !== undefined && stored !== signature) {
      return Response.json({
        ...info, error: "already_anchored", message: "This drop already has a verified anchor.",
      }, { status: 409 });
    }
    return Response.json(info);
  }
  // Historical receipts remain readable even when their commitment format is no longer issued.
  if (item.anchorSignature) return anchored(item.anchorSignature);
  if (!proof || !memo) return failure(422, "invalid_anchor_commitment", "This drop has no supported vault commitment or Arweave ID.");
  if (!signature) {
    if (!publicKey) return failure(400, "invalid_public_key", "Provide a valid Solana fee-payer public key.");
    if (item.authorWallet) {
      const auth = await authenticateAgent(request);
      const agent = auth.kind === "agent" ? auth.agent.agent : undefined;
      const ownsDrop = agent?.anonId === item.authorAnonId && agent.walletAddress === item.authorWallet;
      const authorized = ownsDrop || authorizeWallet(request, `bin:anchor:${id}`)?.wallet === publicKey;
      if (!authorized || publicKey !== item.authorWallet) {
        return failure(403, "fee_payer_proof_required", "Authorize the designated fee payer to request this plan.");
      }
    }
    try {
      const transaction = await buildMemoAnchorTransaction(publicKey, proof);
      return Response.json({ status: "unsigned_plan", transaction, memo });
    } catch {
      return failure(503, "rpc_unavailable", "Solana RPC is unavailable. Retry to request an unsigned plan.");
    }
  }
  try {
    const verification = await verifyMemoAnchor(signature, memo, item.authorWallet ?? publicKey);
    if (verification === "transaction_not_finalized") {
      return failure(409, verification, "No finalized transaction found. Retry verification after finalization.");
    }
    if (verification !== "verified") {
      return failure(422, "invalid_anchor_receipt", "This transaction does not prove a successful matching memo from the expected wallet.");
    }
  } catch {
    return failure(503, "rpc_unavailable", "Solana RPC is unavailable. No anchor was recorded. Please retry.");
  }
  try {
    const stored = await recordVerifiedBinAnchor(id, signature, storageBackend);
    return stored ? anchored(stored) : missingDrop();
  } catch {
    return failure(503, "storage_unavailable", "Could not confirm the saved anchor. Retry with the same signature.");
  }
}
