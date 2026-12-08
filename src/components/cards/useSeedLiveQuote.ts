"use client";

import { useEffect, useState } from "react";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import { acceptSeedQuote, requestSeedQuote, wantsSeedLiveQuote } from "@/lib/ai/seed-swap";

/**
 * For the seeded sample swap card only: after mount, ask the server for a live Jupiter quote and,
 * if it checks out, return the card with that amount (so the source line and origin pill switch
 * to their live variants through `readBlinkOutput`). Any failure keeps the sample as it is.
 */
export function useSeedLiveQuote<T extends BlinkSwapCardProps>(props: T): T {
  const wanted = wantsSeedLiveQuote(props);
  const [live, setLive] = useState<{ key: string; estimatedOutUi: string; priceImpactPct: number } | null>(null);
  const key = `${props.cardId}:${props.feeBps}`;

  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    // Gives up after SEED_QUOTE_CLIENT_TIMEOUT_MS (4 s, longer than the server's 2.5 s budget), so a stalled request ends.
    void requestSeedQuote(props.feeBps, controller.signal).then((body) => {
      const accepted = acceptSeedQuote(props, body);
      if (accepted && !controller.signal.aborted) setLive({ key, ...accepted });
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the card or fee tier changes
  }, [wanted, key]);

  return wanted && live?.key === key ? { ...props, estimatedOutUi: live.estimatedOutUi, priceImpactPct: live.priceImpactPct } : props;
}
