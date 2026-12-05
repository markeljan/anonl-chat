import { createHash } from "node:crypto";
import { address } from "@solana/kit";
import { z } from "zod";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { isCatalogSwapMint } from "@/lib/ai/swap-assets";
import { blinkStore, confirmSwap, prepareSwap } from "@/lib/solana/blinks";
import { getMintInfo, MAX_TOKEN_UNITS, uiToBaseUnits } from "@/lib/solana/jupiter";
import { ANONL_NO_LIQUIDITY_MESSAGE, isAnonlSwapWithoutLiquidity } from "@/lib/solana/anonl-token";
import { updateRewards } from "@/lib/rewards/store";
import { hasPaymentProof, paidResponse, requirePayment } from "@/lib/x402/payment-engine";

const swapInput = z.object({
  account: z.string().max(44),
  cardId: z.string().max(120).optional(),
  inputMint: z.string().max(44).default(WRAPPED_SOL_MINT),
  outputMint: z.string().max(44).default(USDC_SOLANA_MINT),
  amountBaseUnits: z.string().regex(/^\d{1,20}$/).optional(),
  amount: z.string().max(40).optional(),
  ref: z.string().max(32).optional(),
});
const receiptInput = z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/), account: z.string().max(44), signature: z.string().max(90) });

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const receipt = receiptInput.safeParse(body);
    if (receipt.success) {
      const { hash, account, signature } = receipt.data;
      const entry = await confirmSwap(hash, address(account), signature);
      return entry ? Response.json({ ledgerEntry: entry }) : Response.json({ error: "Waiting for swap finality" }, { status: 409 });
    }
    const input = swapInput.parse(body);
    const card = input.cardId ? await blinkStore.get(input.cardId) : undefined;
    if (input.cardId && !card) return Response.json({ error: "Blink not found" }, { status: 404 });
    const account = address(input.account);
    const rawInputMint = card?.inputMint ?? input.inputMint;
    const rawOutputMint = card?.outputMint ?? input.outputMint;
    // Refuse before issuing a 402 so nobody is asked to pay for an $ANONL swap that cannot route.
    if (isAnonlSwapWithoutLiquidity({ inputMint: rawInputMint, outputMint: rawOutputMint })) {
      return Response.json({ error: ANONL_NO_LIQUIDITY_MESSAGE, liquidity: "none" }, { status: 409 });
    }
    if (!card && (!isCatalogSwapMint(rawInputMint) || !isCatalogSwapMint(rawOutputMint))) {
      return Response.json({ error: "Swap mint must be resolved by the server" }, { status: 400 });
    }
    const inputMint = address(rawInputMint);
    const outputMint = address(rawOutputMint);
    const mint = await getMintInfo(inputMint);
    const amountBaseUnits = input.amountBaseUnits ? BigInt(input.amountBaseUnits) : uiToBaseUnits(input.amount ?? "0", mint.decimals);
    if (inputMint === outputMint || amountBaseUnits < 1n || amountBaseUnits > MAX_TOKEN_UNITS) throw new RangeError("Invalid swap");
    const amountUi = Number(amountBaseUnits) / 10 ** mint.decimals;
    const usd = (2_000 + 500 * Math.min(16, Math.floor(Math.log10(Math.max(1, amountUi))))) / 1e6;
    const referralCode = input.ref ?? new URL(request.url).searchParams.get("ref");
    const scope = "swap:" + createHash("sha256").update(JSON.stringify([account, inputMint, outputMint,
      amountBaseUnits.toString(), referralCode, card?.cardId])).digest("hex");
    const description = "Jupiter swap preparation fee";
    if (!hasPaymentProof(request)) {
      const response = await requirePayment(request, { scope, description, usd });
      return response instanceof Response ? response : paidResponse(response);
    }

    // Prepare and simulate first so a failed route never consumes a payment.
    const requestedRail = request.headers.get("x-payment-rail");
    const paymentRail = request.headers.has("payment-signature") ? "x402" :
      requestedRail === "anonl_credits" ? "anonl_credits" : "crypto";
    const prepared = await prepareSwap({ account, inputMint, outputMint, amountBaseUnits, referralCode, card, paymentRail });
    if (!prepared.transaction) return Response.json({ error: "Live swap unavailable", quote: prepared.quote }, { status: 503 });
    const payment = await requirePayment(request, { scope, description, usd });
    if (payment instanceof Response) return payment;
    const delivery = await updateRewards((state) => {
      for (const id of Object.keys(state.swapDeliveries)) {
        const grant = state.payments["grant:" + id];
        if (!grant || grant.expiresAt <= new Date().toISOString()) delete state.swapDeliveries[id];
      }
      const id = payment.grant.grantId;
      return state.swapDeliveries[id] ?? (state.swapDeliveries[id] = prepared);
    });
    return paidResponse(payment, delivery);
  } catch (error) {
    const invalid = error instanceof z.ZodError || error instanceof SyntaxError || error instanceof RangeError ||
      (error instanceof Error && error.name === "SolanaError");
    return Response.json({ error: invalid ? "Invalid swap request" : "Swap service unavailable" }, { status: invalid ? 400 : 503 });
  }
}
