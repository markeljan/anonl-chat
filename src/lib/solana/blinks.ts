import { address, signature as solanaSignature } from "@solana/kit";
import type { ActionGetResponse, CompletedAction } from "@solana/actions";
import { z } from "zod";
import { BlinkCardRecordSchema, type BlinkCardRecord, type PaymentRail } from "@/contracts/rewards";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { calculateFeeSplit, effectiveFeeBps } from "@/lib/rewards/fee-split";
import { getFeeConfig, recordReward } from "@/lib/rewards/ledger";
import { getReferral } from "@/lib/rewards/referrals";
import { updateRewards } from "@/lib/rewards/store";
import { buildJupiterSwap, getMintInfo, MAX_TOKEN_UNITS, uiToBaseUnits } from "./jupiter";
import { actionJson, actionTransaction, mainnetRpc, transactionMessageHash } from "./tx-bridge";

const actionBody = z.object({ account: z.string().max(44) });
const signatureBody = actionBody.extend({ signature: z.string().min(64).max(90) });
const CARD_ID = /^[a-zA-Z0-9_-]{1,120}$/;

export const blinkStore = {
  register(card: BlinkCardRecord) {
    const record = BlinkCardRecordSchema.parse(card);
    if (!CARD_ID.test(record.cardId)) throw new RangeError("Invalid Blink ID");
    address(record.inputMint);
    address(record.outputMint);
    return updateRewards((state) => state.blinks["card:" + record.cardId] = record);
  },
  get(cardId: string) {
    return updateRewards((state) => state.blinks["card:" + cardId] as BlinkCardRecord | undefined);
  },
};

export function getActionIcon(url: string) {
  return new URL("/api/actions/icon", process.env.NEXT_PUBLIC_APP_URL || url).toString();
}

export async function describeSwap(request: Request, card?: BlinkCardRecord): Promise<ActionGetResponse> {
  const url = new URL(request.url);
  const ref = url.searchParams.get("ref");
  const [config, referral] = await Promise.all([getFeeConfig(), getReferral(ref)]);
  const fee = (effectiveFeeBps(config, Boolean(referral)) / 100).toFixed(2);
  const input = card?.inputSymbol ?? "SOL";
  const output = card?.outputSymbol ?? "USDC";
  const actionPath = card ? "/api/actions/blink/" + encodeURIComponent(card.cardId) : "/api/actions/swap";
  const referralQuery = referral ? "&ref=" + encodeURIComponent(referral.code) : "";
  return {
    type: "action", icon: getActionIcon(request.url), title: `Swap ${input} for ${output}`,
    label: "Swap", description: `Swap on Solana with Jupiter. Platform fee ${fee}%.`,
    links: {
      actions: [
        ...(card?.suggestedAmounts ?? [0.1, 0.5, 1]).map((amount) => ({
          type: "transaction" as const,
          label: `Swap ${amount} ${input}`, href: `${actionPath}?amount=${amount}${referralQuery}`,
        })),
        {
          type: "transaction", label: "Custom amount", href: `${actionPath}?amount={amount}${referralQuery}`,
          parameters: [{ name: "amount", label: `Amount in ${input}`, required: true }],
        },
      ],
    },
  };
}

export interface PrepareSwapInput {
  account: string;
  inputMint: string;
  outputMint: string;
  amountBaseUnits: bigint;
  referralCode?: string | null;
  paymentRail?: PaymentRail;
  card?: BlinkCardRecord;
}

export async function prepareSwap(input: PrepareSwapInput) {
  const [config, referral, mint] = await Promise.all([
    getFeeConfig(), getReferral(input.referralCode, input.account), getMintInfo(input.inputMint),
  ]);
  const treasuryWallet = process.env.PROTOCOL_FEE_TREASURY_WALLET;
  const result = await buildJupiterSwap({
    ...input, config, referral, treasuryWallet,
    feeUnitUsd: input.inputMint === USDC_SOLANA_MINT ? 1 / 1e6 : undefined,
  });
  if (!result.transaction) return { ...result, receiptPath: undefined };
  const hash = transactionMessageHash(result.transaction);
  const feeMint = input.inputMint;
  await updateRewards((state) => {
    for (const [key, item] of Object.entries(state.swaps)) {
      if (item.expiresAt <= Date.now()) delete state.swaps[key];
    }
    if (state.swaps[hash]) return;
    state.swaps[hash] = {
      config, card: input.card, feeAccount: result.feeAccount, expiresAt: Date.now() + 86_400_000,
      entry: {
        id: hash, cardId: input.card?.cardId ?? "swap", payerWallet: input.account,
        feeMint, feeDecimals: mint.decimals, referralCode: referral?.code,
        paymentRail: input.paymentRail ?? "crypto", breakdown: result.quote.feeBreakdown,
        createdAt: new Date().toISOString(),
      },
    };
  });
  return { ...result, receiptPath: "/api/actions/receipt/" + hash };
}

