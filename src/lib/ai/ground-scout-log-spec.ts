import type { Spec } from "@json-render/core";
import type { UIMessage } from "ai";
import { ScoutLogCardPropsSchema, type ScoutLogCardProps } from "./scout-log-card";

/**
 * A ScoutLogCard renders only from the server's `data-scout-log` part in this turn (there is no
 * model tool for it). Any other ScoutLogCard element, e.g. one a model wrote, becomes an
 * "unavailable" stub with no findings.
 */
export function groundScoutLogSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  const logs: ScoutLogCardProps[] = [];
  for (const part of parts) {
    if (part.type !== "data-scout-log") continue;
    const parsed = ScoutLogCardPropsSchema.safeParse(part.data);
    if (parsed.success) logs.push(parsed.data);
  }

  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type !== "ScoutLogCard") continue;
    changed = true;
    const mode = (element.props ?? {}).mode;
    const verified = logs.findLast((log) => log.mode === mode) ?? logs.at(-1);
    elements[key] = verified
      ? { type: "ScoutLogCard", props: verified, children: [] }
      : { type: "CardStack", props: { title: "Scout log unavailable", subtitle: "No scout result from the server in this reply" }, children: [] };
  }
  return changed ? { ...spec, elements } : spec;
}
