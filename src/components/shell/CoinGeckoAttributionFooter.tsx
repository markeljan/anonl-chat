import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/design/cx";

import { APP_COMPUTED_DISCLAIMER, COINGECKO_ATTRIBUTION, COINGECKO_URL } from "./copy";

export interface CoinGeckoAttributionFooterProps {
  /** Optional trailing content (build tag, status…), pushed to the right. */
  children?: ReactNode;
  className?: string;
}

/**
 * Persistent attribution strip, shown in both modes. Required wherever
 * CoinGecko market, onchain or RWA data is on screen.
 */
export function CoinGeckoAttributionFooter({ children, className }: CoinGeckoAttributionFooterProps) {
  return (
    <footer className={cx("cg-footer", className)}>
      <a href={COINGECKO_URL} target="_blank" rel="noopener noreferrer">
        {COINGECKO_ATTRIBUTION}
        <ArrowUpRight size={12} aria-hidden="true" />
      </a>
      <span>{APP_COMPUTED_DISCLAIMER}</span>
      {children ? <span className="ml-auto">{children}</span> : null}
    </footer>
  );
}
