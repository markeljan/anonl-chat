import { describeSwap, handleSwapAction } from "@/lib/solana/blinks";
import { actionJson, actionOptions } from "@/lib/solana/tx-bridge";

export const OPTIONS = actionOptions;
export async function GET(request: Request) {
  try { return actionJson(await describeSwap(request)); }
  catch { return actionJson({ message: "Swap action unavailable" }, 503); }
}
export function POST(request: Request) {
  return handleSwapAction(request);
}
