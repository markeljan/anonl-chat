/**
 * A hedged model call: when the first call has sent nothing after `hedgeAfterMs`, a second,
 * identical call is started on the other provider, and the first of the two to send a chunk is the
 * one the turn commits to. The other is aborted at that moment.
 *
 * Why: on 2026-12-11 at 15:41 UTC, 7 of 21 plain questions sent to Google AI Studio got their
 * first chunk after 6.4 to 22.4 s (one attempt each, no failover), while Vertex answered 13 of 14 of
 * the same asks in 2.3 to 4.3 s. The evening before it was Vertex that stalled. The stall is per
 * send and per provider, so a second send on the other provider is independent of the first.
 *
 * Side effects: a tool runs only in the committed call. A call claims the turn at its first chunk
 * and again before each tool execution (`claim`), and only one claim ever succeeds, so a Blink is
 * never registered twice and a lookup budget is never charged twice.
 */

/**
 * Milliseconds of silence from the first call before the second is started. 2 s leaves the second
 * call 4 s of the 6 s reply deadline, enough for 11 of the 14 Vertex sends measured (2.5 s would
 * have left 3.5 s: 9 of 14). On a quiet evening 13 of 21 first chunks came before 2 s (no hedge).
 */
export const GATEWAY_HEDGE_AFTER_MS = 2_000;

/** The hedge delay in force; `ANONL_GATEWAY_HEDGE_MS` overrides it (tests use a few milliseconds, `0` turns hedging off). */
export function gatewayHedgeAfterMs(env: Record<string, string | undefined> = process.env): number | null {
  const raw = env.ANONL_GATEWAY_HEDGE_MS;
  if (raw === undefined || raw.trim() === "") return GATEWAY_HEDGE_AFTER_MS;
  const override = Number(raw);
  if (!Number.isFinite(override) || override < 0) return GATEWAY_HEDGE_AFTER_MS;
  return override === 0 ? null : override;
}

export type HedgeCallName = "primary" | "hedge";

/** What one of the two calls is handed. */
export interface HedgeCall {
  name: HedgeCallName;
  /** Aborted when the other call is committed to, or when `signal` of the race is. */
  signal: AbortSignal;
  /**
   * Commits the turn to this call if no call has been committed to yet. True when this call is
   * the committed one. Call it at the first chunk and before anything with a side effect.
   */
  claim: () => boolean;
}

export interface HedgedResult<T> {
  /** The committed call's reply; null when it had none, or no call was committed to. */
  reply: T | null;
  /** The call the turn was committed to, if any. */
  served: HedgeCallName | null;
  /** A second call was started. */
  hedged: boolean;
}

/**
 * Runs `start("primary")`, and `start("hedge")` too if the primary has claimed nothing after
 * `hedgeAfterMs` (null: never). Resolves with the committed call's reply. A primary that ends
 * without a reply before the hedge was started ends the race: a failed call is not retried.
 */
export function raceHedged<T>(options: {
  hedgeAfterMs: number | null;
  /** Aborts both calls (the reply deadline). */
  signal: AbortSignal;
  start: (call: HedgeCall) => Promise<T | null>;
}): Promise<HedgedResult<T>> {
  return new Promise((resolve) => {
    const controllers: Record<HedgeCallName, AbortController> = { primary: new AbortController(), hedge: new AbortController() };
    const settled: Record<HedgeCallName, boolean> = { primary: false, hedge: false };
    let served: HedgeCallName | null = null;
    let hedged = false;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const other = (name: HedgeCallName): HedgeCallName => (name === "primary" ? "hedge" : "primary");
    const finish = (reply: T | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ reply, served, hedged });
    };
    const claim = (name: HedgeCallName) => {
      if (served === null && !done && !options.signal.aborted) {
        served = name;
        clearTimeout(timer);
        controllers[other(name)].abort();
      }
      return served === name;
    };
    const run = (name: HedgeCallName) => {
      const call: HedgeCall = { name, signal: controllers[name].signal, claim: () => claim(name) };
      void Promise.resolve()
        .then(() => options.start(call))
        .catch(() => null)
        .then((reply) => {
          settled[name] = true;
          if (served === name) return finish(reply);
          if (served !== null) return; // The call that lost: its reply, if any, is not used.
          // A complete reply from a call that never claimed (no chunk was seen): it is the reply.
          if (reply !== null && claim(name)) return finish(reply);
          const otherRunning = name === "primary" ? hedged && !settled.hedge : !settled.primary;
          if (!otherRunning) finish(null);
        });
    };

    options.signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        controllers.primary.abort();
        controllers.hedge.abort();
      },
      { once: true },
    );

    run("primary");
    if (options.hedgeAfterMs !== null) {
      timer = setTimeout(() => {
        if (done || served !== null || settled.primary || options.signal.aborted) return;
        hedged = true;
        run("hedge");
      }, options.hedgeAfterMs);
    }
  });
}
