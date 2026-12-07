import "server-only";
import {
  AccountRole, address, appendTransactionMessageInstructions, assertIsTransactionWithinSizeLimit, blockhash, compileTransaction,
  compressTransactionMessageUsingAddressLookupTables, createNoopSigner, createSolanaRpc, createTransactionMessage,
  getBase58Decoder, getBase64EncodedWireTransaction, pipe, setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash, type Address, type Instruction,
} from "@solana/kit";
import {
  findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction, TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import { z } from "zod";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT, type JupiterQuotePreview } from "@/contracts/solana";
import { calculateFeeSplit, effectiveFeeBps, type FeeSplitInput } from "@/lib/rewards/fee-split";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { mainnetRpc } from "./tx-bridge";
import { isLoopbackHttpUrl } from "@/lib/http/loopback-url";
import { AnonlNoLiquidityError, isAnonlSwapWithoutLiquidity } from "./anonl-token";

const instructionSchema = z.object({
  programId: z.string(), data: z.string(),
  accounts: z.array(z.object({ pubkey: z.string(), isSigner: z.boolean(), isWritable: z.boolean() })),
});
const quoteSchema = z.object({
  inputMint: z.string(), outputMint: z.string(),
  inAmount: z.string().regex(/^\d+$/), outAmount: z.string().regex(/^\d+$/),
  priceImpactPct: z.coerce.number().optional(),
  routePlan: z.array(z.object({ swapInfo: z.object({ label: z.string() }) })).min(1),
});
const buildSchema = quoteSchema.extend({
  computeBudgetInstructions: z.array(instructionSchema),
  setupInstructions: z.array(instructionSchema),
  swapInstruction: instructionSchema,
  cleanupInstruction: instructionSchema.nullable().optional(),
  otherInstructions: z.array(instructionSchema),
  tipInstruction: instructionSchema.nullable().optional(),
  addressesByLookupTableAddress: z.record(z.string(), z.array(z.string())).nullish(),
  blockhashWithMetadata: z.object({ blockhash: z.array(z.number().int().min(0).max(255)).length(32),
    lastValidBlockHeight: z.number().int().nonnegative() }),
});

export interface SwapRequest extends Omit<FeeSplitInput, "grossAmountBaseUnits"> {
  inputMint: string;
  outputMint: string;
  amountBaseUnits: bigint;
  account?: string;
}

export const MAX_TOKEN_UNITS = (1n << 64n) - 1n;

export function uiToBaseUnits(value: string, decimals: number): bigint {
  if (!/^\d{1,20}(\.\d{1,18})?$/.test(value)) throw new RangeError("Invalid amount");
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new RangeError("Amount exceeds mint precision");
  const amount = BigInt(whole + fraction.padEnd(decimals, "0"));
  if (amount < 1n || amount > MAX_TOKEN_UNITS) throw new RangeError("Amount out of range");
  return amount;
}

export async function getMintInfo(mint: string) {
  if (mint === WRAPPED_SOL_MINT) return { decimals: 9, program: TOKEN_PROGRAM_ADDRESS };
  if (mint === USDC_SOLANA_MINT) return { decimals: 6, program: TOKEN_PROGRAM_ADDRESS };
  const key = address(mint);
  const rpc = mainnetRpc();
  const options = { abortSignal: AbortSignal.timeout(5_000) };
  const [supply, account] = await Promise.all([
    rpc.getTokenSupply(key).send(options),
    rpc.getAccountInfo(key, { encoding: "base64", dataSlice: { length: 0, offset: 0 } }).send(options),
  ]);
  const program = account.value?.owner;
  if (program !== TOKEN_PROGRAM_ADDRESS && program !== TOKEN_2022_PROGRAM_ADDRESS) throw new RangeError("Invalid SPL mint");
  return { decimals: supply.value.decimals, program };
}

