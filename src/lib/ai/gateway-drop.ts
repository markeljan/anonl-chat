/**
 * Why a model reply was replaced by the deterministic answer, and the one server log line that
 * says so. The line carries the stage and timings only: never prompt text, user text, header or
 * token values, so production can tell a slow model from a failing one without leaking anything.
 */

/**
 * - `deadline`: the reply deadline passed before the model's reply was complete.
 * - `thrown`: starting or reading the model call threw (credentials, gateway refusal, network).
 * - `stream_error`: the model stream carried an `error` chunk.
 * - `no_finish`: the stream closed without a `finish` chunk (nothing to show, or cut short).
 * - `unverified`: the reply finished, but the grounding guards left no text the server can stand behind.
 */
export type GatewayDropStage = "deadline" | "stream_error" | "unverified" | "no_finish" | "thrown";

/** What the route observed about one model reply. */
export interface GatewayReplyFacts {
  /** The deadline timer won the race against the reply. */
  deadlineHit: boolean;
  /** The model call rejected. */
  threw: boolean;
  /** An `error` chunk was read from the model stream. */
  sawError: boolean;
  /** A `finish` chunk was read from the model stream. */
  sawFinish: boolean;
}

/**
 * The stage a dropped reply is logged under. The deadline is checked first: aborting the call at
 * the deadline makes the stream close or throw afterwards, and that is a consequence, not the cause.
 */
export function gatewayDropStage(facts: GatewayReplyFacts): GatewayDropStage {
  if (facts.deadlineHit) return "deadline";
  if (facts.threw) return "thrown";
  if (facts.sawError) return "stream_error";
  if (!facts.sawFinish) return "no_finish";
  return "unverified";
}

/** Milliseconds from the start of the model call to each first event; null when it never came. */
export interface GatewayReplyTiming {
  firstChunkMs: number | null;
  firstTextMs: number | null;
  finishMs: number | null;
  /** Tool calls the model made in this reply. */
  toolCalls: number;
  sawError: boolean;
  sawFinish: boolean;
}

/**
 * A pass-through for the model's chunk stream that records when the first chunk, the first text
 * and `finish` arrived. It reads chunk types only, never their text.
 */
export function gatewayTimingTap<T extends { type: string }>(
  startedAt: number,
  now: () => number = Date.now,
): { timing: GatewayReplyTiming; transform: TransformStream<T, T> } {
  const timing: GatewayReplyTiming = {
    firstChunkMs: null,
    firstTextMs: null,
    finishMs: null,
    toolCalls: 0,
    sawError: false,
    sawFinish: false,
  };
  const transform = new TransformStream<T, T>({
    transform(chunk, controller) {
      const elapsed = now() - startedAt;
      // `start` is written by the SDK before the model has answered: it says nothing about the model.
      if (timing.firstChunkMs === null && chunk.type !== "start") timing.firstChunkMs = elapsed;
      if (timing.firstTextMs === null && chunk.type === "text-delta") timing.firstTextMs = elapsed;
      if (chunk.type === "tool-input-available") timing.toolCalls += 1;
      if (chunk.type === "error") timing.sawError = true;
      if (chunk.type === "finish") {
        timing.sawFinish = true;
        timing.finishMs = elapsed;
      }
      controller.enqueue(chunk);
    },
  });
  return { timing, transform };
}

const ms = (value: number | null): string => (value === null ? "none" : String(Math.round(value)));

/** The log line for one model reply: fixed words and numbers only. */
export function gatewayReplyLogLine(
  outcome: GatewayDropStage | "answered",
  elapsedMs: number,
  timing: Pick<GatewayReplyTiming, "firstChunkMs" | "firstTextMs" | "finishMs" | "toolCalls">,
  /** Set when a second, hedged call was started: which of the two the timings are of. */
  hedge?: { hedged: boolean; served: "primary" | "hedge" | null },
): string {
  const head = outcome === "answered" ? "[ai.gateway] reply answered" : `[ai.gateway] reply dropped stage=${outcome}`;
  return `${head} elapsed_ms=${Math.round(elapsedMs)} first_chunk_ms=${ms(timing.firstChunkMs)} first_text_ms=${ms(timing.firstTextMs)} finish_ms=${ms(timing.finishMs)} tool_calls=${timing.toolCalls}${hedge?.hedged ? ` hedged=1 served=${hedge.served ?? "none"}` : ""}`;
}