export async function confirmSwap(hash: string, account: string, signature: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new RangeError("Invalid swap receipt");
  const key = solanaSignature(signature);
  const existing = await updateRewards((state) => ({ entry: state.ledger[hash], intent: state.swaps[hash] }));
  if (existing.entry?.payerWallet === account && existing.entry.txSignature === signature) return existing.entry;
  const intent = existing.intent;
  if (!intent || intent.entry.payerWallet !== account || intent.expiresAt <= Date.now()) {
    throw new RangeError("Swap receipt unavailable");
  }
  const rpc = mainnetRpc();
  const config = { commitment: "finalized" as const, maxSupportedTransactionVersion: 1 as const };
  const opts = { abortSignal: AbortSignal.timeout(7_000) };
  const raw = await rpc.getTransaction(key, { ...config, encoding: "base64" }).send(opts);
  if (!raw?.meta || raw.meta.err || transactionMessageHash(raw.transaction[0]) !== hash) return;
  let collected = 0n;
  if (intent.feeAccount) {
    const parsed = await rpc.getTransaction(key, { ...config, encoding: "jsonParsed" }).send(opts);
    if (!parsed?.meta || parsed.meta.err) return;
    const index = parsed.transaction.message.accountKeys.findIndex(({ pubkey }) => pubkey === intent.feeAccount);
    const matches = (balance: { accountIndex: number; mint: string }) =>
      balance.accountIndex === index && balance.mint === intent.entry.feeMint;
    const pre = parsed.meta.preTokenBalances?.find(matches)?.uiTokenAmount.amount;
    const post = parsed.meta.postTokenBalances?.find(matches)?.uiTokenAmount.amount;
    collected = BigInt(post ?? "0") - BigInt(pre ?? "0");
    if (collected < 0n) throw new RangeError("Treasury debit detected");
  }
  const referral = await getReferral(intent.entry.referralCode, account);
  const breakdown = calculateFeeSplit({
    config: intent.config, card: intent.card, referral,
    treasuryWallet: process.env.PROTOCOL_FEE_TREASURY_WALLET,
    grossAmountBaseUnits: BigInt(intent.entry.breakdown.grossAmountBaseUnits),
    collectedFeeBaseUnits: collected,
    feeUnitUsd: intent.entry.feeMint === USDC_SOLANA_MINT ? 1 / 1e6 : undefined,
  });
  return recordReward({ ...intent.entry, breakdown, txSignature: signature, createdAt: new Date().toISOString() });
}

export async function handleSwapAction(request: Request, card?: BlinkCardRecord) {
  try {
    const url = new URL(request.url);
    const { account } = actionBody.parse(await request.json());
    address(account);
    const inputMint = card?.inputMint ?? WRAPPED_SOL_MINT;
    const outputMint = card?.outputMint ?? USDC_SOLANA_MINT;
    const rawAmount = url.searchParams.get("amountBaseUnits");
    const amountBaseUnits = rawAmount !== null
      ? (/^\d{1,20}$/.test(rawAmount) ? BigInt(rawAmount) : 0n)
      : uiToBaseUnits(url.searchParams.get("amount") ?? String(card?.suggestedAmounts[0] ?? 0.1),
        (await getMintInfo(inputMint)).decimals);
    if (amountBaseUnits < 1n || amountBaseUnits > MAX_TOKEN_UNITS) throw new RangeError("Invalid swap amount");
    const prepared = await prepareSwap({
      card, account, inputMint, outputMint, amountBaseUnits, referralCode: url.searchParams.get("ref"),
    });
    if (!prepared.transaction) return actionJson({ message: "Live swap unavailable", quote: prepared.quote }, 503);
    return actionJson(actionTransaction(prepared.transaction, "Review your Jupiter swap", prepared.receiptPath));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof RangeError ||
        (error instanceof Error && error.name === "SolanaError")) {
      return actionJson({ message: "Invalid swap request" }, 400);
    }
    return actionJson({ message: "Could not prepare swap" }, 503);
  }
}

export async function handleSwapReceipt(request: Request, hash: string) {
  try {
    const { account, signature } = signatureBody.parse(await request.json());
    address(account);
    const result = await confirmSwap(hash, account, signature);
    if (!result) return actionJson({ message: "Waiting for Solana finality. Retry with the same signature." }, 409);
    const complete: CompletedAction = {
      type: "completed", icon: getActionIcon(request.url), title: "Swap confirmed",
      description: "Trade and any collected platform fees recorded.", label: "Confirmed",
    };
    return actionJson({ ...complete, ledgerEntry: result });
  } catch (error) {
    return actionJson({ message: "Could not verify swap receipt" },
      error instanceof RangeError || error instanceof z.ZodError || error instanceof SyntaxError ? 400 : 503);
  }
}
