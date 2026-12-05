import { getLaunchById } from "@/lib/launchpad/store";
import { describeSwap, getActionIcon, handleSwapAction } from "@/lib/solana/blinks";
import { actionJson, actionOptions } from "@/lib/solana/tx-bridge";

export const OPTIONS = actionOptions;

async function handle(request: Request) {
  try {
    const launchId = new URL(request.url).searchParams.get("launchId");
    if (launchId !== null) {
      const launch = await getLaunchById(launchId);
      if (!launch) return actionJson({ message: "Launch not found" }, 404);
      const message = "This launch is a curve preview. Trading requires a deployed mint and liquidity.";
      if (request.method === "POST") return actionJson({ message }, 409);
      return actionJson({
        type: "action", icon: getActionIcon(request.url),
        title: `${launch.quoteAsset} → ${launch.symbol}`, label: "Launch preview",
        description: launch.description, disabled: true, error: { message },
      });
    }
    if (request.method === "POST") return await handleSwapAction(request);
    return actionJson(await describeSwap(request));
  } catch {
    return actionJson({ message: "Swap action unavailable" }, 503);
  }
}

export const GET = handle;
export const POST = handle;
