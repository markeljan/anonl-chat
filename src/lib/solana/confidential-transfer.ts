import { address, createNoopSigner, isSome, type AccountMeta, type Instruction, type ReadonlyUint8Array, type InstructionWithAccounts, type InstructionWithData } from "@solana/kit";
import {
  fetchMaybeMint, fetchMaybeToken, findAssociatedTokenPda, getApplyConfidentialPendingBalanceInstruction,
  getConfidentialDepositInstruction, getConfidentialTransferInstruction, getConfidentialTransferWithFeeInstruction,
  getConfidentialWithdrawInstruction, identifyToken2022Instruction, parseApplyConfidentialPendingBalanceInstruction,
  parseConfidentialDepositInstruction, parseConfidentialTransferInstruction, parseConfidentialTransferWithFeeInstruction,
  parseConfidentialWithdrawInstruction, TOKEN_2022_PROGRAM_ADDRESS, Token2022Instruction,
} from "@solana-program/token-2022";
import { getAddMemoInstruction } from "@solana-program/memo";
import { z } from "zod";
import type { ConfidentialBalanceState } from "@/contracts/solana";
import { buildUnsignedTransaction, mainnetRpc } from "./tx-bridge";

export const confidentialOperationSchema = z.enum(["deposit", "apply_pending_balance", "confidential_transfer", "withdraw"]);
export type ConfidentialOperation = z.infer<typeof confidentialOperationSchema>;

export interface PreviewBalances {
  public: bigint;
  pending: bigint;
  available: bigint;
}

export function transitionConfidentialBalance(balance: PreviewBalances, operation: ConfidentialOperation, amount = 0n) {
  if (Object.values(balance).some((value) => value < 0n)) throw new RangeError("Invalid balance");
  if (operation === "apply_pending_balance") {
    return { ...balance, available: balance.available + balance.pending, pending: 0n };
  }
  if (amount <= 0n) throw new RangeError("Enter an amount greater than zero");
  if (operation === "deposit") {
    if (amount > balance.public) throw new RangeError("Insufficient public balance");
    return { ...balance, public: balance.public - amount, pending: balance.pending + amount };
  }
  if (amount > balance.available) throw new RangeError("Insufficient confidential balance");
  return {
    ...balance, available: balance.available - amount,
    public: operation === "withdraw" ? balance.public + amount : balance.public,
  };
}

export function summarizeToken2022Instruction(instruction: Instruction & InstructionWithAccounts<readonly AccountMeta[]> & InstructionWithData<ReadonlyUint8Array>) {
  if (instruction.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) throw new RangeError("Expected a Token-2022 instruction");
  const kind = identifyToken2022Instruction(instruction);
  const type = Token2022Instruction[kind];
  const accounts = instruction.accounts.map(({ address, role }) => ({ address, role }));
  switch (kind) {
    case Token2022Instruction.ConfidentialDeposit: {
      const { amount, decimals } = parseConfidentialDepositInstruction(instruction).data;
      return { type, accounts, amountBaseUnits: amount.toString(), decimals };
    }
    case Token2022Instruction.ConfidentialWithdraw: {
      const { amount, decimals } = parseConfidentialWithdrawInstruction(instruction).data;
      return { type, accounts, amountBaseUnits: amount.toString(), decimals };
    }
    case Token2022Instruction.ApplyConfidentialPendingBalance: {
      const { expectedPendingBalanceCreditCounter } = parseApplyConfidentialPendingBalanceInstruction(instruction).data;
      return { type, accounts, expectedPendingCredits: expectedPendingBalanceCreditCounter.toString() };
    }
    case Token2022Instruction.ConfidentialTransfer:
      parseConfidentialTransferInstruction(instruction);
      return { type, accounts };
    case Token2022Instruction.ConfidentialTransferWithFee:
      parseConfidentialTransferWithFeeInstruction(instruction);
      return { type, accounts };
    default:
      return { type, accounts };
  }
}

const planSteps: Record<ConfidentialOperation, string[]> = {
  deposit: ["Check that the Token-2022 account is configured and approved", "Deposit public tokens into encrypted pending balance"],
  apply_pending_balance: ["Decrypt pending balance locally and encrypt the updated available balance", "Apply pending balance using the current pending credit counter"],
  confidential_transfer: ["Generate equality, ciphertext validity and range proofs locally", "Verify proofs into on-chain context accounts", "Transfer encrypted balance to the recipient's pending balance", "Close proof context accounts to reclaim rent"],
  withdraw: ["Generate equality and range proofs locally", "Verify proofs into on-chain context accounts", "Withdraw confidential funds to public balance", "Close proof context accounts to reclaim rent"],
};

