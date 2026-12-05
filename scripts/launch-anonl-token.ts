#!/usr/bin/env bun
import { createHash, createHmac } from "node:crypto";
import {
  address, appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createKeyPairSignerFromPrivateKeyBytes,
  createSolanaRpc, createTransactionMessage, flattenInstructionPlan, getBase58Encoder, getBase64EncodedWireTransaction,
  getSignatureFromTransaction, lamports, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from "@solana/kit";
import {
  extension, fetchMaybeMint, getCreateMintInstructionPlan, getInitializeTransferFeeConfigInstruction, getMintSize,
  identifyToken2022Instruction, TOKEN_2022_PROGRAM_ADDRESS, Token2022Instruction,
} from "@solana-program/token-2022";
import { summarizeToken2022Instruction } from "../src/lib/solana/confidential-transfer";

const label = "ANONL Token-2022 mint v1";
const maximumFee = (1n << 64n) - 1n;
const decimals = 6;
const mainnetGenesis = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

function keeperKeyBytes(secret: string) {
  if (!secret.startsWith("[")) return Uint8Array.from(getBase58Encoder().encode(secret));
  const items: unknown = JSON.parse(secret);
  if (!Array.isArray(items) || items.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new RangeError("Invalid keeper key");
  }
  return Uint8Array.from(items);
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

  const rpc = createSolanaRpc(process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com");
  const opts = { abortSignal: AbortSignal.timeout(12_000) };
  if (live) {
    const genesis = await rpc.getGenesisHash().send(opts);
    if (genesis !== mainnetGenesis) throw new RangeError("The RPC endpoint must be Solana mainnet");
    const existing = await fetchMaybeMint(rpc, mint, { ...opts, commitment: "finalized" });
    if (existing.exists) throw new RangeError(`Mint already exists at ${mint}`);
  }
  const feeElGamalPubkey = live ? await (async () => {
    if (process.env.ANONL_FEE_ELGAMAL_PUBKEY) return address(process.env.ANONL_FEE_ELGAMAL_PUBKEY);
    try {
      const { deriveConfidentialKeys } = await import("@solana-program/token-2022/confidential");
      return (await deriveConfidentialKeys({ signer: keeper })).elgamalKeypair.elgamalPubkey;
    } catch {
      throw new RangeError("Set ANONL_FEE_ELGAMAL_PUBKEY to the fee authority’s ElGamal public key or install the SDK’s optional @solana/zk-sdk peer.");
    }
  })() : address("11111111111111111111111111111111");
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
    extension("TokenMetadata", { updateAuthority: keeper.address, mint, name: "AnOnL", symbol: "ANONL", uri: "", additionalMetadata: new Map() }),
  ];
  const rentBytes = getMintSize(extensions);
  const getMinimumBalance = (bytes: number) => live
    ? rpc.getMinimumBalanceForRentExemption(BigInt(bytes)).send(opts)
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
    mode: dry ? "dry-run" : "mainnet", mint, feePayer: keeper.address, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    name: "AnOnL", symbol: "ANONL", decimals, transferFeeBps: feeBps, maximumTransferFeeBps: 500,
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

  const { value: lifetime } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send(opts);
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (message) => setTransactionMessageFeePayerSigner(keeper, message),
    (message) => setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
    (message) => appendTransactionMessageInstructions(instructions, message),
  );
  const tx = await signTransactionMessageWithSigners(message);
  const wire = getBase64EncodedWireTransaction(tx);
  const sim = await rpc.simulateTransaction(wire, { encoding: "base64", commitment: "confirmed", sigVerify: true }).send({
    abortSignal: AbortSignal.timeout(12_000),
  });
  if (sim.value.err) throw new RangeError("Mainnet mint simulation failed");
  const txSignature = getSignatureFromTransaction(tx);
  console.log(JSON.stringify({ simulation: "passed", submittedSignature: txSignature }));
  await rpc.sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send({
    abortSignal: AbortSignal.timeout(12_000),
  });
  for (let i = 0; i < 45; i++) {
    const status = await rpc.getSignatureStatuses([txSignature]).send({ abortSignal: AbortSignal.timeout(12_000) });
    if (status.value[0]?.err) throw new RangeError("Mainnet mint transaction failed");
    if (status.value[0]?.confirmationStatus === "finalized") {
      console.log(JSON.stringify({ finalized: true, mint, signature: txSignature }));
      return;
    }
    await new Promise((done) => setTimeout(done, 2_000));
  }
  throw new RangeError("Mint confirmation pending. Check the printed signature before retrying.");
}

main().catch((error) => {
  console.error(error instanceof RangeError ? error.message : "Token-2022 mint command failed. Check the RPC, keeper key, and account funding.");
  process.exitCode = 1;
});
