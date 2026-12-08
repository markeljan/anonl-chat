import { describe, expect, test } from "bun:test";
import {
  clickAction, connectReducer, isRestoring, hasPrivySession, initialConnectState, queuedAction,
  type ConnectEvent, type ConnectState,
} from "./privy-loader";

function storage(entries: Record<string, unknown>): Pick<Storage, "getItem"> {
  return { getItem: (key) => (key in entries ? JSON.stringify(entries[key]) : null) };
}

function run(events: ConnectEvent[], start: ConnectState = initialConnectState) {
  return events.reduce(connectReducer, start);
}

describe("returning-visitor check (Privy 3.52.2 storage keys)", () => {
  test("a fresh browser has no session", () => {
    expect(hasPrivySession(storage({}), "")).toBe(false);
    expect(hasPrivySession(null, "")).toBe(false);
    expect(hasPrivySession(undefined)).toBe(false);
  });

  test("active user with a stored refresh token or access token is a returning visitor", () => {
    expect(hasPrivySession(storage({ "privy:active-user": "did:privy:abc", "privy:did:privy:abc:refresh_token": "r" }))).toBe(true);
    expect(hasPrivySession(storage({ "privy:active-user": "did:privy:abc", "privy:did:privy:abc:token": "t" }))).toBe(true);
  });

  test("legacy un-namespaced tokens count", () => {
    expect(hasPrivySession(storage({ "privy:refresh_token": "r" }))).toBe(true);
    expect(hasPrivySession(storage({ "privy:token": "t" }))).toBe(true);
  });

  test("an active user id alone, or another user's token, is not a session", () => {
    expect(hasPrivySession(storage({ "privy:active-user": "did:privy:abc" }))).toBe(false);
    expect(hasPrivySession(storage({ "privy:active-user": "did:privy:abc", "privy:did:privy:xyz:refresh_token": "r" }))).toBe(false);
  });

  test("unrelated Privy keys (wallet connections, caid) are not a session", () => {
    expect(hasPrivySession(storage({ "privy:connections": [{ id: "phantom" }], "privy:caid": "c" }))).toBe(false);
  });

  test("empty, non-string or malformed values are ignored", () => {
    expect(hasPrivySession(storage({ "privy:refresh_token": "" }))).toBe(false);
    expect(hasPrivySession(storage({ "privy:refresh_token": 42 }))).toBe(false);
    expect(hasPrivySession({ getItem: () => "{not json" })).toBe(false);
  });

  test("the privy session cookie counts, scoped to the active user when namespaced", () => {
    expect(hasPrivySession(storage({}), "a=1; privy-session=t; b=2")).toBe(true);
    expect(hasPrivySession(storage({ "privy:active-user": "u1" }), "privy-u1-session=t")).toBe(true);
    expect(hasPrivySession(storage({}), "privy-u1-session=t")).toBe(false);
    expect(hasPrivySession(storage({}), "privy-session=")).toBe(false);
    expect(hasPrivySession(storage({}), "not-privy-session=t")).toBe(false);
  });

  test("storage that throws reads as no session", () => {
    const throwing = { getItem: () => { throw new Error("SecurityError"); } };
    expect(hasPrivySession(throwing, "privy-session=t")).toBe(false);
  });
});

