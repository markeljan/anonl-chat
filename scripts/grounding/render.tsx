/**
 * Grounding audit: render a card the way the chat UI does (server-side, first paint) and return the
 * text a reader sees. Effects do not run, so numbers a card fetches after mounting (the RWA card's
 * live trade tape, the seeded swap card's live quote) are not part of this text.
 */
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BlinkSwapCard } from "@/components/cards/BlinkSwapCard";
import { ChartCard } from "@/components/cards/ChartCard";
import { ConfidentialVaultCard } from "@/components/cards/ConfidentialVaultCard";
import { NewsTweetCard } from "@/components/cards/NewsTweetCard";
import { PoolScanCard } from "@/components/cards/PoolScanCard";
import { RawBinDropCard } from "@/components/cards/RawBinDropCard";
import { RwaBreakdownCard } from "@/components/cards/RwaBreakdownCard";
import { ScoutLogCard } from "@/components/cards/ScoutLogCard";
import { TokenDossierCard } from "@/components/cards/TokenDossierCard";
import { TokenLaunchCard } from "@/components/cards/TokenLaunchCard";
import { TokenSearchCard } from "@/components/cards/TokenSearchCard";
import { TradeRecapCard } from "@/components/cards/TradeRecapCard";

const CARDS: Record<string, ComponentType<never>> = {
  BlinkSwapCard: BlinkSwapCard as ComponentType<never>,
  ChartCard: ChartCard as ComponentType<never>,
  ConfidentialVaultCard: ConfidentialVaultCard as ComponentType<never>,
  NewsTweetCard: NewsTweetCard as ComponentType<never>,
  PoolScanCard: PoolScanCard as ComponentType<never>,
  RawBinDropCard: RawBinDropCard as ComponentType<never>,
  RwaBreakdownCard: RwaBreakdownCard as ComponentType<never>,
  ScoutLogCard: ScoutLogCard as ComponentType<never>,
  TokenDossierCard: TokenDossierCard as ComponentType<never>,
  TokenLaunchCard: TokenLaunchCard as ComponentType<never>,
  TokenSearchCard: TokenSearchCard as ComponentType<never>,
  TradeRecapCard: TradeRecapCard as ComponentType<never>,
};

export function isRenderableCard(type: string): boolean {
  return type in CARDS;
}

/** Visible text of the card: tags become spaces, `aria-hidden` and `sr-only` text is kept (screen readers read it). */
export function renderCardText(type: string, props: unknown): string {
  const component = CARDS[type];
  if (!component) throw new Error(`no renderer for ${type}`);
  const html = renderToStaticMarkup(createElement(component, props as never));
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
