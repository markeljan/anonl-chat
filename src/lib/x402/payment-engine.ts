import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createCdpFacilitatorClient } from "@coinbase/cdp-sdk/x402";
import { address, signature } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import {
  decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader, HTTPFacilitatorClient,
} from "@x402/core/http";
import type { PaymentRequirements } from "@x402/core/types";
import { SOLANA_DEVNET_CAIP2, USDC_DEVNET_ADDRESS } from "@x402/svm";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { z } from "zod";
import type { BoardAccessGrant } from "@/contracts/board";
import { SOLANA_MAINNET_CHAIN_ID, USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { paymentExpiry, PAYMENT_PROOF_TTL_MS } from "@/lib/rewards/payment-expiry";
import { debitCredits, usdToMicroUnits } from "@/lib/rewards/credits";
import { readPaymentReceipt, updateRewards, type PaymentReceipt } from "@/lib/rewards/store";
import { readAnonlHolding } from "@/lib/solana/holdings";
import { mainnetRpc, transactionMessageHash } from "@/lib/solana/tx-bridge";
import { authorizeWallet } from "@/lib/solana/wallet-proof";

const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const SOL = "11111111111111111111111111111111";

export interface PaymentRequest {
  scope: string;
  description: string;
  usd: number;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export function paymentMemo(scope: string) {
  return "anonl:" + digest(scope).slice(0, 40);
}

function connection() {
  const live = Boolean(process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET);
  return {
    live,
    facilitator: live ? createCdpFacilitatorClient() : new HTTPFacilitatorClient({
      url: process.env.X402_FACILITATOR_URL || "https://x402.org/facilitator",
    }),
  };
}

type Capabilities = Awaited<ReturnType<HTTPFacilitatorClient["getSupported"]>>;
let capabilityCache: { live: boolean; until: number; value: Promise<Capabilities | undefined> } | undefined;

function supported(live: boolean, facilitator: HTTPFacilitatorClient) {
  if (!capabilityCache || capabilityCache.live !== live || capabilityCache.until < Date.now()) {
    capabilityCache = {
      live, until: Date.now() + 60_000,
      value: facilitator.getSupported().catch(() => undefined),
    };
  }
  return capabilityCache.value;
}

function solanaPayee() {
  const key = process.env.X402_PAY_TO_SOLANA || process.env.PROTOCOL_FEE_TREASURY_WALLET;
  return key ? address(key) : undefined;
}

async function requirements(usd: number): Promise<PaymentRequirements[]> {
  const { live, facilitator } = connection();
  const svm = solanaPayee();
  const evm = process.env.X402_PAY_TO;
  if (!svm && !evm) return [];
  const capabilities = await supported(live, facilitator);
  const amount = String(usdToMicroUnits(usd));
  const accepts: PaymentRequirements[] = [];
  const svmNetwork = live ? SOLANA_MAINNET_CHAIN_ID : SOLANA_DEVNET_CAIP2;
  const evmNetwork = live ? "eip155:8453" : "eip155:84532";
  const svmKind = capabilities?.kinds.find((kind) =>
    kind.network === svmNetwork && kind.scheme === "exact" && kind.x402Version === 2 &&
    typeof kind.extra?.feePayer === "string");
  const evmKind = capabilities?.kinds.some((kind) =>
    kind.network === evmNetwork && kind.scheme === "exact" && kind.x402Version === 2);
  if (svm && svmKind) {
    const scheme = new ExactSvmScheme();
    accepts.push(await scheme.enhancePaymentRequirements({
      scheme: "exact", network: svmNetwork, payTo: svm, amount,
      asset: live ? USDC_SOLANA_MINT : USDC_DEVNET_ADDRESS,
      maxTimeoutSeconds: 90, extra: {},
    }, svmKind, []));
  }
  if (evm && /^0x[a-fA-F\d]{40}$/.test(evm) && evmKind) {
    accepts.push({
      scheme: "exact", network: evmNetwork, payTo: evm,
      asset: live ? BASE_USDC : BASE_SEPOLIA_USDC, amount, maxTimeoutSeconds: 90, extra: {
        name: live ? "USD Coin" : "USDC", version: "2", assetTransferMethod: "eip3009",
      },
    });
  }
  return accepts;
}

let solRate: { value: number; until: number } | undefined;
async function nativeAmount(usd: number) {
  if (!solRate || solRate.until < Date.now()) {
    const key = process.env.JUPITER_API_KEY;
    if (!key) return;
    try {
      const response = await fetch("https://api.jup.ag/price/v3?ids=" + WRAPPED_SOL_MINT, {
        headers: { "x-api-key": key }, redirect: "error", signal: AbortSignal.timeout(3_000), cache: "no-store",
      });
      if (!response.ok) return;
      const { usdPrice } = z.object({ usdPrice: z.number().finite().positive() }).parse((await response.json())[WRAPPED_SOL_MINT]);
      solRate = { value: usdPrice, until: Date.now() + 60_000 };
    } catch {
      return;
    }
  }
  return Math.ceil(usd * 1e9 / solRate.value);
}

async function cryptoOptions(spec: PaymentRequest) {
  const payTo = solanaPayee();
  if (!payTo) return [];
  const options = [{
    asset: USDC_SOLANA_MINT, amount: String(usdToMicroUnits(spec.usd)), decimals: 6,
    payTo, network: SOLANA_MAINNET_CHAIN_ID, memo: paymentMemo(spec.scope),
  }];
  const native = await nativeAmount(spec.usd);
  if (native && Number.isSafeInteger(native)) {
    const now = Date.now();
    const memo = "anonl:sol:" + digest(JSON.stringify([spec.scope, native, Math.floor(now / 60_000)])).slice(0, 36);
    await updateRewards((state) => {
      for (const [key, quote] of Object.entries(state.nativeQuotes)) {
        if (quote.expiresAt + PAYMENT_PROOF_TTL_MS < now) delete state.nativeQuotes[key];
      }
      state.nativeQuotes[memo] = { amount: native, scope: spec.scope, expiresAt: now + PAYMENT_PROOF_TTL_MS };
    });
    options.push({ asset: SOL, amount: String(native), decimals: 9, payTo, network: SOLANA_MAINNET_CHAIN_ID, memo });
  }
  return options;
}

export function walletPaymentScope(spec: PaymentRequest) {
  return `payment:${spec.scope}:${usdToMicroUnits(spec.usd)}`;
}

async function paymentRequired(request: Request, spec: PaymentRequest, error = "Payment required") {
  const [exact, crypto] = await Promise.all([requirements(spec.usd), cryptoOptions(spec)]);
  const native = crypto.find(({ asset }) => asset === SOL);
  const accepts: PaymentRequirements[] = [...exact];
  if (native) accepts.push({
    scheme: "solana-transfer", network: SOLANA_MAINNET_CHAIN_ID, asset: native.asset, amount: native.amount,
    payTo: native.payTo, maxTimeoutSeconds: PAYMENT_PROOF_TTL_MS / 1000,
    extra: { memo: native.memo, walletProofScope: walletPaymentScope(spec) },
  });
  const challenge = {
    x402Version: 2, error, accepts,
    resource: { url: request.url, description: spec.description, mimeType: "application/json" },
  };
  return Response.json({
    ...challenge, priceUsd: spec.usd, crypto,
    credits: { walletProofScope: walletPaymentScope(spec), amountUsd: spec.usd },
  }, {
    status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(challenge), "Cache-Control": "private, no-store" },
  });
}

function responseFor(id: string, receipt: PaymentReceipt, remainingCreditUsd = 0, tier = "starter") {
  const grant: BoardAccessGrant = {
    grantId: id, viewerId: receipt.payer, rail: receipt.rail, unlocked: true, remainingCreditUsd, tier,
    expiresAt: receipt.grantExpiresAt ?? receipt.expiresAt,
  };
  return { grant, paymentResponse: receipt.responseHeader };
}

export async function readPaymentGrant(grantId: string, scope: string) {
  if (!/^[a-f0-9-]{36}$/.test(grantId)) return;
  const receipt = await readPaymentReceipt("grant:" + grantId);
  if (receipt?.scope === scope && Date.parse(receipt.grantExpiresAt ?? receipt.expiresAt) > Date.now()) return responseFor(grantId, receipt).grant;
}

async function saveReceipt(key: string, spec: PaymentRequest, receipt: Omit<PaymentReceipt, "scope" | "expiresAt">, proofKey?: string) {
  const result = await updateRewards((state) => {
    const previous = state.payments[key];
    if (proofKey && state.payments[proofKey]) return state.payments[proofKey];
    if (previous) return previous;
    const grantId = randomUUID();
    const stored = {
      ...receipt, scope: spec.scope, ...paymentExpiry(spec.scope, Date.now()), grantId,
    };
    state.payments[key] = stored;
    if (proofKey) state.payments[proofKey] = stored;
    state.payments["grant:" + grantId] = stored;
    return stored;
  });
  if (result.scope === spec.scope && result.grantId && result.expiresAt > new Date().toISOString() &&
      (!proofKey || result.proofHash === receipt.proofHash)) {
    return responseFor(result.grantId, result);
  }
}

const parsedInstruction = z.object({ programId: z.string(), parsed: z.unknown() });
const transferInstruction = z.object({ type: z.string(), info: z.object({
  source: z.string(), destination: z.string(), lamports: z.union([z.bigint(), z.number().int()]).optional(),
  authority: z.string().optional(), mint: z.string().optional(),
  amount: z.string().optional(), tokenAmount: z.object({ amount: z.string() }).optional(),
}) });

async function verifyDirectCrypto(txSignature: string, spec: PaymentRequest) {
  const payee = solanaPayee();
  if (!payee) return;
  const key = signature(txSignature);
  const result = await mainnetRpc().getTransaction(key, {
    encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1,
  }).send({ abortSignal: AbortSignal.timeout(6_000) });
  if (!result?.meta || result.meta.err || result.blockTime === null) return;
  const age = Date.now() - Number(result.blockTime) * 1000;
  if (age > PAYMENT_PROOF_TTL_MS || age < -10_000) return;
  const { accountKeys, instructions } = result.transaction.message;
  const signers = new Set<string>(accountKeys.filter((key) => key.signer).map((key) => key.pubkey));
  const memos = instructions.flatMap((instruction) => {
    const decoded = parsedInstruction.safeParse(instruction);
    return decoded.success && decoded.data.programId === "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr" &&
      typeof decoded.data.parsed === "string" ? [decoded.data.parsed] : [];
  });
  const hasStablecoinMemo = memos.includes(paymentMemo(spec.scope));
  const nativeQuote = await updateRewards((state) => memos
    .filter((memo) => /^anonl:sol:[a-f0-9]{36}$/.test(memo))
    .map((memo) => state.nativeQuotes[memo])
    .find((quote) => quote?.scope === spec.scope && quote.expiresAt >= Number(result.blockTime) * 1000));
  if (!hasStablecoinMemo && !nativeQuote) return;
  const [ata] = await findAssociatedTokenPda({ owner: payee, mint: address(USDC_SOLANA_MINT), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  for (const instruction of instructions) {
    const decoded = parsedInstruction.safeParse(instruction);
    if (!decoded.success) continue;
    const transfer = transferInstruction.safeParse(decoded.data.parsed);
    if (!transfer.success) continue;
    const { type, info } = transfer.data;
    if (decoded.data.programId === SOL && type === "transfer" && info.source !== payee &&
        info.destination === payee && signers.has(info.source) && info.lamports !== undefined) {
      const lamports = nativeQuote?.amount;
      const index = accountKeys.findIndex(({ pubkey }) => pubkey === payee);
      const increase = (result.meta.postBalances[index] ?? 0n) - (result.meta.preBalances[index] ?? 0n);
      if (lamports && BigInt(info.lamports) >= BigInt(lamports) && increase >= BigInt(lamports)) return info.source;
    }
    if (hasStablecoinMemo && decoded.data.programId === TOKEN_PROGRAM_ADDRESS && ["transfer", "transferChecked"].includes(type) &&
        info.destination === ata && info.source !== ata && info.authority && signers.has(info.authority) &&
        (!info.mint || info.mint === USDC_SOLANA_MINT)) {
      const index = accountKeys.findIndex(({ pubkey }) => pubkey === ata);
      const pre = result.meta.preTokenBalances?.find((b) => b.accountIndex === index && b.mint === USDC_SOLANA_MINT);
      const post = result.meta.postTokenBalances?.find((b) => b.accountIndex === index && b.mint === USDC_SOLANA_MINT && b.owner === payee);
      const expected = BigInt(usdToMicroUnits(spec.usd));
      if (post && BigInt(info.amount || info.tokenAmount?.amount || "0") >= expected &&
          BigInt(post.uiTokenAmount.amount) - BigInt(pre?.uiTokenAmount.amount ?? "0") >= expected) return info.authority;
    }
  }
}

const payloadShape = z.object({
  x402Version: z.literal(2),
  accepted: z.object({
    scheme: z.literal("exact"), network: z.string(), asset: z.string(), payTo: z.string(),
    amount: z.string(), maxTimeoutSeconds: z.number(), extra: z.record(z.string(), z.unknown()),
  }),
  payload: z.record(z.string(), z.unknown()),
});

async function processSignature(header: string, spec: PaymentRequest) {
  if (header.length > 30_000) return;
  let payload;
  try { payload = decodePaymentSignatureHeader(header); } catch { return; }
  const shape = payloadShape.safeParse(payload);
  if (!shape.success) return;
  const accepted = shape.data.accepted;
  const match = (await requirements(spec.usd)).find((item) =>
    item.network === accepted.network && item.asset === accepted.asset && item.scheme === accepted.scheme &&
    item.payTo === accepted.payTo && item.amount === accepted.amount && item.maxTimeoutSeconds === accepted.maxTimeoutSeconds);
  if (!match) return;
  const { live, facilitator } = connection();
  let proofId: string;
  try {
    if (match.network.startsWith("solana:")) {
      proofId = transactionMessageHash(z.string().parse(payload.payload.transaction));
    } else {
      const auth = z.object({ from: z.string(), nonce: z.string() }).parse(payload.payload.authorization);
      proofId = digest(auth.from.toLowerCase() + ":" + auth.nonce.toLowerCase());
    }
  } catch {
    return;
  }
  const proofKey = "proof:" + match.network + ":" + proofId;
  const prior = await updateRewards((state) => state.payments[proofKey]);
  if (prior) {
    if (prior.scope === spec.scope && prior.grantId && prior.expiresAt > new Date().toISOString()) {
      // A retry must present the same signed proof, not merely the same unsigned message.
      if (prior.proofHash === digest(header)) return responseFor(prior.grantId, prior);
    }
    return;
  }
  const verified = await facilitator.verify(payload, match);
  if (!verified.isValid) return;
  const settled = await facilitator.settle(payload, match);
  if (!settled.success || settled.network !== match.network || !settled.transaction) return;
  const payer = settled.payer || verified.payer;
  if (!payer) return;
  const paymentResponse = encodePaymentResponseHeader(settled);
  const receipt = await saveReceipt("chain:" + match.network + ":" + settled.transaction, spec, {
    payer, rail: "x402", responseHeader: paymentResponse, proofHash: digest(header),
  }, proofKey);
  if (!receipt) return;
  return { ...receipt, settlement: live ? "mainnet" : "testnet" };
}

export function hasPaymentProof(request: Request) {
  return request.headers.has("payment-signature") ||
    ["crypto", "anonl_credits"].includes(request.headers.get("x-payment-rail") ?? "");
}

export function unavailablePaymentStorage(request: Request, spec: PaymentRequest, hasGrant = false) {
  const headers = { "Cache-Control": "private, no-store", "Retry-After": "30" };
  if (hasPaymentProof(request) || hasGrant) {
    return Response.json({
      error: "Receipt verification is unavailable. Retry with your existing receipt or payment proof.",
    }, { status: 409, headers });
  }
  const challenge = {
    x402Version: 2, error: "Payments are paused while receipt storage is unavailable.",
    resource: { url: request.url, description: spec.description, mimeType: "application/json" }, accepts: [],
  };
  return Response.json({ ...challenge, paymentAvailable: false, crypto: [] }, {
    status: 402, headers: { ...headers, "PAYMENT-REQUIRED": encodePaymentRequiredHeader(challenge) },
  });
}

async function processDirectCrypto(request: Request, tx: string | null, spec: PaymentRequest) {
  if (!tx || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(tx)) return;
  const auth = authorizeWallet(request, walletPaymentScope(spec));
  if (!auth) return;
  const key = "chain:" + SOLANA_MAINNET_CHAIN_ID + ":" + tx;
  const prior = await updateRewards((state) => state.payments[key]);
  if (prior) {
    if (prior.scope === spec.scope && prior.grantId && prior.payer === auth.wallet &&
        prior.expiresAt > new Date().toISOString()) return responseFor(prior.grantId, prior);
    return;
  }
  const payer = await verifyDirectCrypto(tx, spec);
  if (auth.wallet === payer) return saveReceipt(key, spec, { rail: "crypto", payer });
}

export async function requirePayment(request: Request, spec: PaymentRequest) {
  const header = request.headers.get("payment-signature");
  const rail = request.headers.get("x-payment-rail");

  if (header) {
    let parsed;
    try { if (header.length <= 30_000) parsed = decodePaymentSignatureHeader(header); } catch { /* Invalid header. */ }
    if (parsed?.x402Version === 2 && parsed.accepted?.scheme === "solana-transfer" &&
        parsed.accepted.asset === SOL && parsed.accepted.network === SOLANA_MAINNET_CHAIN_ID) {
      const tx = parsed.payload?.transaction;
      const paid = typeof tx === "string" ? await processDirectCrypto(request, tx, spec) : undefined;
      return paid ?? paymentRequired(request, spec, "Native SOL requires a finalized transfer and payer wallet authorization");
    }
    const payment = await processSignature(header, spec);
    return payment ?? paymentRequired(request, spec, "Payment signature could not be settled");
  }
  if (rail === "crypto") {
    const tx = request.headers.get("x-solana-signature") || request.headers.get("x-payment-signature");
    const payment = await processDirectCrypto(request, tx, spec);
    return payment ?? paymentRequired(request, spec, "Crypto payment requires a finalized transfer and payer wallet authorization");
  }
  if (rail === "anonl_credits") {
    const auth = authorizeWallet(request, walletPaymentScope(spec));
    if (!auth) return paymentRequired(request, spec, "Wallet authorization required to spend credits");
    const id = "credit:" + auth.wallet + ":" + auth.nonce;
    const credit = await debitCredits(auth.wallet, await readAnonlHolding(auth.wallet), spec.usd, new Date(), { id, scope: spec.scope });
    if (!credit.accepted || !credit.payment) return paymentRequired(request, spec, "Daily spending credits exhausted");
    return responseFor(credit.payment.grantId!, credit.payment, credit.remainingCreditUsd, credit.tier);
  }
  return paymentRequired(request, spec);
}

export function paidResponse(payment: Exclude<Awaited<ReturnType<typeof requirePayment>>, Response>, body?: object) {
  return Response.json({ ...body, grant: payment.grant }, {
    headers: {
      "Cache-Control": "private, no-store",
      ...(payment.paymentResponse ? { "PAYMENT-RESPONSE": payment.paymentResponse } : {}),
    },
  });
}

export function boardPaymentSpec(): PaymentRequest {
  return { scope: "board", description: "Verified Board access", usd: 0.01 };
}

export function unlockPaymentSpec(id: string, usd: number): PaymentRequest {
  return { scope: "unlock:" + id, description: "Unlock encrypted board entry", usd };
}
