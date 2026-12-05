import { z } from "zod";
import { listClaimableRewards } from "@/lib/rewards/ledger";
import { claimMemo, finalizeShieldedClaim, reserveShieldedClaim } from "@/lib/rewards/shielded-claim";
import { previewConfidentialPlan } from "@/lib/solana/confidential-transfer";
import { authorizeWallet } from "@/lib/solana/wallet-proof";

const finalizeSchema = z.strictObject({
  claimId: z.string().regex(/^[0-9a-f-]{36}$/),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/),
});

export async function POST(request: Request) {
  try {
    const body = await request.text();
    const headers = { "Cache-Control": "private, no-store" };
    if (body) {
      const { claimId, signature } = finalizeSchema.parse(JSON.parse(body));
      const auth = authorizeWallet(request, `rewards:finalize:${claimId}:${signature}`);
      if (!auth) return Response.json({ error: "Keeper authorization required" }, { status: 401, headers });
      // The keeper attests to the reserved amount. Solana verifies the confidential transfer
      // proof and publicly shows its source and destination accounts.
      const claim = await finalizeShieldedClaim(claimId, auth.wallet, signature);
      return claim
        ? Response.json({ status: "finalized", mode: "token2022_mainnet", claim }, { headers })
        : Response.json({ error: "Claim transfer could not be verified" }, { status: 409, headers });
    }

    const auth = authorizeWallet(request, "rewards:claim");
    if (!auth) return Response.json({ error: "Wallet authorization required" }, { status: 401, headers });
    const keeper = process.env.ANONL_REWARD_KEEPER_WALLET || process.env.PROTOCOL_FEE_TREASURY_WALLET;
    const mint = process.env.ANONL_TOKEN_MINT || process.env.NEXT_PUBLIC_CT_REWARD_MINT;
    const claim = keeper && mint ? await reserveShieldedClaim(auth.wallet, keeper, mint) : undefined;
    return Response.json({
      ...previewConfidentialPlan("confidential_transfer"),
      claimable: await listClaimableRewards(auth.wallet),
      status: claim ? "awaiting_keeper" : "preview",
      ...(claim ? { claim, memo: claimMemo(claim.id) } : {}),
    }, { headers });
  } catch (error) {
    const invalid = error instanceof RangeError || error instanceof z.ZodError || error instanceof SyntaxError;
    return Response.json({ error: invalid ? "Invalid claim request or keeper signature" : "Reward claim unavailable" },
      { status: invalid ? 400 : 503 });
  }
}