describe("queued-click state machine", () => {
  test("nothing loads until intent", () => {
    expect(initialConnectState).toEqual({ load: "idle", ready: false, queued: false, failed: false, returning: false });
  });

  test("hover/focus preloads without queuing a click", () => {
    const state = run([{ type: "preload" }]);
    expect(state).toEqual({ load: "loading", ready: false, queued: false, failed: false, returning: false });
    expect(run([{ type: "preload" }, { type: "preload" }])).toEqual(state);
  });

  test("a click before Privy is ready is queued and opens login exactly once when ready", () => {
    let state = run([{ type: "click" }]);
    expect(state.load).toBe("loading");
    expect(state.queued).toBe(true);
    expect(queuedAction(state, false)).toBeNull();
    state = run([{ type: "loaded" }], state);
    expect(queuedAction(state, false)).toBeNull();
    state = run([{ type: "ready" }], state);
    expect(queuedAction(state, false)).toBe("login");
    state = run([{ type: "dispatched" }], state);
    expect(state.queued).toBe(false);
    expect(queuedAction(state, false)).toBeNull();
  });

  test("repeated clicks while pending still give one queued login", () => {
    const state = run([{ type: "preload" }, { type: "click" }, { type: "click" }, { type: "loaded" }, { type: "ready" }]);
    expect(queuedAction(state, false)).toBe("login");
    expect(queuedAction(run([{ type: "dispatched" }], state), false)).toBeNull();
  });

  test("a queued click is dropped when the restored session is already connected", () => {
    const state = run([{ type: "click" }, { type: "loaded" }, { type: "ready" }]);
    expect(queuedAction(state, true)).toBe("drop");
  });

  test("once ready, a click opens login directly and does not queue", () => {
    const ready = run([{ type: "preload" }, { type: "loaded" }, { type: "ready" }]);
    expect(clickAction(ready)).toBe("login");
    expect(connectReducer(ready, { type: "click" })).toBe(ready);
    expect(clickAction(initialConnectState)).toBe("queue");
    expect(clickAction(run([{ type: "preload" }, { type: "loaded" }]))).toBe("queue");
  });

  test("ready before the chunk arrived is ignored", () => {
    expect(run([{ type: "ready" }]).ready).toBe(false);
  });

  test("a failed chunk load returns to idle-with-error and a retry loads again", () => {
    const failed = run([{ type: "click" }, { type: "load-failed" }]);
    expect(failed).toEqual({ load: "failed", ready: false, queued: false, failed: true, returning: false });
    expect(queuedAction(failed, false)).toBeNull();
    const retry = run([{ type: "click" }], failed);
    expect(retry).toEqual({ load: "loading", ready: false, queued: true, failed: false, returning: false });
    expect(run([{ type: "preload" }], failed).load).toBe("loading");
  });

  test("a queued click that waits too long for ready gives up with an error", () => {
    const state = run([{ type: "click" }, { type: "loaded" }, { type: "timeout" }]);
    expect(state).toEqual({ load: "loaded", ready: false, queued: false, failed: true, returning: false });
    expect(run([{ type: "click" }, { type: "loaded" }, { type: "ready" }, { type: "timeout" }]).queued).toBe(true);
    // Privy may still become ready later; a new click queues again without reloading.
    expect(run([{ type: "click" }], state)).toEqual({ load: "loaded", ready: false, queued: true, failed: false, returning: false });
  });

  test("a detected earlier session loads at once and reads as restoring until ready", () => {
    const state = run([{ type: "restore" }]);
    expect(state).toEqual({ load: "loading", ready: false, queued: false, failed: false, returning: true });
    expect(isRestoring(state)).toBe(true);
    expect(isRestoring(run([{ type: "loaded" }, { type: "ready" }], state))).toBe(false);
    expect(isRestoring(run([{ type: "load-failed" }], state))).toBe(false);
    expect(isRestoring(run([{ type: "preload" }]))).toBe(false);
  });

  test("a late loaded event after a failure does not resurrect the load", () => {
    expect(run([{ type: "click" }, { type: "load-failed" }, { type: "loaded" }]).load).toBe("failed");
  });

  test("a restore whose Privy never reports ready times out to a normal, clickable connect button", () => {
    const stuck = run([{ type: "restore" }, { type: "loaded" }]);
    expect(isRestoring(stuck)).toBe(true);
    const timedOut = run([{ type: "restore-timeout" }], stuck);
    expect(timedOut).toEqual({ load: "loaded", ready: false, queued: false, failed: false, returning: false });
    expect(isRestoring(timedOut)).toBe(false);
    // The button is enabled again: a click queues, and still gives up after its own time limit.
    const clicked = run([{ type: "click" }], timedOut);
    expect(clicked.queued).toBe(true);
    expect(run([{ type: "timeout" }], clicked)).toEqual({ load: "loaded", ready: false, queued: false, failed: true, returning: false });
    // If Privy does become ready later, the queued click opens login once.
    expect(queuedAction(run([{ type: "ready" }], clicked), false)).toBe("login");
  });

  test("a restore stuck on a chunk that never arrives also times out", () => {
    const timedOut = run([{ type: "restore" }, { type: "restore-timeout" }]);
    expect(timedOut).toEqual({ load: "loading", ready: false, queued: false, failed: false, returning: false });
    expect(isRestoring(timedOut)).toBe(false);
  });

  test("a restore timeout after ready, or without a restore, changes nothing", () => {
    const restored = run([{ type: "restore" }, { type: "loaded" }, { type: "ready" }]);
    expect(run([{ type: "restore-timeout" }], restored)).toBe(restored);
    const plain = run([{ type: "click" }]);
    expect(run([{ type: "restore-timeout" }], plain)).toBe(plain);
  });

  test("after a Privy render error a second click reloads once and queues one login", () => {
    const tripped = run([{ type: "click" }, { type: "loaded" }, { type: "load-failed" }]);
    expect(tripped).toEqual({ load: "failed", ready: false, queued: false, failed: true, returning: false });
    let state = run([{ type: "click" }, { type: "click" }], tripped);
    expect(state).toEqual({ load: "loading", ready: false, queued: true, failed: false, returning: false });
    state = run([{ type: "loaded" }, { type: "ready" }], state);
    expect(queuedAction(state, false)).toBe("login");
    expect(queuedAction(run([{ type: "dispatched" }], state), false)).toBeNull();
  });
});
