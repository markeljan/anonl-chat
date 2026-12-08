/**
 * How long a free-text chat turn may wait for the model before the server aborts the call and
 * answers on the deterministic path. Measured on anonl.fun on 2026-12-08: a plain-text model reply
 * finished in 9.1 s and a tool-card reply had its card at 4.4 s, so 15 s leaves headroom while the
 * whole response (deadline plus the deterministic data load) stays far inside the route's 60 s.
 */
export const GATEWAY_REPLY_DEADLINE_MS = 15_000;

/** Upper bound for the override: the deterministic answer still has to fit in `maxDuration`. */
const MAX_GATEWAY_REPLY_DEADLINE_MS = 30_000;

/** The deadline in force; `ANONL_GATEWAY_DEADLINE_MS` overrides it (tests use a few milliseconds). */
export function gatewayReplyDeadlineMs(env: Record<string, string | undefined> = process.env): number {
  const override = Number(env.ANONL_GATEWAY_DEADLINE_MS);
  return Number.isFinite(override) && override > 0
    ? Math.min(override, MAX_GATEWAY_REPLY_DEADLINE_MS)
    : GATEWAY_REPLY_DEADLINE_MS;
}
