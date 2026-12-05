import { blinkStore, describeSwap, handleSwapAction } from "@/lib/solana/blinks";
import { actionJson, actionOptions } from "@/lib/solana/tx-bridge";

type Context = { params: Promise<{ cardId: string }> };
export const OPTIONS = actionOptions;

export async function GET(request: Request, { params }: Context) {
  try {
    const card = await blinkStore.get((await params).cardId);
    return card ? actionJson(await describeSwap(request, card)) : actionJson({ message: "Blink not found" }, 404);
  } catch {
    return actionJson({ message: "Blink unavailable" }, 503);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const card = await blinkStore.get((await params).cardId);
    return card ? await handleSwapAction(request, card) : actionJson({ message: "Blink not found" }, 404);
  } catch {
    return actionJson({ message: "Blink unavailable" }, 503);
  }
}
