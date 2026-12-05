import type { Spec } from "@json-render/core";
import { isToolUIPart, type UIMessage } from "ai";
import { TokenDossierCardPropsSchema, type TokenDossierCardProps } from "./token-dossier-card";

/**
 * A model emits display specs. Only the dossier tool's completed output or the server's
 * `data-token-dossier` part in this turn can attest to a token's figures, flags and freshness,
 * so any TokenDossierCard element is replaced by that evidence (same requested mint first,
 * else the latest dossier) or, without evidence, by an "unavailable" stub with no data.
 */
export function groundTokenDossierSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  // The server sends `data-token-dossier` for the mint the user typed (route.ts binds it), so
  // when one is present it outranks any tool output, which carries whatever mint the model chose.
  // `data-token-dossier-mint` is the mint the user typed; with it, only dossiers for that mint count.
  let expectedMint: string | null = null;
  const serverDossiers: TokenDossierCardProps[] = [];
  const toolDossiers: TokenDossierCardProps[] = [];
  for (const part of parts) {
    let evidence: unknown;
    let fromServer = false;
    if (part.type === "data-token-dossier-mint" && typeof part.data === "string") expectedMint = part.data;
    if (part.type === "data-token-dossier") {
      evidence = part.data;
      fromServer = true;
    }
    if (isToolUIPart(part) && part.state === "output-available") {
      const result = part.output;
      if (result && typeof result === "object" && "cardType" in result &&
          result.cardType === "TokenDossierCard" && "props" in result) evidence = result.props;
    }
    if (!evidence) continue;
    const parsed = TokenDossierCardPropsSchema.safeParse(evidence);
    if (parsed.success) (fromServer ? serverDossiers : toolDossiers).push(parsed.data);
  }
  const bound = (list: TokenDossierCardProps[]) => (expectedMint ? list.filter((d) => d.requestedMint === expectedMint) : list);
  const dossiers = bound(serverDossiers).length > 0 ? bound(serverDossiers) : bound(toolDossiers);

  let changed = false;
  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type !== "TokenDossierCard") continue;
    changed = true;
    const props = (element.props ?? {}) as { requestedMint?: unknown; mint?: unknown };
    const verified =
      dossiers.findLast((d) => d.requestedMint === props.requestedMint || d.requestedMint === props.mint) ?? dossiers.at(-1);
    elements[key] = verified
      ? { type: "TokenDossierCard", props: verified, children: [] }
      : { type: "CardStack", props: {
          title: "Token dossier unavailable",
          subtitle: "No dossier result from CoinGecko in this reply",
        }, children: [] };
  }
  return changed ? { ...spec, elements } : spec;
}
