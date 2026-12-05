#!/usr/bin/env bun
import { createHash, createHmac } from "node:crypto";
import {
  address, appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createKeyPairSignerFromPrivateKeyBytes,
  createSignableMessage, createSolanaRpc, createTransactionMessage, flattenInstructionPlan, getAddressDecoder,
  getBase58Encoder, getBase64EncodedWireTransaction, getSignatureFromTransaction, lamports, pipe,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
  type Instruction, type KeyPairSigner,
} from "@solana/kit";
import {
  extension, fetchMaybeMint, getCreateMintInstructionPlan, getInitializeTransferFeeConfigInstruction, getMintSize,
  identifyToken2022Instruction, TOKEN_2022_PROGRAM_ADDRESS, Token2022Instruction,
} from "@solana-program/token-2022";
import { summarizeToken2022Instruction } from "../src/lib/solana/confidential-transfer";

const label = "ANONL Token-2022 mint v1";
const maximumFee = (1n << 64n) - 1n;
const decimals = 6;
export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
export const RPC_OPTS = { abortSignal: AbortSignal.timeout(12_000) };

export function keeperKeyBytes(secret: string) {
  if (!secret.startsWith("[")) return Uint8Array.from(getBase58Encoder().encode(secret));
  const items: unknown = JSON.parse(secret);
  if (!Array.isArray(items) || items.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new RangeError("Invalid keeper key");
  }
  return Uint8Array.from(items);
}

export async function loadKeeperSigner(secret: string): Promise<KeyPairSigner> {
  const key = keeperKeyBytes(secret);
  if (key.length !== 32 && key.length !== 64) throw new RangeError("Invalid keeper key length");
  return key.length === 64 ? createKeyPairSignerFromBytes(key) : createKeyPairSignerFromPrivateKeyBytes(key);
}

export async function withMainnetRpc<T>(op: (rpc: ReturnType<typeof createSolanaRpc>) => Promise<T>): Promise<T> {
  const primary = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || PUBLIC_MAINNET_RPC;
  try {
    return await op(createSolanaRpc(primary));
  } catch (error) {
    if (error instanceof RangeError || primary === PUBLIC_MAINNET_RPC) throw error;
    return await op(createSolanaRpc(PUBLIC_MAINNET_RPC));
  }
}

export async function assertMainnetRpc(): Promise<void> {
  const genesis = await withMainnetRpc((rpc) => rpc.getGenesisHash().send(RPC_OPTS));
  if (genesis !== MAINNET_GENESIS) throw new RangeError("The RPC endpoint must be Solana mainnet");
}

export async function deriveConfidentialMaterial(signer: KeyPairSigner) {
  const { ConfidentialKeys } = await import("@solana/zk-sdk");
  const msg = ConfidentialKeys.signerMessage();
  const [sigs] = await signer.signMessages([createSignableMessage(msg)]);
  const sig = sigs?.[signer.address];
  if (!sig) throw new RangeError("Failed to sign confidential key derivation message");
  const keys = ConfidentialKeys.fromSignature(new Uint8Array(sig));
  const elgamalKeypair = keys.elgamal();
  const elgamalPubkey = getAddressDecoder().decode(new Uint8Array(elgamalKeypair.pubkey().toBytes()));
  return { elgamalKeypair, elgamalPubkey, aesKey: keys.ae() };
}

