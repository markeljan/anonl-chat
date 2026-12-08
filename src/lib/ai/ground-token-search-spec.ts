import type { Spec } from "@json-render/core";
import type { UIMessage } from "ai";
import { TokenSearchCardPropsSchema, type TokenSearchCardProps } from "./token-search-card";

/**
 * A TokenSearchCard renders only from the server's `data-token-search` part in this turn (there is
 * no model tool for it). Any other TokenSearchCard element, e.g. one a model wrote with invented
 * mints, becomes an "unavailable" stub with no candidates.
 */
export function groundTokenSearchSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  const searches: TokenSearchCardProps[] = [];
  for (const part of parts) {
    if (part.type !== "data-token-search") continue;
    const parsed = TokenSearchCardPropsSchema.safeParse(part.data);
    if (parsed.success) searches.push(parsed.data);
  }

  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type !== "TokenSearchCard") continue;
    changed = true;
    const query = (element.props ?? {}).query;
    const verified = searches.findLast((s) => s.query === query) ?? searches.at(-1);
    elements[key] = verified
      ? { type: "TokenSearchCard", props: verified, children: [] }
      : { type: "CardStack", props: { title: "Token search unavailable", subtitle: "No search result from the server in this reply" }, children: [] };
  }
  return changed ? { ...spec, elements } : spec;
}
