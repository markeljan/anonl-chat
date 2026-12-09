/**
 * Text for the chat error banner. `useChat` puts the raw response body in `error.message`, so a
 * 429 from /api/chat would otherwise show `{"error":"rate_limited","retryAfterSeconds":3}`.
 * Never echo a body the server did not write for people to read.
 */
const GENERIC = "The desk could not answer that one. Try again in a moment.";

export function chatErrorText(message: string | undefined): string {
  const raw = (message ?? "").trim();
  if (!raw) return GENERIC;
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return "Connection problem. Check your network and try again.";
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return GENERIC;
  }
  if (body && typeof body === "object" && (body as { error?: unknown }).error === "rate_limited") {
    const seconds = Number((body as { retryAfterSeconds?: unknown }).retryAfterSeconds);
    return Number.isFinite(seconds) && seconds > 0
      ? `Too many messages in a minute. Try again in ${Math.ceil(seconds)} s.`
      : "Too many messages in a minute. Try again shortly.";
  }
  return GENERIC;
}
