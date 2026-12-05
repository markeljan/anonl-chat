import { handleSwapReceipt } from "@/lib/solana/blinks";
import { actionOptions } from "@/lib/solana/tx-bridge";

export const OPTIONS = actionOptions;
export async function POST(request: Request, { params }: { params: Promise<{ hash: string }> }) {
  return handleSwapReceipt(request, (await params).hash);
}