const proofSchema = z.strictObject({
  decryptableBalance: z.string().max(64),
  auditorCiphertextLo: z.string().max(96).optional(),
  auditorCiphertextHi: z.string().max(96).optional(),
  equalityRecord: z.string().max(44).optional(),
  rangeRecord: z.string().max(44).optional(),
  ciphertextValidityRecord: z.string().max(44).optional(),
  feeSigmaRecord: z.string().max(44).optional(),
  feeCiphertextValidityRecord: z.string().max(44).optional(),
});

export const confidentialInputSchema = z.object({
  operation: confidentialOperationSchema,
  wallet: z.string().max(44),
  recipient: z.string().max(44).optional(),
  amountBaseUnits: z.string().regex(/^\d{1,20}$/).optional(),
  prepare: z.boolean().default(false),
  claimId: z.string().regex(/^[a-f0-9-]{36}$/).optional(),
  proof: proofSchema.optional(),
});

export function previewConfidentialPlan(operation: ConfidentialOperation) {
  return { mode: "token2022_plan_preview" as const, operation, steps: planSteps[operation] };
}

const configuredMint = () => process.env.ANONL_TOKEN_MINT || process.env.NEXT_PUBLIC_CT_REWARD_MINT;

export async function readConfidentialBalance(wallet: string): Promise<ConfidentialBalanceState & { decimals?: number }> {
  const mint = configuredMint();
  const state: ConfidentialBalanceState = {
    mint: mint ?? "", ownerWallet: address(wallet), symbol: "ANONL", publicBalanceUi: 0,
    pendingEncryptedCiphertext: "", availableEncryptedCiphertext: "",
    decryptedRewardClaimableUi: 0, mode: "token2022_plan_preview",
  };
  if (!mint) return state;
  const rpc = mainnetRpc();
  const mintAddress = address(mint);
  const [ata] = await findAssociatedTokenPda({
    owner: address(wallet), mint: mintAddress, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });
  const opts = { commitment: "confirmed" as const, abortSignal: AbortSignal.timeout(7_000) };
  const [mintAccount, token] = await Promise.all([fetchMaybeMint(rpc, mintAddress, opts), fetchMaybeToken(rpc, ata, opts)]);
  if (!mintAccount.exists || mintAccount.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) return state;
  const decimals = mintAccount.data.decimals;
  if (!token.exists || token.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) return { ...state, decimals };
  const extensions = token.data.extensions;
  const confidential = isSome(extensions) ? extensions.value.find((ext) => ext.__kind === "ConfidentialTransferAccount") : undefined;
  return {
    ...state, decimals, publicBalanceUi: Number(token.data.amount) / 10 ** decimals,
    mode: confidential?.approved ? "token2022_mainnet" : "token2022_plan_preview",
    pendingEncryptedCiphertext: confidential
      ? Buffer.concat([Buffer.from(confidential.pendingBalanceLow), Buffer.from(confidential.pendingBalanceHigh)]).toString("base64") : "",
    availableEncryptedCiphertext: confidential ? Buffer.from(confidential.availableBalance).toString("base64") : "",
  };
}

function fixedBytes(value: string | undefined, length: number) {
  const bytes = Buffer.from(value ?? "", "base64");
  if (bytes.length !== length || bytes.toString("base64") !== value) throw new RangeError("Invalid ciphertext length or encoding");
  return bytes;
}

