import type { Spec } from "@json-render/core";
import type { UIMessage } from "ai";
import { isCardType } from "./catalog";

/**
 * Free text a model writes on the gateway path (prose outside the spec fence, CardStack headings,
 * the CardStack inspect button label, an unknown element's type) has no server evidence. Cards
 * carry figures; model text must not. These helpers apply only to messages the route marks
 * `data-chat-source: "gateway"`; deterministic replies and seeded cards are never touched.
 */

export const FIGURE_PLACEHOLDER = "[figure removed]";
export const LIVE_PLACEHOLDER = "[unverified]";
export const GATEWAY_PROSE_NOTE =
  "Figures and “live” claims in AI-written text are removed. Only cards show server data.";

/** Fixed label for an inspect button whose model-written label held a figure (the schema checks the mint). */
export const GATEWAY_INSPECT_LABEL = "Open token dossier";

/**
 * A number with an optional sign, currency, multiplier, percent or unit. Not inside a word, mint,
 * path or id (`So111…`, `v2`, `Token-2022`, `/chart`), and not a timeframe such as `7d` or `24h`.
 */
const FIGURE_RE =
  /(?<![\p{L}\p{N}_./\-])(?:[+\-−±~≈]\s?)?(?:[$€£¥]\s?)?\d(?:[\d,]*\d)?(?:\.\d+)?(?:\s?(?:%|percent\b|pct\b|bps\b|basis points\b|x(?![\p{L}\p{N}])|[kmb](?![\p{L}\p{N}])|thousand\b|million\b|billion\b|trillion\b))?(?:\s?(?:usd[ct]?|sol|dollars?|bucks)\b)?(?![\p{L}\p{N}])/giu;

/** A bare count (`3 pools`) or a year (`2026`) is not a market figure. */
function isPlainCountOrYear(match: string): boolean {
  if (!/^\d+$/.test(match)) return false;
  return match.length <= 2 || /^(19|20)\d\d$/.test(match);
}

const LIVE_RE =
  /\b(?:live|real[- ]?time|up[- ]to[- ]the[- ](?:minute|second)|right now|as of now|at the moment|streaming now)\b/gi;

/** Replace unsourced figures and "live" claims. Returns the same string when nothing matched. */
export function neutraliseGatewayText(text: string): string {
  return text
    .replace(FIGURE_RE, (match) => (isPlainCountOrYear(match) ? match : FIGURE_PLACEHOLDER))
    .replace(LIVE_RE, LIVE_PLACEHOLDER);
}

/** True when the text calls something live, real-time or "right now". */
export function containsLiveClaim(text: string): boolean {
  return text.replace(LIVE_RE, "") !== text;
}

export function containsUnsourcedFigure(text: string): boolean {
  return neutraliseGatewayText(text) !== text;
}

export function isGatewayMessage(parts: UIMessage["parts"]): boolean {
  return parts.some(
    (part) => part.type === "data-chat-source" && (part as { data?: unknown }).data === "gateway",
  );
}

type Props = Record<string, unknown>;

/**
 * Model-written layout text on a gateway message. A CardStack keeps its `title` and `subtitle`
 * only when they carry no figure or "live" claim; an inspect button label with one gets a fixed label.
 * An element of a type outside the catalog would print its type and raw props: it becomes an
 * empty stack. Run before the card grounding helpers, so their server stubs are untouched.
 */
export function groundGatewayLayoutSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  if (!isGatewayMessage(parts)) return spec;
  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type === "CardStack") {
      const props = { ...((element.props ?? {}) as Props) };
      let touched = false;
      for (const field of ["title", "subtitle"] as const) {
        if (typeof props[field] === "string" && containsUnsourcedFigure(props[field])) {
          delete props[field];
          touched = true;
        }
      }
      const inspect = props.inspectAction as { mint?: unknown; label?: unknown } | undefined;
      if (inspect && typeof inspect === "object" && typeof inspect.label === "string" && containsUnsourcedFigure(inspect.label)) {
        props.inspectAction = { ...inspect, label: GATEWAY_INSPECT_LABEL };
        touched = true;
      }
      if (touched) {
        elements[key] = { ...element, props };
        changed = true;
      }
      continue;
    }
    if (!isCardType(element.type)) {
      elements[key] = { type: "CardStack", props: {}, children: element.children ?? [] };
      changed = true;
    }
  }
  return changed ? { ...spec, elements } : spec;
}