function toInstruction(ix: z.infer<typeof instructionSchema>): Instruction {
  return {
    programAddress: address(ix.programId),
    data: Buffer.from(ix.data, "base64"),
    accounts: ix.accounts.map(({ pubkey, isSigner, isWritable }) => ({
      address: address(pubkey),
      role: isSigner
        ? isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER
        : isWritable ? AccountRole.WRITABLE : AccountRole.READONLY,
    })),
  };
}

async function jupiterFetch(url: string, init: RequestInit = {}, timeoutMs = 5_000) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  if (!response.ok) throw new Error("Jupiter route unavailable");
  return response.json();
}

const JUPITER_V1_DEFAULT_HOSTS = ["https://lite-api.jup.ag/swap/v1", "https://api.jup.ag/swap/v1"] as const;
const JUPITER_V2_DEFAULT_BASE = "https://api.jup.ag/swap/v2";

/** V1 quote bases. `JUPITER_V1_URL` prepends (unchanged). `JUPITER_V1_ONLY=1` pins only when that URL is loopback. */
export function jupiterV1Hosts(): string[] {
  const override = process.env.JUPITER_V1_URL?.trim().replace(/\/+$/, "");
  if (!override) return [...JUPITER_V1_DEFAULT_HOSTS];
  if (process.env.JUPITER_V1_ONLY === "1" && isLoopbackHttpUrl(override)) return [override];
  return [override, ...JUPITER_V1_DEFAULT_HOSTS];
}

/** V2 build URL. `JUPITER_V2_URL` replaces the public host only when it is a loopback HTTP URL. */
export function jupiterV2BuildUrl(params: URLSearchParams): string {
  const override = process.env.JUPITER_V2_URL?.trim();
  const base = (override && isLoopbackHttpUrl(override) ? override : JUPITER_V2_DEFAULT_BASE).replace(/\/+$/, "");
  return `${base}/build?${params}`;
}

/**
 * Callers can skip a mismatched quote and continue to the next host. `timeoutMs` bounds each host;
 * `totalMs`, when given, bounds the whole walk (a host that never answers then cannot add its full
 * timeout per remaining host, and hosts left once it runs out are skipped).
 */
export async function* getJupiterV1Quotes(search: URLSearchParams, timeoutMs = 5_000, totalMs?: number) {
  const hosts = jupiterV1Hosts();
  const deadline = totalMs === undefined ? Infinity : Date.now() + totalMs;
  for (const base of new Set(hosts)) {
    const remainingMs = Math.min(timeoutMs, deadline - Date.now());
    if (remainingMs <= 0) return;
    try {
      const apiKey = process.env.JUPITER_API_KEY;
      const apiHeaders = apiKey && new URL(base).origin === "https://api.jup.ag" ? { "x-api-key": apiKey } : undefined;
      const response: Record<string, unknown> | null = await jupiterFetch(
        `${base}/quote?${search}`, { headers: apiHeaders, redirect: "error" }, remainingMs,
      );
      if (response && typeof response === "object") yield { base, apiHeaders, response };
    } catch {
      // An unavailable host or invalid JSON leaves the remaining hosts usable.
    }
  }
}

function preview(input: SwapRequest, feeBps: number, quote: z.infer<typeof quoteSchema>, live: boolean): JupiterQuotePreview {
  const feeBreakdown = calculateFeeSplit({ ...input, grossAmountBaseUnits: input.amountBaseUnits });
  return {
    inputMint: input.inputMint, outputMint: input.outputMint, inAmountBaseUnits: input.amountBaseUnits.toString(),
    outAmountBaseUnits: quote.outAmount, priceImpactPct: quote.priceImpactPct ?? 0, platformFeeBps: feeBps,
    routeLabels: quote.routePlan.map(({ swapInfo }) => swapInfo.label),
    feeBreakdown, quoteSource: live ? "jupiter_v2_live" : "simulated_quote",
  };
}

function verifyQuote(input: SwapRequest, quote: z.infer<typeof quoteSchema>) {
  if (quote.inputMint !== input.inputMint || quote.outputMint !== input.outputMint ||
      BigInt(quote.inAmount) !== input.amountBaseUnits || BigInt(quote.outAmount) <= 0n) {
    throw new Error("Jupiter quote does not match swap request");
  }
}

