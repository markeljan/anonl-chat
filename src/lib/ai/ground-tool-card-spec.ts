import type { Spec } from "@json-render/core";
import { isToolUIPart, type UIMessage } from "ai";
import { GEN_UI_CARD_SCHEMAS } from "@/contracts/cards";

/**
 * Server data part carrying a tool-backed card's props on the deterministic path (route.ts
 * `fallbackCardChunks`). On the model path the completed tool call is the evidence.
 */
export const CARD_EVIDENCE_PART_TYPE = "data-card-evidence";

/** Cards whose props only a server tool (`createAnOnLTools`) or the deterministic agent builds. */
export const GROUNDED_TOOL_CARD_TYPES = [
  "ChartCard",
  "TradeRecapCard",
  "NewsTweetCard",
  "RwaBreakdownCard",
  "ConfidentialVaultCard",
  "RawBinDropCard",
  "TokenLaunchCard",
] as const;
export type GroundedToolCardType = (typeof GROUNDED_TOOL_CARD_TYPES)[number];

export interface CardEvidence {
  cardType: GroundedToolCardType;
  props: unknown;
}

export function isGroundedToolCardType(type: unknown): type is GroundedToolCardType {
  return typeof type === "string" && (GROUNDED_TOOL_CARD_TYPES as readonly string[]).includes(type);
}

const STUBS: Record<GroundedToolCardType, { title: string; subtitle: string }> = {
  ChartCard: { title: "Chart unavailable", subtitle: "No chart data from the server for this coin in this reply" },
  TradeRecapCard: { title: "Trade recap unavailable", subtitle: "No recap from the server in this reply" },
  NewsTweetCard: { title: "Alpha item unavailable", subtitle: "No alpha item from the server in this reply" },
  RwaBreakdownCard: { title: "RWA breakdown unavailable", subtitle: "No RWA data from the server for this asset in this reply" },
  ConfidentialVaultCard: { title: "Vault state unavailable", subtitle: "No vault state from the server in this reply" },
  RawBinDropCard: { title: "Raw Bin drop unavailable", subtitle: "No Raw Bin drop from the server in this reply" },
  TokenLaunchCard: { title: "Launch preview unavailable", subtitle: "No launch preview from the server in this reply" },
};

type Props = Record<string, unknown>;
const upper = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : undefined);

/**
 * Whether a model-written element names the same subject as a server card: the same coin, asset,
 * drop, launch or transaction. Never another coin's chart under this coin's heading.
 */
function sameSubject(type: GroundedToolCardType, model: Props, server: Props): boolean {
  switch (type) {
    case "ChartCard": {
      // A mint the model wrote must be the server's own mint for that coin.
      if (typeof model.solanaMint === "string" && model.solanaMint && model.solanaMint !== server.solanaMint) return false;
      if (typeof model.coinId === "string" && model.coinId) return model.coinId === server.coinId;
      return upper(model.symbol) !== undefined && upper(model.symbol) === upper(server.symbol);
    }
    case "TradeRecapCard":
      return model.txSignature === server.txSignature;
    case "NewsTweetCard":
      return model.itemId === server.itemId;
    case "RwaBreakdownCard":
      return (model.assetId ?? "circle-internet-group") === server.assetId;
    case "ConfidentialVaultCard":
      return model.mint === server.mint;
    case "RawBinDropCard":
      return model.submissionId === server.submissionId;
    case "TokenLaunchCard":
      return model.launchId === server.launchId || (upper(model.symbol) !== undefined && upper(model.symbol) === upper(server.symbol));
  }
}

/** Server evidence in this message: completed tool outputs and `data-card-evidence` parts. */
export function collectCardEvidence(parts: UIMessage["parts"]): Array<{ cardType: GroundedToolCardType; props: Props }> {
  const found: Array<{ cardType: GroundedToolCardType; props: Props }> = [];
  for (const part of parts) {
    let candidate: unknown;
    if (part.type === CARD_EVIDENCE_PART_TYPE) candidate = part.data;
    if (isToolUIPart(part) && part.state === "output-available") candidate = part.output;
    if (!candidate || typeof candidate !== "object") continue;
    const { cardType, props } = candidate as { cardType?: unknown; props?: unknown };
    if (!isGroundedToolCardType(cardType)) continue;
    const parsed = GEN_UI_CARD_SCHEMAS[cardType].safeParse(props);
    if (parsed.success) found.push({ cardType, props: parsed.data as Props });
  }
  return found;
}

/**
 * A model emits display specs. Only a completed server tool call or the server's
 * `data-card-evidence` part in this turn can attest to a tool-backed card's figures, freshness
 * marker (the chart's LIVE badge comes from its `attribution`) and CoinGecko credit. Each such
 * element is replaced by the server props for the same subject, or, without them, by an
 * "unavailable" stub with no figures. Model-written props are never rendered.
 */
export function groundToolCardSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  let evidence: ReturnType<typeof collectCardEvidence> | null = null;
  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (!isGroundedToolCardType(element.type)) continue;
    const type = element.type;
    evidence ??= collectCardEvidence(parts);
    changed = true;
    const model = (element.props ?? {}) as Props;
    const verified = evidence.findLast((e) => e.cardType === type && sameSubject(type, model, e.props));
    // Discard model event bindings as well as its figures.
    elements[key] = verified
      ? { type, props: verified.props, children: [] }
      : { type: "CardStack", props: STUBS[type], children: [] };
  }
  return changed ? { ...spec, elements } : spec;
}
