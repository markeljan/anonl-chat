import type { Spec } from "@json-render/core";
import { isToolUIPart, type UIMessage } from "ai";
import { BlinkSwapCardPropsSchema, type BlinkSwapCardProps } from "@/contracts/cards";

// A model emits display specs. Only a server data part or completed tool call
// can attest to the pair, input size and output from the actual quote response.
export function groundBlinkSpec(spec: Spec, parts: UIMessage["parts"]): Spec {
  const quotedCards = new Map<string, BlinkSwapCardProps>();
  for (const part of parts) {
    let evidence: unknown;
    if (part.type === "data-blink-quote") evidence = part.data;
    if (isToolUIPart(part) && part.state === "output-available") {
      const result = part.output;
      if (result && typeof result === "object" && "cardType" in result &&
          result.cardType === "BlinkSwapCard" && "props" in result) evidence = result.props;
    }
    if (!evidence) continue;
    const parsed = BlinkSwapCardPropsSchema.safeParse(evidence);
    if (parsed.success) quotedCards.set(parsed.data.cardId, parsed.data);
  }

  const elements = { ...spec.elements };
  for (const [key, element] of Object.entries(elements)) {
    if (element.type !== "BlinkSwapCard") continue;
    const props = element.props ?? {};
    const verified = quotedCards.get(String(props.cardId));
    if (verified) {
      elements[key] = { ...element, props: verified };
    } else {
      const output = props.estimatedOutUi;
      // Without a matching source, neither a quote nor a saved sample is
      // established. Keep the plain amount on legacy cards.
      if (typeof output !== "string" || output.includes(" · ")) {
        elements[key] = { ...element, props: { ...props, estimatedOutUi:
          typeof output === "string" ? output.split(" · ")[0] : "Unavailable",
        } };
      }
    }
  }
  return { ...spec, elements };
}
