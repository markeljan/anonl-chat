import { z } from "zod";
import { address } from "@solana/kit";
import { buildConfidentialPlan, confidentialInputSchema, readConfidentialBalance } from "@/lib/solana/confidential-transfer";

export async function GET(request: Request) {
  const wallet = new URL(request.url).searchParams.get("wallet");
  try { address(wallet ?? ""); } catch { return Response.json({ error: "Invalid wallet" }, { status: 400 }); }
  try {
    return Response.json(await readConfidentialBalance(wallet!), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Confidential vault unavailable" }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const input = confidentialInputSchema.parse(await request.json());
    return Response.json(await buildConfidentialPlan(input), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof RangeError ||
        (error instanceof Error && error.name === "SolanaError")) {
      return Response.json({ error: "Invalid confidential transfer inputs or proof context" }, { status: 400 });
    }
    return Response.json({ error: "Confidential transfer plan unavailable" }, { status: 503 });
  }
}