export async function buildConfidentialPlan(input: z.infer<typeof confidentialInputSchema>) {
  const { operation, wallet, proof } = input;
  const authority = createNoopSigner(address(wallet));
  const preview = previewConfidentialPlan(operation);
  const mint = configuredMint();
  if (!mint || !input.prepare || (operation !== "deposit" && !proof)) return preview;
  const mintAddress = address(mint);
  const rpc = mainnetRpc();
  const ata = async (owner: string) => (await findAssociatedTokenPda({
    owner: address(owner), mint: mintAddress, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  }))[0];
  const source = await ata(wallet);
  const opts = { commitment: "confirmed" as const, abortSignal: AbortSignal.timeout(7_000) };
  const [mintAccount, tokenAccount] = await Promise.all([fetchMaybeMint(rpc, mintAddress, opts), fetchMaybeToken(rpc, source, opts)]);
  if (!mintAccount.exists || mintAccount.programAddress !== TOKEN_2022_PROGRAM_ADDRESS ||
      !tokenAccount.exists || tokenAccount.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) return preview;
  const extensions = tokenAccount.data.extensions;
  const confidential = isSome(extensions) && extensions.value.find((ext) => ext.__kind === "ConfidentialTransferAccount");
  if (!confidential || !confidential.approved) return preview;
  const { decimals } = mintAccount.data;
  const amount = BigInt(input.amountBaseUnits ?? "0");
  if ((operation === "deposit" || operation === "withdraw") &&
      (amount < 1n || amount >= 1n << 64n || (operation === "deposit" && amount >= 1n << 48n))) {
    throw new RangeError("Invalid confidential balance amount");
  }

  let ix;
  if (operation === "deposit") {
    ix = getConfidentialDepositInstruction({ token: source, mint: mintAddress, authority, amount, decimals });
  } else {
    if (!proof) return preview;
    const decryptable = fixedBytes(proof.decryptableBalance, 36);
    if (operation === "apply_pending_balance") {
      ix = getApplyConfidentialPendingBalanceInstruction({
        token: source, authority, newDecryptableAvailableBalance: decryptable,
        expectedPendingBalanceCreditCounter: confidential.pendingBalanceCreditCounter,
      });
    } else {
      const proofAccounts = {
        equalityRecord: address(proof.equalityRecord ?? ""), rangeRecord: address(proof.rangeRecord ?? ""),
        equalityProofInstructionOffset: 0, rangeProofInstructionOffset: 0,
      };
      if (operation === "withdraw") {
        ix = getConfidentialWithdrawInstruction({
          ...proofAccounts, token: source, mint: mintAddress, authority, amount, decimals,
          newDecryptableAvailableBalance: decryptable,
        });
      } else {
        if (!input.recipient || input.recipient === wallet) throw new RangeError("Enter a different recipient wallet");
        const destinationToken = await ata(input.recipient);
        const common = {
          ...proofAccounts, sourceToken: source, mint: mintAddress, destinationToken, authority,
          newSourceDecryptableAvailableBalance: decryptable,
          transferAmountAuditorCiphertextLo: fixedBytes(proof.auditorCiphertextLo, 64),
          transferAmountAuditorCiphertextHi: fixedBytes(proof.auditorCiphertextHi, 64),
        };
        const validity = address(proof.ciphertextValidityRecord ?? "");
        const mintExtensions = mintAccount.data.extensions;
        const hasFee = isSome(mintExtensions) && mintExtensions.value.some((ext) => ext.__kind === "TransferFeeConfig");
        ix = hasFee ? getConfidentialTransferWithFeeInstruction({
          ...common, transferAmountCiphertextValidityRecord: validity, transferAmountCiphertextValidityProofInstructionOffset: 0,
          feeSigmaRecord: address(proof.feeSigmaRecord ?? ""), feeSigmaProofInstructionOffset: 0,
          feeCiphertextValidityRecord: address(proof.feeCiphertextValidityRecord ?? ""), feeCiphertextValidityProofInstructionOffset: 0,
        }) : getConfidentialTransferInstruction({ ...common, ciphertextValidityRecord: validity, ciphertextValidityProofInstructionOffset: 0 });
      }
    }
  }
  const instructions: Instruction[] = [ix];
  if (operation === "confidential_transfer" && input.claimId) {
    instructions.push(getAddMemoInstruction({ memo: "anonl:reward:" + input.claimId, signers: [authority] }));
  }
  const transaction = await buildUnsignedTransaction(wallet, instructions);
  const simulation = await rpc.simulateTransaction(transaction, {
    encoding: "base64", commitment: "confirmed", sigVerify: false,
  }).send(opts);
  if (simulation.value.err) return { ...preview, simulation: "failed" as const, instruction: summarizeToken2022Instruction(ix) };
  return { ...preview, mode: "token2022_mainnet" as const, transaction, simulation: "passed" as const,
    instruction: summarizeToken2022Instruction(ix) };
}
