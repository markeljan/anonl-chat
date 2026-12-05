"use client";

import { useEffect, useState } from "react";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import { acceptSeedQuote, wantsSeedLiveQuote } from "@/lib/ai/seed-swap";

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
    fetch(`/api/quote/seed?feeBps=${props.feeBps}`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const accepted = acceptSeedQuote(props, body);
        if (accepted && !controller.signal.aborted) setLive({ key, ...accepted });
      })
      .catch(() => {});
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the card or fee tier changes
  }, [wanted, key]);

  return wanted && live?.key === key ? { ...props, estimatedOutUi: live.estimatedOutUi, priceImpactPct: live.priceImpactPct } : props;
}
