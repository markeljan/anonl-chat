import "server-only";
import { address } from "@solana/kit";
import { z } from "zod";
import { checkCredits } from "@/lib/rewards/credits";
import { isAuthorizedFeeAdminKey, suppliedFeeAdminKey } from "@/lib/rewards/fee-admin";
import { readRewards, setFeeConfig } from "@/lib/rewards/ledger";
import { readAnonlHolding } from "@/lib/solana/holdings";

const updateSchema = z.strictObject({
  totalFeeBps: z.number().int().min(0).max(500).optional(),
  protocolShareBps: z.number().int().min(0).max(500).optional(),
  creatorShareBps: z.number().int().min(0).max(500).optional(),
  alphaShareBps: z.number().int().min(0).max(500).optional(),
  moderatorShareOfProtocolBps: z.number().int().min(0).max(500).optional(),
  referrerShareOfFeePct: z.number().min(0).max(50).optional(),
  inviteeDiscountPct: z.number().min(0).max(50).optional(),
  dynamicSpamBaseFeeUsd: z.number().nonnegative().optional(),
  promoFreePostLimit: z.number().int().nonnegative().optional(),
  referralOnlyNewUsers: z.boolean().optional(),
});

export async function GET(request: Request) {
  const wallet = new URL(request.url).searchParams.get("wallet");
  if (wallet) {
    try { address(wallet); } catch { return Response.json({ error: "Invalid wallet" }, { status: 400 }); }
  }
  try {
    const rewards = await readRewards(wallet || undefined);
    const credits = wallet ? await checkCredits(wallet, await readAnonlHolding(wallet)) : undefined;
    return Response.json({ ...rewards, credits }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Rewards unavailable" }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  if (!isAuthorizedFeeAdminKey(suppliedFeeAdminKey(request), process.env.FEE_ADMIN_KEY)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json({ feeConfig: await setFeeConfig(updateSchema.parse(await request.json())) });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof RangeError) {
      return Response.json({ error: "Invalid fee configuration" }, { status: 400 });
    }
    return Response.json({ error: "Could not update fee configuration" }, { status: 503 });
  }
}
