/**
 * How long a free-text chat turn may wait for the model before the server aborts the call and
 * answers on the deterministic path. The reply is held until the model has finished, so this is
 * the longest a visitor waits for the first word.
 *
 * Measured on anonl.fun: a tool-card reply had its card at 4.4 s and, in production walk 4, a pool
 * question came back from the model in 1.6 s. Four more asks sent on 2026-12-08 each took 15.0 to
 * 15.9 s: three were cut off at the old 15 s deadline and answered deterministically anyway. 6 s
 * keeps the replies the model gives promptly and bounds the rest: the chat route starts the
 * deterministic data load 1.5 s before the deadline, so the worst case measured locally is 6.0 s.
 * The cost: a plain-text model answer that needs longer than 6 s (9.1 s and 15.0 s were both
 * measured) is replaced by the deterministic reply.
 */
export const GATEWAY_REPLY_DEADLINE_MS = 6_000;

/** Upper bound for the override: the deterministic answer still has to fit in `maxDuration`. */
const MAX_GATEWAY_REPLY_DEADLINE_MS = 30_000;

/** The deadline in force; `ANONL_GATEWAY_DEADLINE_MS` overrides it (tests use a few milliseconds). */
export function gatewayReplyDeadlineMs(env: Record<string, string | undefined> = process.env): number {
  const override = Number(env.ANONL_GATEWAY_DEADLINE_MS);
  return Number.isFinite(override) && override > 0
    ? Math.min(override, MAX_GATEWAY_REPLY_DEADLINE_MS)
    : GATEWAY_REPLY_DEADLINE_MS;
}
