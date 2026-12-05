import type { UIMessageChunk } from "ai";
import { SPEC_DATA_PART_TYPE } from "@json-render/core";
import type { ChatIntentKind } from "./intent";

export function isMarketIntent(kind: ChatIntentKind) {
  return kind === "chart" || kind === "swap" || kind === "scan" || kind === "token";
}

function isMarketCardType(value: unknown) {
  return value === "BlinkSwapCard" || value === "ChartCard" || value === "PoolScanCard" || value === "TokenDossierCard";
}

function containsMarketCard(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if ("type" in value && isMarketCardType(value.type)) return true;
  if ("cardType" in value && isMarketCardType(value.cardType)) return true;
  // json-render may emit a complete spec, nested elements, or a type patch.
  if ("path" in value && typeof value.path === "string" && value.path.endsWith("/type") &&
      "value" in value && isMarketCardType(value.value)) return true;
  return Object.values(value).some(containsMarketCard);
}

/**
 * Explicit chart/swap/scan/token requests use cards for financial values. Other requests
 * stream verbatim. If a market card appears unexpectedly, the renderer hides
 * the accompanying prose as soon as that card or its tool result arrives.
 */
export function guardGatewayNarrative<T extends UIMessageChunk>(kind: ChatIntentKind) {
  const requestedMarket = isMarketIntent(kind);
  let incidentalMarket = false;
  type Output = T | { type: "data-gateway-market"; data: true };
  return new TransformStream<T, Output>({
    transform(chunk, controller) {
      if (requestedMarket && (chunk.type === "text-start" || chunk.type === "text-delta" || chunk.type === "text-end")) return;
      if (!requestedMarket && !incidentalMarket && (
        (chunk.type === "tool-output-available" && containsMarketCard(chunk.output)) ||
        (chunk.type === SPEC_DATA_PART_TYPE && containsMarketCard(chunk.data))
      )) {
        incidentalMarket = true;
        controller.enqueue({ type: "data-gateway-market", data: true });
      }
      controller.enqueue(chunk);
    },
  });
}
