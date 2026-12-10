/**
 * Bounds on one `/api/chat` request. Shared by the route (which enforces them) and the page (which
 * trims before sending), so a long session is shortened by the client and never rejected.
 */

/** Messages accepted in one request; more is a 400. The page sends only the newest this many. */
export const MAX_CHAT_MESSAGES = 40;

/** Characters per text part of a user message; more is a 400. Assistant text is cut to this. */
export const MAX_CHAT_TEXT_CHARS = 4_000;

/** Newest messages forwarded to the model; older turns stay on the page only. */
export const MAX_MODEL_MESSAGES = 12;

/**
 * Output tokens per model step. A reply is 1-3 sentences plus one card spec; the card itself is
 * rendered from the tool output, so a spec cut short at this limit still shows its card.
 */
export const GATEWAY_MAX_OUTPUT_TOKENS = 2_000;

/**
 * The AI SDK reasoning effort for every chat model call: the least the model accepts. A reply is
 * 2 to 4 sentences or one tool call, and its figures come from the server.
 *
 * Gemini 4 Hydrogen thinks at `high` when no level is set and cannot think less than `low`; "none"
 * is served at that floor. Measured locally against the gateway on 2026-12-10:
 * - no setting, 7 plain questions: nothing for 5.2 to 15.2 s, then the whole answer within 1.3 s;
 *   6 of 7 finished after the 6 s reply deadline.
 * - "none", 16 sends of 8 plain questions: 14 finished in 2.0 to 5.7 s (median 3.2 s), 2 were
 *   still silent at 6 s. Each answer still carried 320 to 390 thinking tokens.
 * A system prompt cut from 33,000 to 300 characters and gateway `sort: "ttft"` each changed
 * nothing measurable, so the prompt and the routing are left as they were.
 */
export const GATEWAY_REASONING = "none" as const;

export const TOO_MANY_MESSAGES_ERROR = `Too many messages: send at most ${MAX_CHAT_MESSAGES} per request`;
export const MESSAGE_TOO_LONG_ERROR = `Message too long: at most ${MAX_CHAT_TEXT_CHARS.toLocaleString("en-US")} characters per text part`;

/** The newest `MAX_CHAT_MESSAGES` messages: what the page sends. */
export function trimChatHistory<T>(messages: readonly T[]): T[] {
  return messages.slice(-MAX_CHAT_MESSAGES);
}

/** The newest `MAX_MODEL_MESSAGES` messages, starting at a user turn: what the model reads. */
export function modelHistory<T extends { role: string }>(messages: readonly T[]): T[] {
  const recent = messages.slice(-MAX_MODEL_MESSAGES);
  const firstUser = recent.findIndex((message) => message.role === "user");
  return firstUser > 0 ? recent.slice(firstUser) : recent;
}
