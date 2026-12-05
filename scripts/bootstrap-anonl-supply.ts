#!/usr/bin/env bun
import { address, createSolanaRpc, isSome, type Instruction } from "@solana/kit";
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ADDRESS,
  fetchMaybeMint,
  fetchMaybeToken,
  findAssociatedTokenPda,
  getApplyConfidentialPendingBalanceInstruction,
  getConfidentialDepositInstruction,
  getConfigureConfidentialTransferAccountInstruction,
  getCreateAssociatedTokenIdempotentInstruction,
  getMintToInstruction,
  getReallocateInstruction,
} from "@solana-program/token-2022";
import { verifyPubkeyValidity } from "@solana-program/zk-elgamal-proof";
import { PubkeyValidityProofData } from "@solana/zk-sdk";
import {
  PUBLIC_MAINNET_RPC,
  RPC_OPTS,
  assertMainnetRpc,
  deriveConfidentialMaterial,
  loadKeeperSigner,
  sendAndFinalizeInstructions,
  withMainnetRpc,
} from "./launch-anonl-token";

const INITIAL_SUPPLY_BASE_UNITS = 1_000_000_000_000_000n; // 1,000,000,000 ANONL @ 6 decimals
const SHIELD_DEPOSIT_BASE_UNITS = 100_000_000_000n; // 100,000 ANONL @ 6 decimals (< 2^48 - 1)
const DECIMALS = 6;

