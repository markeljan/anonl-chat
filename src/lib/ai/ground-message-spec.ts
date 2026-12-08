import { applySpecPatch, nestedToFlat, SPEC_DATA_PART_TYPE, type Spec } from "@json-render/core";
import type { UIMessage } from "ai";
import { isCardType, type AnyCardPayload } from "./catalog";
import { groundBlinkSpec } from "./ground-blink-spec";
import { groundGatewayLayoutSpec } from "./ground-gateway-text";
import { groundPoolScanSpec } from "./ground-pool-scan-spec";
import { groundScoutLogSpec } from "./ground-scout-log-spec";
import { groundTokenDossierSpec } from "./ground-token-dossier-spec";
import { groundTokenSearchSpec } from "./ground-token-search-spec";
import { groundToolCardSpec } from "./ground-tool-card-spec";

/**
 * Every grounding step a message's spec goes through before it is rendered: a card keeps only
 * props the server attested in the same message, and becomes an "unavailable" stub without them.
 * The page renders this spec; the chat route uses it to know which cards a reply really shows.
 */
export function groundMessageSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  // Model-written headings first, so the server stubs added below are kept as written.
  const layout = groundGatewayLayoutSpec(spec, parts);
  return groundToolCardSpec(
    groundTokenSearchSpec(
      groundScoutLogSpec(
        groundTokenDossierSpec(groundPoolScanSpec(groundBlinkSpec(layout, parts), parts), parts),
        parts,
      ),
      parts,
    ),
    parts,
  );
}

/** The spec a message's data parts add up to (as `useJsonRenderMessage` builds it), or null. */
function specFromParts(parts: UIMessage["parts"]): Spec | null {
  const spec: Spec = { root: "", elements: {} };
  let hasSpec = false;
  for (const part of parts) {
    if (part.type !== SPEC_DATA_PART_TYPE) continue;
    const data = (part as { data?: { type?: unknown; patch?: unknown; spec?: unknown } }).data;
    if (!data || typeof data !== "object") continue;
    if (data.type === "patch" && data.patch && typeof data.patch === "object") {
      applySpecPatch(spec, structuredClone(data.patch) as never);
      hasSpec = true;
    } else if (data.type === "flat" && data.spec && typeof data.spec === "object") {
      Object.assign(spec, structuredClone(data.spec));
      hasSpec = true;
    } else if (data.type === "nested" && data.spec && typeof data.spec === "object") {
      Object.assign(spec, nestedToFlat(structuredClone(data.spec) as never));
      hasSpec = true;
    }
  }
  return hasSpec ? spec : null;
}

/** The data cards a message renders after grounding, in spec order. Stubs and stacks are not cards. */
export function renderedCards(parts: UIMessage["parts"]): AnyCardPayload[] {
  const spec = specFromParts(parts);
  if (!spec?.root) return [];
  const grounded = groundMessageSpec(spec, parts);
  const cards: AnyCardPayload[] = [];
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const element = grounded.elements[key];
    if (!element) return;
    if (element.type !== "CardStack" && isCardType(element.type)) {
      cards.push({ type: element.type, props: element.props } as AnyCardPayload);
    }
    for (const child of element.children ?? []) visit(child);
  };
  visit(grounded.root);
  return cards;
}
