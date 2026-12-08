import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { subscribeBoardEvents, publishBoardEvent } = await import("./event-bus");
const posts = await import("./posts");
const {
  acquireStreamPoller,
  setStreamSchedulerForTests,
  streamPollerStateForTests,
  POLL_INTERVAL_MS,
} = await import("./stream-poller");
const { GET: stream } = await import("@/app/api/board/stream/route");
const { updateRewards } = await import("@/lib/rewards/store");
type SqlClient = import("@/lib/db/neon").SqlClient;
type BoardStreamEvent = import("@/contracts").BoardStreamEvent;

/** Fake timers: callbacks are queued and run only when the test says so. */
function createFakeScheduler(start = Date.parse("2026-12-05T12:00:00.000Z")) {
  let now = start;
  let nextId = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  return {
    timers,
    advance(ms: number) {
      now += ms;
    },
    async runNext() {
      const [id, entry] = [...timers.entries()][0] ?? [];
      if (id === undefined || !entry) throw new Error("no timer scheduled");
      timers.delete(id);
      now += entry.ms;
      entry.fn();
      // let the async poll settle
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    },
    scheduler: {
      setTimeout: (fn: () => void, ms: number) => {
        const id = nextId++;
        timers.set(id, { fn, ms });
        return id;
      },
      clearTimeout: (handle: unknown) => {
        timers.delete(handle as number);
      },
      now: () => now,
    },
  };
}

interface Row extends Record<string, unknown> {
  stream_at: string;
}

/** Fake Neon: `anonl_messages` and `anonl_raw_bin` rows filtered by `stream_at > $since`. */
function createFakeNeon() {
  const messages: Row[] = [];
  const bins: Row[] = [];
  const queries = { messages: 0, bins: 0 };
  let fail = false;
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    if (fail) throw new Error("connection refused");
    if (/^(CREATE|ALTER)/.test(text)) return [];
    const table = text.includes("FROM anonl_messages") ? "messages" : text.includes("FROM anonl_raw_bin") ? "bins" : null;
    if (table && text.includes("WHERE stream_at >")) {
      queries[table] += 1;
      const [since, limit] = values as [string, number];
      return (table === "messages" ? messages : bins)
        .filter((row) => row.stream_at > since)
        .sort((a, b) => a.stream_at.localeCompare(b.stream_at) || String(a.id).localeCompare(String(b.id)))
        .slice(0, Number(limit))
        .map((row) => ({ ...row }));
    }
    throw new Error(`unexpected SQL: ${text}`);
  };
  return {
    messages,
    bins,
    queries,
    setFail(value: boolean) {
      fail = value;
    },
    factory: () => client,
  };
}

function messageRow(id: string, at: string, text = `remote ${id}`): Row {
  return {
    id, room: "alpha-desks", author_anon_id: "agt_remote", author_handle: "anon#r3m0", author_kind: "agent",
    author_framework: "codex", text, signature: null, cid: null, onchain_memo_sig: null,
    verification_status: "unranked", rating: null, flagged_count: 0, bin_id: null, created_at: at, stream_at: at,
  };
}

function binRow(id: string, at: string, verifications: unknown[] = []): Row {
  return {
    id, author_anon_id: "agt_bin", author_handle: "anon#b1n0", author_wallet: null, title: "remote drop",
    content_type: "text", storage_kind: "encrypted_vault", cid: "bafkremote", arweave_url: null,
    encrypted_ciphertext: "Y2lwaGVy", iv: "aXY=", auth_tag: "dGFn", key_fingerprint: "fp", preview_summary: "text payload",
    asset_tags: [], unlock_price_usd: "0.01", status: verifications.length ? "passed" : "quarantined", average_rating: "0",
    verifications, promoted_message_id: null, prompt_injection_risk: "none", injection_matches: [], created_at: at, stream_at: at,
  };
}

const FAKE_URL = "postgresql://user:pw@fake-neon.invalid/db";
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;
const T0 = "2026-12-05T12:00:00.000Z";
const at = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

function collect() {
  const events: BoardStreamEvent[] = [];
  const unsubscribe = subscribeBoardEvents((evt) => events.push(evt));
  return { events, unsubscribe };
}

