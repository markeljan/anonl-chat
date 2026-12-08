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