async function readConfidentialState(ata: ReturnType<typeof address>) {
  const token = await withMainnetRpc((rpc) =>
    fetchMaybeToken(rpc, ata, { ...RPC_OPTS, commitment: "finalized" }),
  );
  if (!token.exists || token.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) {
    return { exists: false, amount: 0n, confidentialApproved: false, pendingCounter: 0n };
  }
  const ctExt = isSome(token.data.extensions)
    ? token.data.extensions.value.find((ext) => ext.__kind === "ConfidentialTransferAccount")
    : undefined;
  return {
    exists: true,
    amount: token.data.amount,
    confidentialApproved: Boolean(ctExt?.approved),
    pendingCounter: ctExt?.pendingBalanceCreditCounter ?? 0n,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--mainnet") || args.some((a) => a !== "--mainnet")) {
    throw new RangeError("Usage: bun scripts/bootstrap-anonl-supply.ts --mainnet");
  }
  const secret = process.env.KEEPER_SOLANA_PRIVATE_KEY;
  if (!secret) throw new RangeError("bootstrap requires KEEPER_SOLANA_PRIVATE_KEY");
  const rawMint = process.env.ANONL_TOKEN_MINT?.trim();
  if (!rawMint) throw new RangeError("bootstrap requires ANONL_TOKEN_MINT");

  const keeper = await loadKeeperSigner(secret);
  const mintAddress = address(rawMint);
  await assertMainnetRpc();

  const mintAccount = await withMainnetRpc((rpc) =>
    fetchMaybeMint(rpc, mintAddress, { ...RPC_OPTS, commitment: "finalized" }),
  );
  if (!mintAccount.exists || mintAccount.programAddress !== TOKEN_2022_PROGRAM_ADDRESS) {
    throw new RangeError(`Token-2022 mint not found at ${mintAddress}`);
  }

  const [ata] = await findAssociatedTokenPda({
    owner: keeper.address,
    mint: mintAddress,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });

  const supplyInfo = await withMainnetRpc((rpc) => rpc.getTokenSupply(mintAddress, { commitment: "finalized" }).send(RPC_OPTS));
  const currentSupply = BigInt(supplyInfo.value.amount);
  const { elgamalKeypair, aesKey } = await deriveConfidentialMaterial(keeper);
  const rpcForProof = createSolanaRpc(
    process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || PUBLIC_MAINNET_RPC,
  );

  let ataState = await readConfidentialState(ata);
  let supplyTx: string | null = null;
  let confidentialConfigured = ataState.confidentialApproved;

  const createAtaIx = getCreateAssociatedTokenIdempotentInstruction({
    ata,
    mint: mintAddress,
    owner: keeper.address,
    payer: keeper,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
  });
  const mintToIxs: Instruction[] =
    currentSupply === 0n
      ? [
          getMintToInstruction({
            mint: mintAddress,
            token: ata,
            mintAuthority: keeper,
            amount: INITIAL_SUPPLY_BASE_UNITS,
          }),
        ]
      : [];

  if (!ataState.confidentialApproved) {
    const proofData = new Uint8Array(new PubkeyValidityProofData(elgamalKeypair).toBytes());
    const verifyProofIxs = await verifyPubkeyValidity({
      rpc: rpcForProof,
      payer: keeper,
      proofData,
    });
    const confidentialWithSupplyIxs: Instruction[] = [
      createAtaIx,
      getReallocateInstruction({
        token: ata,
        payer: keeper,
        owner: keeper,
        newExtensionTypes: [
          ExtensionType.ConfidentialTransferAccount,
          ExtensionType.ConfidentialTransferFeeAmount,
        ],
      }),
      getConfigureConfidentialTransferAccountInstruction({
        token: ata,
        mint: mintAddress,
        authority: keeper,
        decryptableZeroBalance: aesKey.encrypt(0n).toBytes(),
        maximumPendingBalanceCreditCounter: 65_536n,
        proofInstructionOffset: 1,
      }),
      ...verifyProofIxs,
      ...mintToIxs,
    ];

    try {
      const txA = await sendAndFinalizeInstructions(
        keeper,
        confidentialWithSupplyIxs,
        "Keeper Confidential ATA + supply mint",
      );
      supplyTx = txA.signature;
      confidentialConfigured = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("simulation failed")) throw error;
      console.error("Confidential ATA configure rejected during simulation; falling back to plain ATA + supply:", message);
      const fallbackIxs: Instruction[] = [...(ataState.exists ? [] : [createAtaIx]), ...mintToIxs];
      if (fallbackIxs.length > 0) {
        const txA = await sendAndFinalizeInstructions(keeper, fallbackIxs, "Keeper ATA + supply fallback");
        supplyTx = txA.signature;
      }
      confidentialConfigured = false;
    }
  } else if (mintToIxs.length > 0) {
    const txA = await sendAndFinalizeInstructions(keeper, mintToIxs, "Supply mint");
    supplyTx = txA.signature;
  }

  ataState = await readConfidentialState(ata);
  confidentialConfigured = ataState.confidentialApproved;

  let shieldedDepositTx: string | null = null;
  if (confidentialConfigured && ataState.amount >= SHIELD_DEPOSIT_BASE_UNITS && ataState.pendingCounter === 0n) {
    const depositIx = getConfidentialDepositInstruction({
      token: ata,
      mint: mintAddress,
      authority: keeper,
      amount: SHIELD_DEPOSIT_BASE_UNITS,
      decimals: DECIMALS,
    });
    const atomicApplyIx = getApplyConfidentialPendingBalanceInstruction({
      token: ata,
      authority: keeper,
      expectedPendingBalanceCreditCounter: ataState.pendingCounter + 1n,
      newDecryptableAvailableBalance: aesKey.encrypt(SHIELD_DEPOSIT_BASE_UNITS).toBytes(),
    });

    try {
      const txB = await sendAndFinalizeInstructions(
        keeper,
        [depositIx, atomicApplyIx],
        "Confidential deposit + apply pending balance",
      );
      shieldedDepositTx = txB.signature;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("simulation failed")) throw error;
      const depTx = await sendAndFinalizeInstructions(keeper, [depositIx], "Confidential deposit");
      const postDeposit = await readConfidentialState(ata);
      const sequentialApplyIx = getApplyConfidentialPendingBalanceInstruction({
        token: ata,
        authority: keeper,
        expectedPendingBalanceCreditCounter: postDeposit.pendingCounter,
        newDecryptableAvailableBalance: aesKey.encrypt(SHIELD_DEPOSIT_BASE_UNITS).toBytes(),
      });
      const applyTx = await sendAndFinalizeInstructions(
        keeper,
        [sequentialApplyIx],
        "Apply confidential pending balance",
      );
      shieldedDepositTx = `${depTx.signature},${applyTx.signature}`;
    }
  }

  const remainingLamports = await withMainnetRpc((rpc) =>
    rpc.getBalance(keeper.address, { commitment: "finalized" }).send(RPC_OPTS),
  );

  console.log(
    JSON.stringify(
      {
        mint: mintAddress,
        ata,
        keeper: keeper.address,
        supplyTx,
        confidentialConfigured,
        shieldedDepositTx,
        remainingSol: Number(remainingLamports.value) / 1e9,
      },
      null,
      2,
    ),
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof RangeError ? error.message : "Supply bootstrap failed. Check RPC, keeper funding, and mint state.");
    process.exitCode = 1;
  });
}