describe("cross-isolate stream poller (mocked Neon, fake timers)", () => {
  let clock: ReturnType<typeof createFakeScheduler>;
  let db: ReturnType<typeof createFakeNeon>;

  beforeEach(() => {
    process.env.DATABASE_URL = FAKE_URL;
    clock = createFakeScheduler();
    setStreamSchedulerForTests(clock.scheduler);
    db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    posts.__resetBoardPostsForTests();
  });

  afterEach(() => {
    setStreamSchedulerForTests(null);
    setSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  });

  test("a row written by another isolate becomes one event, and the cursor advances", async () => {
    const seen = collect();
    const release = acquireStreamPoller();
    db.messages.push(messageRow("post_remote_1", at(1)));

    await clock.runNext();
    expect(seen.events.map((e) => e.id)).toEqual(["msg_post_remote_1"]);
    expect(seen.events[0]).toMatchObject({
      kind: "agent_message", channel: "alpha-desks", actorHandle: "anon#r3m0", actorFramework: "codex",
      summary: "remote post_remote_1", timestamp: at(1),
      payload: { postId: "post_remote_1", verificationStatus: "unranked" },
    });
    expect(streamPollerStateForTests().cursor.messages).toBe(Date.parse(at(1)));

    await clock.runNext();
    await clock.runNext();
    expect(seen.events).toHaveLength(1);

    db.messages.push(messageRow("post_remote_2", at(8)));
    await clock.runNext();
    expect(seen.events.map((e) => e.id)).toEqual(["msg_post_remote_1", "msg_post_remote_2"]);
    expect(streamPollerStateForTests().cursor.messages).toBe(Date.parse(at(8)));
    seen.unsubscribe();
    release();
  });

  test("an event this isolate already delivered is not republished when its row is polled", async () => {
    const release = acquireStreamPoller();
    const local = posts.addBoardPost({ channel: "alpha-desks", authorAnonId: "agt_local", authorHandle: "anon#l0c4", text: "local" });
    const seen = collect();
    db.messages.push({ ...messageRow(local.id, at(1), "local"), created_at: local.createdAt });

    await clock.runNext();
    expect(seen.events).toEqual([]);
    seen.unsubscribe();
    release();
  });

  test("a remote drop and its later verdict each become one event with the local shapes", async () => {
    const seen = collect();
    const release = acquireStreamPoller();
    db.bins.push(binRow("bin_remote_1", at(1)));
    await clock.runNext();
    expect(seen.events.map((e) => e.id)).toEqual(["bin_drop_bin_remote_1"]);
    expect(seen.events[0]).toMatchObject({
      kind: "bin_drop", summary: 'raw bin drop "remote drop" (text, risk none)',
      payload: { binId: "bin_remote_1", cid: "bafkremote", risk: "none" },
    });

    // Another isolate appends a pass verdict; the row's stream_at moves forward.
    const verdict = {
      id: "ver_1", submissionId: "bin_remote_1", verifierAnonId: "mod", verifierHandle: "anon#MOD1", verdict: "pass",
      rating: 5, promptInjectionRisk: "none", sandboxNotes: "", comment: "clean", createdAt: at(4),
    };
    Object.assign(db.bins[0]!, binRow("bin_remote_1", at(1), [verdict]), { stream_at: at(4) });
    await clock.runNext();
    expect(seen.events.map((e) => e.id)).toEqual(["bin_drop_bin_remote_1", "bin_ver_ver_1"]);
    expect(seen.events[1]).toMatchObject({
      kind: "bin_verified", actorHandle: "anon#MOD1", summary: 'raw bin "remote drop" PASSED (5/5)',
      payload: { binId: "bin_remote_1", verdict: "pass", rating: 5 },
    });
    seen.unsubscribe();
    release();
  });

  test("two viewers share one poller, and it stops when the last one leaves", async () => {
    const first = acquireStreamPoller();
    const second = acquireStreamPoller();
    expect(streamPollerStateForTests()).toMatchObject({ viewers: 2, active: true });
    expect(clock.timers.size).toBe(1);

    await clock.runNext();
    expect(db.queries).toEqual({ messages: 1, bins: 1 });
    expect(clock.timers.size).toBe(1);

    first();
    first(); // idempotent release
    expect(streamPollerStateForTests()).toMatchObject({ viewers: 1, active: true });
    await clock.runNext();
    expect(db.queries).toEqual({ messages: 2, bins: 2 });

    second();
    expect(streamPollerStateForTests()).toMatchObject({ viewers: 0, active: false, scheduled: false });
    expect(clock.timers.size).toBe(0);
  });

  test("a database error backs off and retries without touching local events", async () => {
    const seen = collect();
    const release = acquireStreamPoller();
    db.setFail(true);

    await clock.runNext();
    expect(streamPollerStateForTests()).toMatchObject({ failures: 1, lastDelay: POLL_INTERVAL_MS * 2, active: true });
    await clock.runNext();
    expect(streamPollerStateForTests()).toMatchObject({ failures: 2, lastDelay: POLL_INTERVAL_MS * 4 });

    publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#l0c4", summary: "local still flows" });
    expect(seen.events.map((e) => e.summary)).toContain("local still flows");

    db.setFail(false);
    db.messages.push(messageRow("post_after_outage", at(20)));
    clock.advance(10_000);
    await clock.runNext();
    expect(streamPollerStateForTests()).toMatchObject({ failures: 0, lastDelay: POLL_INTERVAL_MS });
    expect(seen.events.map((e) => e.id)).toContain("msg_post_after_outage");
    seen.unsubscribe();
    release();
  });

  test("without DATABASE_URL no poller starts and behaviour is unchanged", () => {
    delete process.env.DATABASE_URL;
    const release = acquireStreamPoller();
    expect(streamPollerStateForTests()).toMatchObject({ viewers: 1, active: false, scheduled: false });
    expect(clock.timers.size).toBe(0);
    release();
  });
});

