import { describe, expect, test } from "bun:test";
import { GATEWAY_HEDGE_AFTER_MS, gatewayHedgeAfterMs, raceHedged, type HedgeCall } from "./gateway-hedge";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Resolves with `value` after `ms`, or with null as soon as `signal` aborts (as an aborted model call does). */
const after = <T,>(ms: number, value: T, signal: AbortSignal) =>
  new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(value), ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(null); }, { once: true });
  });

describe("gatewayHedgeAfterMs", () => {
  test("2 s by default; the override is in milliseconds, 0 turns hedging off, junk is ignored", () => {
    expect(GATEWAY_HEDGE_AFTER_MS).toBe(2_000);
    expect(gatewayHedgeAfterMs({})).toBe(2_000);
    expect(gatewayHedgeAfterMs({ ANONL_GATEWAY_HEDGE_MS: "15" })).toBe(15);
    expect(gatewayHedgeAfterMs({ ANONL_GATEWAY_HEDGE_MS: "0" })).toBeNull();
    expect(gatewayHedgeAfterMs({ ANONL_GATEWAY_HEDGE_MS: "" })).toBe(2_000);
    expect(gatewayHedgeAfterMs({ ANONL_GATEWAY_HEDGE_MS: "-5" })).toBe(2_000);
    expect(gatewayHedgeAfterMs({ ANONL_GATEWAY_HEDGE_MS: "soon" })).toBe(2_000);
  });
});

describe("raceHedged", () => {
  test("a first call that sends a chunk before the delay is the only call", async () => {
    const started: string[] = [];
    const result = await raceHedged<string>({
      hedgeAfterMs: 30,
      signal: new AbortController().signal,
      start: async (call) => {
        started.push(call.name);
        await wait(5);
        expect(call.claim()).toBe(true);
        await wait(50); // Still writing after the delay: no second call, it has claimed the turn.
        return "primary reply";
      },
    });
    expect(result).toEqual({ reply: "primary reply", served: "primary", hedged: false });
    expect(started).toEqual(["primary"]);
  });

  test("a silent first call gets a second one; the second answers and the first is aborted", async () => {
    const signals: Record<string, AbortSignal> = {};
    const result = await raceHedged<string>({
      hedgeAfterMs: 10,
      signal: new AbortController().signal,
      start: async (call) => {
        signals[call.name] = call.signal;
        if (call.name === "primary") return after(5_000, "late primary", call.signal);
        await wait(5);
        expect(call.claim()).toBe(true);
        return "hedge reply";
      },
    });
    expect(result).toEqual({ reply: "hedge reply", served: "hedge", hedged: true });
    expect(signals.primary.aborted).toBe(true);
    expect(signals.hedge.aborted).toBe(false);
  });

  test("the first call wins if its chunk comes first after the second was started; the second is aborted", async () => {
    const signals: Record<string, AbortSignal> = {};
    const result = await raceHedged<string>({
      hedgeAfterMs: 10,
      signal: new AbortController().signal,
      start: async (call) => {
        signals[call.name] = call.signal;
        if (call.name === "hedge") return after(5_000, "late hedge", call.signal);
        await wait(30);
        expect(call.claim()).toBe(true);
        return "primary reply";
      },
    });
    expect(result).toEqual({ reply: "primary reply", served: "primary", hedged: true });
    expect(signals.hedge.aborted).toBe(true);
  });

  test("only one call ever holds the claim: the other's side effects never run", async () => {
    const ran: string[] = [];
    const claims: Record<string, HedgeCall["claim"]> = {};
    const result = await raceHedged<string>({
      hedgeAfterMs: 5,
      signal: new AbortController().signal,
      start: async (call) => {
        claims[call.name] = call.claim;
        // Both calls reach their tool at the same moment.
        await wait(call.name === "primary" ? 60 : 10);
        if (call.claim()) ran.push(call.name);
        await wait(5);
        return call.claim() ? `${call.name} reply` : null;
      },
    });
    expect(ran).toEqual(["hedge"]);
    expect(result).toEqual({ reply: "hedge reply", served: "hedge", hedged: true });
    // The claim does not change hands afterwards.
    expect(claims.primary()).toBe(false);
    expect(claims.hedge()).toBe(true);
  });

  test("a committed call that ends without a reply is the result: the aborted one is not waited for", async () => {
    const result = await raceHedged<string>({
      hedgeAfterMs: 5,
      signal: new AbortController().signal,
      start: async (call) => {
        if (call.name === "primary") return after(5_000, "late primary", call.signal);
        call.claim();
        return null;
      },
    });
    expect(result).toEqual({ reply: null, served: "hedge", hedged: true });
  });

  test("a first call that fails before the delay ends the race: a failed call is not retried", async () => {
    const started: string[] = [];
    const result = await raceHedged<string>({
      hedgeAfterMs: 40,
      signal: new AbortController().signal,
      start: async (call) => {
        started.push(call.name);
        throw new Error("gateway refused");
      },
    });
    expect(result).toEqual({ reply: null, served: null, hedged: false });
    await wait(60);
    expect(started).toEqual(["primary"]);
  });

  test("a second call that fails leaves the first running, and the first can still answer", async () => {
    const result = await raceHedged<string>({
      hedgeAfterMs: 5,
      signal: new AbortController().signal,
      start: async (call) => {
        if (call.name === "hedge") return null;
        await wait(40);
        call.claim();
        return "primary reply";
      },
    });
    expect(result).toEqual({ reply: "primary reply", served: "primary", hedged: true });
  });

  test("both calls without a reply: no reply, nobody served", async () => {
    const result = await raceHedged<string>({
      hedgeAfterMs: 5,
      signal: new AbortController().signal,
      start: async (call) => {
        await wait(call.name === "primary" ? 30 : 5);
        return null;
      },
    });
    expect(result).toEqual({ reply: null, served: null, hedged: true });
  });

  test("the deadline aborts both calls, and no claim succeeds after it", async () => {
    const deadline = new AbortController();
    const calls: HedgeCall[] = [];
    const race = raceHedged<string>({
      hedgeAfterMs: 5,
      signal: deadline.signal,
      start: (call) => {
        calls.push(call);
        return after(5_000, "never", call.signal);
      },
    });
    await wait(20);
    expect(calls.map((call) => call.name)).toEqual(["primary", "hedge"]);
    deadline.abort();
    expect(calls.every((call) => call.signal.aborted)).toBe(true);
    expect(calls.map((call) => call.claim())).toEqual([false, false]);
    expect(await race).toEqual({ reply: null, served: null, hedged: true });
  });

  test("with hedging off a silent first call stays alone", async () => {
    const started: string[] = [];
    const result = await raceHedged<string>({
      hedgeAfterMs: null,
      signal: new AbortController().signal,
      start: async (call) => {
        started.push(call.name);
        await wait(30);
        return "primary reply";
      },
    });
    expect(result).toEqual({ reply: "primary reply", served: "primary", hedged: false });
    expect(started).toEqual(["primary"]);
  });
});