export async function sendAndFinalizeInstructions(
  payer: KeyPairSigner,
  instructions: readonly Instruction[],
  failureLabel: string,
): Promise<{ signature: string }> {
  const { value: lifetime } = await withMainnetRpc((rpc) =>
    rpc.getLatestBlockhash({ commitment: "confirmed" }).send(RPC_OPTS),
  );
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const tx = await signTransactionMessageWithSigners(message);
  const wire = getBase64EncodedWireTransaction(tx);
  const sim = await withMainnetRpc((rpc) =>
    rpc.simulateTransaction(wire, { encoding: "base64", commitment: "confirmed", sigVerify: true }).send(RPC_OPTS),
  );
  if (sim.value.err) {
    throw new RangeError(`${failureLabel} simulation failed: ${JSON.stringify(sim.value.err)}`);
  }
  const txSignature = getSignatureFromTransaction(tx);
  console.log(JSON.stringify({ simulation: "passed", submittedSignature: txSignature, action: failureLabel }));
  await withMainnetRpc((rpc) => rpc.sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send(RPC_OPTS));
  for (let i = 0; i < 45; i++) {
    const status = await withMainnetRpc((rpc) => rpc.getSignatureStatuses([txSignature]).send(RPC_OPTS));
    if (status.value[0]?.err) {
      throw new RangeError(`${failureLabel} transaction failed: ${JSON.stringify(status.value[0].err)}`);
    }
    if (status.value[0]?.confirmationStatus === "finalized") {
      return { signature: txSignature };
    }
    await new Promise((done) => setTimeout(done, 2_500));
  }
  throw new RangeError(`${failureLabel} confirmation pending. Check signature ${txSignature} before retrying.`);
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const live = args.includes("--mainnet");
  const feeArgs = args.filter((arg) => arg.startsWith("--fee-bps="));
  if (dry === live || feeArgs.length > 1 || args.some((arg) => arg !== "--dry-run" && arg !== "--mainnet" && !arg.startsWith("--fee-bps="))) {
    throw new RangeError("Usage: bun scripts/launch-anonl-token.ts --dry-run|--mainnet [--fee-bps=200]");
  }
  const rawFee = feeArgs[0]?.slice("--fee-bps=".length) ?? "200";
  const feeBps = /^\d{1,3}$/.test(rawFee) ? Number(rawFee) : -1;
  if (feeBps < 0 || feeBps > 500) throw new RangeError("Transfer fee must be 0–500 bps");

  const secret = live ? process.env.KEEPER_SOLANA_PRIVATE_KEY : undefined;
  if (live && !secret) throw new RangeError("--mainnet requires KEEPER_SOLANA_PRIVATE_KEY");
  const key = secret ? keeperKeyBytes(secret) : createHash("sha256").update(label + " preview authority").digest();
  if (key.length !== 32 && key.length !== 64) throw new RangeError("Invalid keeper key length");
  const keeper = key.length === 64 ? await createKeyPairSignerFromBytes(key) : await createKeyPairSignerFromPrivateKeyBytes(key);
  const mintSeed = live ? createHmac("sha256", key.slice(0, 32)).update(label).digest()
    : createHash("sha256").update(label + " preview address").digest();
  const newMint = await createKeyPairSignerFromPrivateKeyBytes(mintSeed);
  const { address: mint } = newMint;

  if (live) {
    await assertMainnetRpc();
    const existing = await withMainnetRpc((rpc) => fetchMaybeMint(rpc, mint, { ...RPC_OPTS, commitment: "finalized" }));
    if (existing.exists) throw new RangeError(`Mint already exists at ${mint}`);
  }
  const feeElGamalPubkey = live
    ? process.env.ANONL_FEE_ELGAMAL_PUBKEY
      ? address(process.env.ANONL_FEE_ELGAMAL_PUBKEY)
      : (await deriveConfidentialMaterial(keeper)).elgamalPubkey
    : address("11111111111111111111111111111111");
  const fee = { epoch: 0n, maximumFee, transferFeeBasisPoints: feeBps };
  const extensions = [
    extension("TransferFeeConfig", {
      // Token-2022 cannot cap future authority changes in bps. Fix the chosen fee at initialization.
      transferFeeConfigAuthority: keeper.address, withdrawWithheldAuthority: keeper.address,
      withheldAmount: 0n, olderTransferFee: fee, newerTransferFee: fee,
    }),
    extension("ConfidentialTransferMint", { authority: keeper.address, autoApproveNewAccounts: true, auditorElgamalPubkey: null }),
    extension("ConfidentialTransferFee", {
      authority: keeper.address, elgamalPubkey: feeElGamalPubkey, harvestToMintEnabled: true, withheldAmount: new Uint8Array(64),
    }),
    extension("MetadataPointer", { authority: keeper.address, metadataAddress: mint }),
    extension("TokenMetadata", {
      updateAuthority: keeper.address, mint, name: "AnOnL", symbol: "ANONL",
      uri: "https://anonl.fun/anonl-token.json", additionalMetadata: new Map(),
    }),
  ];
  const rentBytes = getMintSize(extensions);
  const getMinimumBalance = (bytes: number) => live
    ? withMainnetRpc((rpc) => rpc.getMinimumBalanceForRentExemption(BigInt(bytes)).send(RPC_OPTS))
    : Promise.resolve(lamports(BigInt((bytes + 128) * 6960)));
  const rent = await getMinimumBalance(rentBytes);
  const plan = await getCreateMintInstructionPlan({ getMinimumBalance }, {
    payer: keeper, newMint, mintAuthority: keeper, decimals, extensions, mintAccountLamports: rent,
  });
  const instructions = flattenInstructionPlan(plan).map((step) => {
    if (step.kind !== "single") throw new Error("Unexpected mint instruction plan");
    const ix = step.instruction;
    if (ix.programAddress === TOKEN_2022_PROGRAM_ADDRESS && ix.data &&
        identifyToken2022Instruction({ data: ix.data }) === Token2022Instruction.InitializeTransferFeeConfig) {
      return getInitializeTransferFeeConfigInstruction({
        mint, transferFeeConfigAuthority: null, withdrawWithheldAuthority: keeper.address,
        transferFeeBasisPoints: feeBps, maximumFee,
      });
    }
    return ix;
  });
  const info = {
    mode: dry ? "dry-run" : "mainnet", mint, feePayer: keeper.address, feeElGamalPubkey,
    tokenProgram: TOKEN_2022_PROGRAM_ADDRESS, name: "AnOnL", symbol: "ANONL",
    uri: "https://anonl.fun/anonl-token.json", decimals, transferFeeBps: feeBps, maximumTransferFeeBps: 500,
    mintRentBytes: rentBytes, mintRentLamports: rent.toString(), estimatedTransactionFeeLamports: "10000",
    instructions: instructions.map((ix) => ({
      name: ix.programAddress === TOKEN_2022_PROGRAM_ADDRESS && ix.accounts && ix.data
        ? summarizeToken2022Instruction({ ...ix, accounts: ix.accounts, data: ix.data }).type : "CreateAccount",
      program: ix.programAddress, accounts: ix.accounts?.map(({ address, role }) => ({ address, role })),
      dataBase64: ix.data ? Buffer.from(ix.data).toString("base64") : undefined,
    })),
  };
  console.log(JSON.stringify(info, null, 2));
  if (dry) return;

  const { signature } = await sendAndFinalizeInstructions(keeper, instructions, "Mainnet mint");
  console.log(JSON.stringify({ finalized: true, mint, feeElGamalPubkey, signature }));
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof RangeError ? error.message : "Token-2022 mint command failed. Check the RPC, keeper key, and account funding.");
    process.exitCode = 1;
  });
}