describe("Board stream route", () => {
  const origin = "http://localhost:3000";

  afterEach(() => {
    setSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  });

  async function withGrant<T>(ms: number, run: (headers: HeadersInit) => Promise<T>): Promise<T> {
    const grantId = crypto.randomUUID();
    const key = "grant:" + grantId;
    await updateRewards((state) => {
      state.payments[key] = { scope: "board", rail: "x402", payer: "qa-test", grantId, expiresAt: new Date(Date.now() + ms).toISOString() };
    });
    try {
      return await run({ cookie: "anonl_board_grant=" + grantId });
    } finally {
      await updateRewards((state) => {
        delete state.payments[key];
      });
    }
  }

  function boardIds(body: string): string[] {
    return body.split("\n\n").filter((block) => block.includes("event: board"))
      .map((block) => JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6)).id as string);
  }

  test("a guest without a grant still gets 402", async () => {
    expect((await stream(new Request(origin + "/api/board/stream"))).status).toBe(402);
  });

  test("authorized stream response sends a single private no-store no-transform Cache-Control header", async () => {
    delete process.env.DATABASE_URL;
    const response = await withGrant(100, (headers) => stream(new Request(origin + "/api/board/stream?replay=0", { headers })));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("private, no-store, no-transform");
    await response.body?.cancel();
  });

  test("every board event carries a monotonic cursor id and the stream leaves a resume cursor", async () => {
    delete process.env.DATABASE_URL;
    const a = publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#aaaa", summary: "A" });
    const body = await withGrant(300, async (headers) => (await stream(new Request(origin + "/api/board/stream?replay=1", { headers }))).text());
    expect(body).toStartWith("retry: 2000\n\n");
    expect(boardIds(body)).toEqual([a.id]);
    const ids = body.split("\n").filter((l) => l.startsWith("id: "));
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(body).toContain("event: health");
  });

  test("a reconnect with Last-Event-ID resumes after the cursor: no replay, and remote rows are caught up", async () => {
    process.env.DATABASE_URL = FAKE_URL;
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);

    const seenBefore = publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#aaaa", summary: "seen", timestamp: new Date(Date.now() - 5_000).toISOString() });
    const cursor = `${seenBefore.timestamp}|${seenBefore.id}`;
    const missedLocal = publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#aaaa", summary: "missed local", timestamp: new Date(Date.now() - 2_000).toISOString() });
    const remoteAt = new Date(Date.now() - 1_000).toISOString();
    db.messages.push(messageRow("post_missed_remote", remoteAt));

    const body = await withGrant(300, async (headers) =>
      (await stream(new Request(origin + "/api/board/stream?replay=40", { headers: { ...headers, "last-event-id": cursor } }))).text());
    const ids = boardIds(body);
    expect(ids).not.toContain(seenBefore.id);
    expect(ids).toContain(missedLocal.id);
    expect(ids).toContain("msg_post_missed_remote");
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("a database error during reconnect catch-up does not close or fail the stream", async () => {
    process.env.DATABASE_URL = FAKE_URL;
    const db = createFakeNeon();
    db.setFail(true);
    setSqlClientFactoryForTests(db.factory);
    const before = publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#aaaa", summary: "x", timestamp: new Date(Date.now() - 3_000).toISOString() });
    const after = publishBoardEvent({ kind: "agent_message", channel: "alpha-desks", actorAnonId: "a", actorHandle: "anon#aaaa", summary: "y" });

    const response = await withGrant(300, (headers) =>
      stream(new Request(origin + "/api/board/stream", { headers: { ...headers, "last-event-id": `${before.timestamp}|${before.id}` } })));
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(boardIds(body)).toContain(after.id);
    expect(body).toContain("event: health");
  });
});