export interface JupiterSwap {
  quote: JupiterQuotePreview;
  transaction?: string;
  feeAccount?: string;
  api: "v2" | "v1" | "simulation";
}

const feeTreasury = () => process.env.PROTOCOL_FEE_TREASURY_WALLET;

export async function buildJupiterSwap(input: SwapRequest): Promise<JupiterSwap> {
  // $ANONL has no pool yet: refuse before any quote, simulation, or sample rate is produced.
  if (isAnonlSwapWithoutLiquidity(input)) throw new AnonlNoLiquidityError();
  address(input.inputMint);
  address(input.outputMint);
  if (input.account) address(input.account);
  if (input.amountBaseUnits < 1n || input.amountBaseUnits > MAX_TOKEN_UNITS || input.inputMint === input.outputMint) {
    throw new RangeError("Invalid swap pair or amount");
  }
  const bps = effectiveFeeBps(input.config ?? DEFAULT_FEE_CONFIG, Boolean(input.referral));
  const apiKey = process.env.JUPITER_API_KEY;
  const treasury = feeTreasury();
  const headers = apiKey ? { "x-api-key": apiKey } : undefined;
  const search = new URLSearchParams({
    inputMint: input.inputMint, outputMint: input.outputMint,
    amount: input.amountBaseUnits.toString(), slippageBps: "100",
  });
  const taker = input.account || treasury;
  let feeAccount: string | undefined;
  let feeMintProgram: Address | undefined;
  // Exact-in uses a treasury account in the input mint so accounting stays in input units.
  if (apiKey && taker && (!bps || treasury)) {
    try {
      if (bps && treasury) {
        const mint = await getMintInfo(input.inputMint);
        const [ata] = await findAssociatedTokenPda({
          owner: address(treasury), mint: address(input.inputMint), tokenProgram: mint.program,
        });
        feeMintProgram = mint.program;
        feeAccount = ata;
        search.set("platformFeeBps", String(bps));
      }
      const params = new URLSearchParams(search);
      params.set("taker", taker);
      if (feeAccount) params.set("feeAccount", feeAccount);
      const result = buildSchema.parse(await jupiterFetch(jupiterV2BuildUrl(params), { headers }));
      verifyQuote(input, result);
      // Create the treasury's fee ATA idempotently so fresh fee mints do not fail SharedAccountsRouteV2 (0x1789).
      const createFeeAtaIx = feeAccount && treasury && feeMintProgram
        ? [getCreateAssociatedTokenIdempotentInstruction({
            payer: createNoopSigner(address(taker)),
            ata: address(feeAccount),
            owner: address(treasury),
            mint: address(input.inputMint),
            tokenProgram: feeMintProgram,
          })]
        : [];
      const ixs: Instruction[] = [
        ...result.computeBudgetInstructions.map(toInstruction),
        ...createFeeAtaIx,
        ...result.setupInstructions.map(toInstruction),
        toInstruction(result.swapInstruction),
        ...(result.cleanupInstruction ? [toInstruction(result.cleanupInstruction)] : []),
        ...result.otherInstructions.map(toInstruction),
        ...(result.tipInstruction ? [toInstruction(result.tipInstruction)] : []),
      ];
      const alts = Object.fromEntries(Object.entries(result.addressesByLookupTableAddress ?? {})
        .map(([key, keys]) => [address(key), keys.map(address)]));
      const lifetime = {
        blockhash: blockhash(getBase58Decoder().decode(Uint8Array.from(result.blockhashWithMetadata.blockhash))),
        lastValidBlockHeight: BigInt(result.blockhashWithMetadata.lastValidBlockHeight),
      };
      const wire = (instructions: Instruction[]) => pipe(
        createTransactionMessage({ version: 0 }),
        (message) => setTransactionMessageFeePayer(address(taker), message),
        (message) => setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
        (message) => appendTransactionMessageInstructions(instructions, message),
        (message) => compressTransactionMessageUsingAddressLookupTables(message, alts),
        compileTransaction,
        (compiled) => {
          assertIsTransactionWithinSizeLimit(compiled);
          return getBase64EncodedWireTransaction(compiled);
        },
      );
      let transaction: string | undefined;
      if (input.account) {
        const budget = address("ComputeBudget111111111111111111111111111111");
        const route = ixs.filter((ix) => !(ix.programAddress === budget && ix.data?.[0] === 2));
        const withLimit = (units: number) => {
          const data = Buffer.alloc(5);
          data.writeUInt8(2);
          data.writeUInt32LE(units, 1);
          return [{ programAddress: budget, data }, ...route];
        };
        transaction = wire(withLimit(1_400_000));
        const primaryRpcUrl = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
        const simulateOn = (url: string) =>
          createSolanaRpc(url).simulateTransaction(transaction as Parameters<ReturnType<typeof createSolanaRpc>["simulateTransaction"]>[0], {
            encoding: "base64", replaceRecentBlockhash: true, sigVerify: false, commitment: "confirmed",
          }).send({ abortSignal: AbortSignal.timeout(6_000) });
        // Budget is estimated on the actual Jupiter route, including account setup.
        let simulation;
        try {
          simulation = await simulateOn(primaryRpcUrl);
        } catch (err) {
          if (primaryRpcUrl === "https://api.mainnet-beta.solana.com") throw err;
          simulation = await simulateOn("https://api.mainnet-beta.solana.com");
        }
        if (simulation.value.err) throw new Error("Jupiter simulation failed");
        if (simulation.value.unitsConsumed) {
          transaction = wire(withLimit(Math.min(1_400_000, Math.ceil(Number(simulation.value.unitsConsumed) * 1.2))));
        }
      }
      return { quote: preview(input, bps, result, true), transaction, feeAccount, api: "v2" };
    } catch {
      // The V1 fallback preserves the same fee policy and payer.
      search.set("instructionVersion", "V2");
      for await (const { base, apiHeaders, response } of bps && !feeAccount ? [] : getJupiterV1Quotes(search)) {
        try {
          const result = quoteSchema.parse(response);
          verifyQuote(input, result);
          const swap = input.account ? z.object({ swapTransaction: z.string().min(1), simulationError: z.unknown().nullish() })
            .parse(await jupiterFetch(`${base}/swap`, {
              method: "POST", headers: { "content-type": "application/json", ...apiHeaders },
              body: JSON.stringify({ quoteResponse: response, userPublicKey: input.account, feeAccount, dynamicComputeUnitLimit: true }),
            })) : undefined;
          if (swap?.simulationError) continue;
          return { quote: preview(input, bps, result, true), transaction: swap?.swapTransaction, feeAccount, api: "v1" };
        } catch {
          // Try the next host. Never return a failed simulation as a signable swap.
        }
      }
    }
  }

  const net = BigInt(calculateFeeSplit({ ...input, grossAmountBaseUnits: input.amountBaseUnits }).netSwapBaseUnits);
  const out = input.inputMint === WRAPPED_SOL_MINT && input.outputMint === USDC_SOLANA_MINT
    ? net * 150n / 1_000n
    : input.inputMint === USDC_SOLANA_MINT && input.outputMint === WRAPPED_SOL_MINT
      ? net * 1_000n / 150n : 0n;
  return {
    api: "simulation",
    quote: preview(input, bps, { inputMint: input.inputMint, outputMint: input.outputMint,
      inAmount: input.amountBaseUnits.toString(), outAmount: out.toString(), priceImpactPct: 0,
      routePlan: out > 0n ? [{ swapInfo: { label: "SOL/USDC sample rate" } }] : [] }, false),
  };
}

export function previewAtomicSwapToPaymentAsset(input: Omit<SwapRequest, "outputMint">, asset: "SOL" | "USDC") {
  return buildJupiterSwap({ ...input, outputMint: asset === "SOL" ? WRAPPED_SOL_MINT : USDC_SOLANA_MINT });
}
