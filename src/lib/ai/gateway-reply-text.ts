import { readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import type { AnyCardPayload } from "./catalog";
import { renderedCards } from "./ground-message-spec";
import { FIGURE_PLACEHOLDER, LIVE_PLACEHOLDER, neutraliseGatewayText } from "./ground-gateway-text";

/**
 * What a visitor reads of a finished gateway reply, and the server's own words for when that is
 * nothing. The text guard removes ungrounded figures on the page and drops model prose for market
 * requests in the stream, so a reply can reach the page as a card with no words. These helpers
 * work on the complete chunk list the route holds before it writes anything.
 */

/** Marks every text part of a gateway message as written by the server, not the model. */
export const SERVER_TEXT_PART_TYPE = "data-server-text";

/**
 * Marks the text of a gateway message as the model's own sentences about a chart, each one checked
 * by the server against the chart's figures (`groundedModelRead`) and followed by the server's own
 * notes. The page shows it as written, like server text.
 */
export const GROUNDED_TEXT_PART_TYPE = "data-grounded-text";

/** Fewer words than this after the guard's placeholders are taken out is filler, not an answer. */
const MIN_PROSE_WORDS = 3;

/** True when the text the page would show is empty or only "[figure removed]" / "[unverified]" filler. */
export function isFillerOnlyProse(text: string): boolean {
  const shown = neutraliseGatewayText(text).replaceAll(FIGURE_PLACEHOLDER, " ").replaceAll(LIVE_PLACEHOLDER, " ");
  return (shown.match(/\p{L}{2,}/gu) ?? []).length < MIN_PROSE_WORDS;
}

/** The model's prose in a reply, and whether the page hides it (a market card arrived unasked). */
export function gatewayReplyProse(chunks: readonly UIMessageChunk[]): { text: string; hidden: boolean } {
  let text = "";
  let hidden = false;
  for (const chunk of chunks) {
    if (chunk.type === "text-delta") text += chunk.delta;
    if ((chunk.type as string) === "data-gateway-market") hidden = true;
  }
  return { text: text.trim(), hidden };
}

/**
 * The cards the page renders for a finished reply: the reply is read back into a message and its
 * spec grounded exactly as the page grounds it, so a card the page would stub is not counted.
 */
export async function gatewayReplyCards(chunks: readonly UIMessageChunk[]): Promise<AnyCardPayload[]> {
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let parts: UIMessage["parts"] = [];
  for await (const message of readUIMessageStream({ stream })) parts = message.parts;
  return renderedCards(parts);
}

/** Props that say what a card is about, or carry a value the summary text repeats. */
const IDENTITY_FIELDS = [
  "symbol",
  "inputSymbol",
  "outputSymbol",
  "coinId",
  "assetId",
  "requestedMint",
  "timeframe",
  "suggestedAmount",
  "estimatedOutUi",
  "dataFreshness",
] as const;

function sameSubject(a: AnyCardPayload, b: AnyCardPayload): boolean {
  if (a.type !== b.type) return false;
  const left = a.props as unknown as Record<string, unknown>;
  const right = b.props as unknown as Record<string, unknown>;
  return IDENTITY_FIELDS.every(
    (field) => left[field] === undefined || right[field] === undefined || left[field] === right[field],
  );
}

/**
 * Whether the deterministic answer's text describes the cards a reply shows: every card it was
 * written for is shown for the same subject, and nothing of another kind is shown beside them.
 */
export function cardsAgree(writtenFor: readonly AnyCardPayload[], shown: readonly AnyCardPayload[]): boolean {
  return (
    writtenFor.every((card) => shown.some((other) => sameSubject(card, other))) &&
    shown.every((card) => writtenFor.some((other) => other.type === card.type))
  );
}

function withTextPart<T extends UIMessageChunk>(chunks: readonly T[], text: string, extra: UIMessageChunk[] = []): T[] {
  const id = `anonl-txt-${Date.now().toString(36)}`;
  const added = [
    ...extra,
    { type: "text-start", id },
    { type: "text-delta", id, delta: text },
    { type: "text-end", id },
  ] as unknown as T[];
  // Inside the last step, before it closes; a reply always ends with `finish`.
  let at = chunks.findLastIndex((chunk) => chunk.type === "finish-step");
  if (at === -1) at = chunks.findLastIndex((chunk) => chunk.type === "finish");
  if (at === -1) at = chunks.length;
  return [...chunks.slice(0, at), ...added, ...chunks.slice(at)];
}

/** The reply with the model's text taken out and the server's text, marked as such, in its place. */
export function withServerText<T extends UIMessageChunk>(chunks: readonly T[], text: string): T[] {
  const withoutModelText = chunks.filter(
    (chunk) => chunk.type !== "text-start" && chunk.type !== "text-delta" && chunk.type !== "text-end",
  );
  return withTextPart(withoutModelText, text, [{ type: SERVER_TEXT_PART_TYPE, data: true } as unknown as UIMessageChunk]);
}

/** The reply with the model's raw text taken out and its server-checked sentences, marked as such, in its place. */
export function withGroundedText<T extends UIMessageChunk>(chunks: readonly T[], text: string): T[] {
  const withoutModelText = chunks.filter(
    (chunk) => chunk.type !== "text-start" && chunk.type !== "text-delta" && chunk.type !== "text-end",
  );
  return withTextPart(withoutModelText, text, [{ type: GROUNDED_TEXT_PART_TYPE, data: true } as unknown as UIMessageChunk]);
}

/** The reply with one more text part after the model's own prose. */
export function withAppendedText<T extends UIMessageChunk>(chunks: readonly T[], text: string): T[] {
  return withTextPart(chunks, text);
}
