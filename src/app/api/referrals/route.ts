import { z } from "zod";
import { address } from "@solana/kit";
import { RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import { readJsonObject } from "@/lib/http/read-json-object";
import { findWalletReferral, getReferral, registerReferral } from "@/lib/rewards/referrals";
import { authorizeWallet } from "@/lib/solana/wallet-proof";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wallet = searchParams.get("wallet");
  const code = searchParams.get("code");
  if (wallet) {
    try { address(wallet); } catch { return Response.json({ error: "Invalid wallet" }, { status: 400 }); }
  }
  try {
    const referral = wallet ? await findWalletReferral(wallet) : await getReferral(code);
    return Response.json({ referral: referral ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Referrals unavailable" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const limited = rateLimited(request, RATE_LIMITS.referrals);
  if (limited) return limited;
  const rawBody = await readJsonObject(request, 2_048);
  if (!rawBody) return Response.json({ error: "Invalid referral request" }, { status: 400 });
  try {
    const body = z.object({ ref: z.string().regex(/^[a-zA-Z0-9]{3,32}$/).optional() }).parse(rawBody);
    const ref = body.ref?.toLowerCase();
    const auth = authorizeWallet(request, `referrals:${ref ?? ""}`);
    if (!auth) return Response.json({ error: "Wallet authorization required" }, { status: 401 });
    return Response.json({ referral: await registerReferral(auth.wallet, ref) });
  } catch (error) {
    const invalid = error instanceof z.ZodError || error instanceof RangeError || error instanceof SyntaxError;
    return Response.json({ error: invalid ? "Invalid referral request" : "Referrals unavailable" }, { status: invalid ? 400 : 503 });
  }
}
