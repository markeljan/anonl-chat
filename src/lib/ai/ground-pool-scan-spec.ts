import type { Spec } from "@json-render/core";
import { isToolUIPart, type UIMessage } from "ai";
import { PoolScanCardPropsSchema, type PoolScanCardProps } from "./pool-scan-card";

/**
 * A model emits display specs. Only the scan tool's completed output or the server's
 * `data-pool-scan` part in this turn can attest to rows, tags and freshness, so any
 * PoolScanCard element is replaced by that evidence (same mode first, else the latest
 * scan) or, without evidence, by an "unavailable" stub with no rows.
 */
export function groundPoolScanSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  const scans: PoolScanCardProps[] = [];
  for (const part of parts) {
    let evidence: unknown;
    if (part.type === "data-pool-scan") evidence = part.data;
    if (isToolUIPart(part) && part.state === "output-available") {
      const result = part.output;
      if (result && typeof result === "object" && "cardType" in result &&
          result.cardType === "PoolScanCard" && "props" in result) evidence = result.props;
    }
    if (!evidence) continue;
    const parsed = PoolScanCardPropsSchema.safeParse(evidence);
    if (parsed.success) scans.push(parsed.data);
  }

  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type !== "PoolScanCard") continue;
    changed = true;
    const mode = (element.props ?? {}).mode;
    const verified = scans.findLast((scan) => scan.mode === mode) ?? scans.at(-1);
    elements[key] = verified
      ? { type: "PoolScanCard", props: verified, children: [] }
      : { type: "CardStack", props: {
          title: "Pool scan unavailable",
          subtitle: "No scan result from CoinGecko in this reply",
        }, children: [] };
  }
  return changed ? { ...spec, elements } : spec;
}
