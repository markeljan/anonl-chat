import { randomUUID } from "node:crypto";
import { address, getBase58Encoder, signature as parseSignature } from "@solana/kit";
import { findAssociatedTokenPda, identifyToken2022Instruction, TOKEN_2022_PROGRAM_ADDRESS, Token2022Instruction } from "@solana-program/token-2022";
import { mainnetRpc } from "@/lib/solana/tx-bridge";
import { updateRewards } from "./store";

export interface ShieldedClaim {
  id: string;
  wallet: string;
  keeper: string;
  mint: string;
  amountBaseUnits: string;
  payouts: { entryId: string; index: number }[];
  signature?: string;
}

export function claimMemo(id: string) {
  return "anonl:reward:" + id;
}

export function reserveShieldedClaim(wallet: string, keeper: string, mint: string) {
  address(wallet);
  address(keeper);
  address(mint);
  if (wallet === keeper) return Promise.resolve(undefined);
  return updateRewards((state) => {
    const prior = Object.values(state.claims).find((claim) => claim.wallet === wallet && !claim.signature);
    if (prior) return prior;
    const payouts: ShieldedClaim["payouts"] = [];
    let total = 0n;
    for (const { id, feeMint, breakdown } of Object.values(state.ledger)) {
      if (feeMint !== mint) continue;
      breakdown.payouts.forEach((payout, index) => {
        if (payout.recipientWallet !== wallet || payout.claimedConfidentially) return;
        const amount = BigInt(payout.amountBaseUnits);
        if (amount < 1n || total + amount >= 1n << 48n) return;
        total += amount;
        payouts.push({ entryId: id, index });
      });
    }
    if (!payouts.length) return;
    const id = randomUUID();
    return state.claims[id] = { id, wallet, keeper, mint, amountBaseUnits: total.toString(), payouts };
  });
}

export async function finalizeShieldedClaim(id: string, keeper: string, signature: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new RangeError("Invalid shielded claim ID");
  const claim = await updateRewards((state) => state.claims[id] as ShieldedClaim | undefined);
  if (!claim || claim.keeper !== keeper) throw new RangeError("Invalid claim authorization");
  if (claim.signature) return claim.signature === signature ? claim : undefined;

  const mint = address(claim.mint);
  const ata = (wallet: string) => findAssociatedTokenPda({
    owner: address(wallet), mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });
  const [[source], [destination], transaction] = await Promise.all([
    ata(keeper), ata(claim.wallet),
    mainnetRpc().getTransaction(parseSignature(signature), {
      encoding: "json", commitment: "finalized", maxSupportedTransactionVersion: 1,
    }).send({ abortSignal: AbortSignal.timeout(8_000) }),
  ]);
  if (!transaction?.meta || transaction.meta.err) return;
  const { accountKeys, header, instructions } = transaction.transaction.message;
  if (!accountKeys.slice(0, header.numRequiredSignatures).includes(address(keeper))) return;
  const keys = [...accountKeys, ...(transaction.meta.loadedAddresses?.writable ?? []),
    ...(transaction.meta.loadedAddresses?.readonly ?? [])];
  const base58 = getBase58Encoder();
  const hasMemo = instructions.some((ix) => keys[ix.programIdIndex] === "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr" &&
    Buffer.from(base58.encode(ix.data)).toString("utf8") === claimMemo(id));
  if (!hasMemo) return;
  const hasTransfer = instructions.some((ix) => {
    if (keys[ix.programIdIndex] !== TOKEN_2022_PROGRAM_ADDRESS || keys[ix.accounts[0]] !== source ||
        keys[ix.accounts[1]] !== mint || keys[ix.accounts[2]] !== destination) return false;
    try {
      const kind = identifyToken2022Instruction({ data: base58.encode(ix.data) });
      return kind === Token2022Instruction.ConfidentialTransfer || kind === Token2022Instruction.ConfidentialTransferWithFee;
    } catch {
      return false;
    }
  });
  if (!hasTransfer) return;
  return updateRewards((state) => {
    const current = state.claims[id];
    if (current.signature) return current.signature === signature ? current : undefined;
    if (Object.values(state.claims).some((item) => item.signature === signature)) return;
    for (const { entryId, index } of current.payouts) {
      const payout = state.ledger[entryId]?.breakdown.payouts[index];
      if (!payout || payout.recipientWallet !== current.wallet || payout.claimedConfidentially) {
        throw new Error("Claim reservation is inconsistent with the ledger");
      }
      payout.claimedConfidentially = true;
    }
    current.signature = signature;
    return current;
  });
}
