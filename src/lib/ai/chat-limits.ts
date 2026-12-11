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
 * A system prompt cut from 33,000 to 300 characters changed nothing measurable, so the prompt is
 * left as it was. The 2 silent sends were the provider route, not thinking: see GATEWAY_ROUTING.
 */
export const GATEWAY_REASONING = "none" as const;

/**
 * AI Gateway routing for every chat model call: Google AI Studio first, Vertex AI as the fallback,
 * and no session affinity. Keys are the gateway's own (`order` is in `GatewayProviderOptions`;
 * `sessionAffinity`, default true, is in the AI Gateway provider-options docs).
 *
 * Why: the gateway pinned this app's calls to Vertex (`routing.affinity.pinnedProvider: "vertex"`
 * in the response metadata), and Vertex sends nothing for 7 to 16 s on some asks, the same ones
 * every time. Measured against the gateway on 2026-12-10, model and prompt unchanged:
 * - pinned to Vertex, "can i short moodeng here": first chunk after 9.4, 9.4, 16.3, 10.8, 11.4 and
 *   6.8 s (6 of 6 past the 6 s deadline; 3 of 3 more on anonl.fun). Thinking tokens were the same
 *   as on the fast asks (190 to 460), so it is not the model thinking longer.
 * - the same ask on Google AI Studio: finished in 2.6, 2.7, 3.7, 3.1 and 3.9 s.
 * - `order: ["google"]` alone changed nothing: with affinity on, the pin wins and the call still
 *   goes to Vertex. That is also why `sort: "ttft"` did nothing in #188.
 * `only` would drop the Vertex fallback for a Google outage, so `order` it is.
 */
export const GATEWAY_ROUTING = { order: ["google", "vertex"], sessionAffinity: false } as const;

/**
 * Routing for the hedged second call (see gateway-hedge.ts): the same model on the other provider
 * first, so its wait is independent of the first call's.
 */
export const GATEWAY_HEDGE_ROUTING = { order: ["vertex", "google"], sessionAffinity: false } as const;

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
