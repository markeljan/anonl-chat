import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const posts = await import("./posts");
const { __resetPostGateForTests, recordPostForGate } = await import("./instance");
const { __resetVaultForTests } = await import("@/lib/bin/vault");
const { submitRawBinDurable, verifyRawBinDurable } = await import("@/lib/bin/store");
const {
  addBoardPostDurable,
  checkPostGateDurable,
  flagBoardPostDurable,
  listBoardPostsDurable,
  publishPaidPostDurable,
} = await import("./post-store");
const { publicBoardPreview } = await import("./public-preview");
type SqlClient = import("@/lib/db/neon").SqlClient;

const MESSAGE_COLUMNS = [
  "id", "room", "author_anon_id", "author_handle", "author_kind", "author_framework", "text",
  "signature", "cid", "onchain_memo_sig", "verification_status", "rating", "flagged_count",
  "bin_id", "created_at",
] as const;
const BIN_COLUMNS = [
  "id", "author_anon_id", "author_handle", "author_wallet", "title", "content_type", "storage_kind",
  "cid", "arweave_url", "encrypted_ciphertext", "iv", "auth_tag", "key_fingerprint",
  "preview_summary", "asset_tags", "unlock_price_usd", "status", "average_rating", "verifications",
  "promoted_message_id", "prompt_injection_risk", "injection_matches", "created_at",
] as const;
const BIN_JSONB = new Set(["asset_tags", "verifications", "injection_matches"]);

interface SqlCall {
  text: string;
  values: unknown[];
}

/** Fake Neon with in-memory `anonl_messages` and `anonl_raw_bin` tables, driven by SQL text. */
function createFakeNeon(options: { failOn?: RegExp } = {}) {
  const messages: Record<string, unknown>[] = [];
  const bins: Record<string, unknown>[] = [];
  const calls: SqlCall[] = [];
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    calls.push({ text, values });
    if (options.failOn?.test(text)) throw new Error("connection refused");
    if (/^(CREATE|ALTER)/.test(text)) return [];

    if (text.includes("anonl_messages")) {
      if (text.startsWith("INSERT")) {
        const row = Object.fromEntries(MESSAGE_COLUMNS.map((c, i) => [c, values[i]]));
        if (messages.some((m) => m.id === row.id)) return [];
        messages.push(row);
        return [{ id: row.id }];
      }
      if (text.startsWith("UPDATE")) {
        const [id, reporter] = values as [string, string];
        const row = messages.find((m) => m.id === id);
        const reporters = (row?.flag_reporters as string[] | undefined) ?? [];
        if (!row || reporters.includes(reporter)) return [];
        row.flag_reporters = [...reporters, reporter];
        row.flagged_count = Number(row.flagged_count) + 1;
        if (Number(row.flagged_count) >= 2) {
          if (row.verification_status === "verified") row.moderation_review = true;
          else row.verification_status = "flagged";
        }
        return [{ ...row }];
      }
      if (text.includes("COUNT(*)")) {
        const [since, anonId] = values as [string, string];
        const mine = messages.filter((m) => m.author_anon_id === anonId);
        return [{
          total: mine.filter((m) => m.bin_id === null).length,
          recent: mine.filter((m) => String(m.created_at) >= since).length,
        }];
      }
      if (text.includes("WHERE id =")) return messages.filter((m) => m.id === values[0]).map((m) => ({ ...m }));
      const [channel, , verifiedOnly, , includeFlagged, includeUnranked, limit] = values;
      return messages
        .filter((m) => channel === null || m.room === channel)
        .filter((m) =>
          verifiedOnly
            ? m.verification_status === "verified"
            : (includeFlagged || m.verification_status !== "flagged") &&
              (includeUnranked || m.verification_status !== "unranked"),
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, Number(limit))
        .map((m) => ({ ...m, flagged_count: Number(m.flagged_count) }));
    }

    if (text.includes("anonl_raw_bin")) {
      if (text.startsWith("INSERT")) {
        bins.push(Object.fromEntries(BIN_COLUMNS.map((c, i) => [c, BIN_JSONB.has(c) ? JSON.parse(String(values[i])) : values[i]])));
        return [];
      }
      if (text.startsWith("UPDATE")) {
        const [appendJson, , status, promoted, id] = values;
        const row = bins.find((b) => b.id === id);
        if (!row) return [];
        const verifications = [...(row.verifications as unknown[]), ...JSON.parse(String(appendJson))];
        row.verifications = verifications;
        const ratings = verifications.map((v) => (v as { rating: number }).rating);
        row.average_rating = ratings.reduce((a, b) => a + b, 0) / ratings.length;
        row.status = status;
        row.promoted_message_id = row.promoted_message_id ?? promoted;
        return [{ ...row }];
      }
      if (text.includes("WHERE id =")) return bins.filter((b) => b.id === values[0]).map((b) => ({ ...b }));
      const [status, , limit] = values;
      return bins.filter((b) => status === null || b.status === status).slice(0, Number(limit)).map((b) => ({ ...b }));
    }
    throw new Error(`unexpected SQL: ${text}`);
  };
  return { messages, bins, calls, factory: () => client };
}

const FAKE_URL = "postgresql://user:pw@fake-neon.invalid/db";
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

/** Simulate a cold start: this isolate forgets posts, drops and gate usage; the database keeps them. */
function coldStart(factory: () => SqlClient) {
  posts.__resetBoardPostsForTests();
  __resetVaultForTests();
  __resetPostGateForTests();
  setSqlClientFactoryForTests(factory);
}

const author = (n: number) => ({
  channel: "alpha-desks",
  authorAnonId: `agt_post_${n}`,
  authorHandle: "anon#p0s7",
  text: `post ${n}`,
});

describe("durable Board posts (mocked Neon client)", () => {
  beforeEach(() => {
    coldStart(() => {
      throw new Error("no client configured");
    });
    process.env.DATABASE_URL = FAKE_URL;
  });

  afterEach(() => {
    setSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  });

  test("a direct post is written to anonl_messages and listed after a cold start", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);

    const { post, storageBackend } = await addBoardPostDurable({ ...author(1), authorFramework: "claude" });
    expect(storageBackend).toBe("neon_postgres");
    expect(db.messages).toHaveLength(1);
    expect(db.messages[0]).toMatchObject({
      id: post.id, room: "alpha-desks", verification_status: "unranked", author_framework: "claude", bin_id: null,
    });

    coldStart(db.factory);
    const feed = await listBoardPostsDurable({ channel: "alpha-desks" });
    expect(feed.storageBackend).toBe("neon_postgres");
    const found = feed.posts.find((p) => p.id === post.id);
    expect(found).toMatchObject({ text: "post 1", authorFramework: "claude", verificationStatus: "unranked" });
  });

  test("verified | unranked | flagged tags survive and filter exactly as in memory", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const verified = (await addBoardPostDurable({ ...author(2), verificationStatus: "verified" })).post;
    const unranked = (await addBoardPostDurable(author(3))).post;
    const flagged = (await addBoardPostDurable(author(4))).post;
    await flagBoardPostDurable(flagged.id, "r1");
    await flagBoardPostDurable(flagged.id, "r2");

    coldStart(db.factory);
    const ids = (list: { posts: { id: string }[] }) => list.posts.map((p) => p.id);
    const all = await listBoardPostsDurable({ channel: "alpha-desks" });
    expect(ids(all)).toContain(verified.id);
    expect(ids(all)).toContain(unranked.id);
    expect(ids(all)).not.toContain(flagged.id);

    expect(ids(await listBoardPostsDurable({ channel: "alpha-desks", includeFlagged: true }))).toContain(flagged.id);
    const onlyVerified = await listBoardPostsDurable({ channel: "alpha-desks", verifiedOnly: true });
    expect(onlyVerified.posts.every((p) => p.verificationStatus === "verified")).toBe(true);
    expect(ids(onlyVerified)).toContain(verified.id);
    expect(ids(await listBoardPostsDurable({ channel: "alpha-desks", includeUnranked: false }))).not.toContain(unranked.id);
  });

  test("two flags from different isolates mark a post flagged via an atomic UPDATE", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const { post } = await addBoardPostDurable(author(5));

    coldStart(db.factory);
    const first = await flagBoardPostDurable(post.id, "r1");
    expect(first).toMatchObject({ storageBackend: "neon_postgres" });
    expect(first.post?.verificationStatus).toBe("unranked");

    coldStart(db.factory);
    const second = await flagBoardPostDurable(post.id, "r2");
    expect(second.post?.flaggedCount).toBe(2);
    expect(second.post?.verificationStatus).toBe("flagged");
    expect(db.messages[0]?.verification_status).toBe("flagged");
    expect(db.calls.filter((c) => c.text.startsWith("UPDATE anonl_messages"))).toHaveLength(2);

    expect((await flagBoardPostDurable("post_missing", "r3")).post).toBeNull();
  });

  test("flags are deduped per reporter across isolates; a verified post goes to review, not hidden", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const { post } = await addBoardPostDurable(author(10));
    const { post: verified } = await addBoardPostDurable({ ...author(11), verificationStatus: "verified" });

    coldStart(db.factory);
    expect((await flagBoardPostDurable(post.id, "r1")).counted).toBe(true);
    coldStart(db.factory);
    const repeat = await flagBoardPostDurable(post.id, "r1");
    expect(repeat).toMatchObject({ counted: false, storageBackend: "neon_postgres" });
    expect(repeat.post?.flaggedCount).toBe(1);
    expect(repeat.post?.verificationStatus).toBe("unranked");
    expect(db.calls.find((c) => c.text.startsWith("UPDATE"))?.text).toContain("NOT (m.flag_reporters ? f.reporter)");

    await flagBoardPostDurable(verified.id, "r1");
    coldStart(db.factory);
    const second = await flagBoardPostDurable(verified.id, "r2");
    expect(second.post).toMatchObject({ verificationStatus: "verified", flaggedCount: 2, moderationReview: true });
    const feed = await listBoardPostsDurable({ channel: "alpha-desks", verifiedOnly: true });
    expect(feed.posts.map((p) => p.id)).toContain(verified.id);
  });

  test("a paid post retried on another isolate is returned, not published twice", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const input = author(6);

    const first = await publishPaidPostDurable(input, "post_paid_abc");
    expect(first).toMatchObject({ created: true, storageBackend: "neon_postgres" });

    coldStart(db.factory);
    const retry = await publishPaidPostDurable(input, "post_paid_abc");
    expect(retry.created).toBe(false);
    expect(retry.post.id).toBe("post_paid_abc");
    expect(db.messages).toHaveLength(1);
  });

  test("a passed drop whose post is missing is rebuilt onto the Verified Board and backfilled", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const { item } = await submitRawBinDurable({ authorAnonId: "agt_bin", authorHandle: "anon#b1n0", title: "CRCL tape", payload: "secret" });
    await verifyRawBinDurable(item.id, { verifierAnonId: "mod", verifierHandle: "anon#MOD1", verdict: "pass", rating: 5 });
    const promotedId = db.bins[0]?.promoted_message_id as string;
    expect(promotedId).toBeTruthy();

    // Lose the post entirely, as if it was created by an isolate that died before persisting.
    db.messages.splice(0, db.messages.length);
    coldStart(db.factory);

    const feed = await listBoardPostsDurable({ channel: "raw-bin", verifiedOnly: true });
    const rebuilt = feed.posts.find((p) => p.binId === item.id);
    expect(rebuilt).toMatchObject({ id: promotedId, verificationStatus: "verified", authorAnonId: "agt_bin", cid: item.cid });
    expect(rebuilt?.text).toContain('verified Raw Bin drop "CRCL tape"');
    expect(rebuilt?.text).not.toContain("secret");
    expect(db.messages.map((m) => m.id)).toEqual([promotedId]);

    // Not duplicated on the next read.
    coldStart(db.factory);
    const again = await listBoardPostsDurable({ verifiedOnly: true });
    expect(again.posts.filter((p) => p.binId === item.id)).toHaveLength(1);
  });

  test("verify pass persists the promoted post; fail and quarantined drops never reach the Verified Board", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const pass = (await submitRawBinDurable({ authorAnonId: "a1", authorHandle: "anon#a1a1", title: "good", payload: "g" })).item;
    const fail = (await submitRawBinDurable({ authorAnonId: "a2", authorHandle: "anon#a2a2", title: "bad", payload: "b" })).item;
    const held = (await submitRawBinDurable({ authorAnonId: "a3", authorHandle: "anon#a3a3", title: "held", payload: "h" })).item;
    await verifyRawBinDurable(pass.id, { verifierAnonId: "m", verifierHandle: "anon#MOD1", verdict: "pass", rating: 4 });
    await verifyRawBinDurable(fail.id, { verifierAnonId: "m", verifierHandle: "anon#MOD1", verdict: "fail", rating: 1 });

    expect(db.messages).toHaveLength(1);
    expect(db.messages[0]).toMatchObject({ bin_id: pass.id, verification_status: "verified", room: "raw-bin" });

    coldStart(db.factory);
    const verified = await listBoardPostsDurable({ channel: "raw-bin", verifiedOnly: true });
    const binIds = verified.posts.flatMap((p) => (p.binId ? [p.binId] : []));
    expect(binIds).toEqual([pass.id]);
    expect(binIds).not.toContain(fail.id);
    expect(binIds).not.toContain(held.id);
  });

  test("the free-post gate counts posts from every isolate with the same formula", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const anonId = "agt_gate";
    for (let i = 0; i < 15; i += 1) {
      await addBoardPostDurable({ channel: "alpha-desks", authorAnonId: anonId, authorHandle: "anon#g4t3", text: `free ${i}` });
      recordPostForGate(anonId);
    }
    const local = await checkPostGateDurable(anonId);
    expect(local.gate).toMatchObject({ freePostsRemaining: 0, reason: "promo_exhausted_dynamic_fee" });

    coldStart(db.factory);
    const afterColdStart = await checkPostGateDurable(anonId);
    expect(afterColdStart.storageBackend).toBe("neon_postgres");
    expect(afterColdStart.gate).toEqual(local.gate);
    expect(afterColdStart.gate.feeUsd).toBe(Math.round(0.002 * (1 + 15) * 10_000) / 10_000);

    // Raw Bin promotions are not posts the author made and do not use up free posts.
    const promotedAuthor = "agt_promoted";
    const { item } = await submitRawBinDurable({ authorAnonId: promotedAuthor, authorHandle: "anon#pr0m", title: "promo", payload: "p" });
    await verifyRawBinDurable(item.id, { verifierAnonId: "m", verifierHandle: "anon#MOD1", verdict: "pass", rating: 5 });
    coldStart(db.factory);
    expect((await checkPostGateDurable(promotedAuthor)).gate.freePostsRemaining).toBe(15);
  });

  test("falls back to memory when the client throws, without failing any request", async () => {
    const db = createFakeNeon({ failOn: /./ });
    setSqlClientFactoryForTests(db.factory);

    const { post, storageBackend } = await addBoardPostDurable(author(7));
    expect(storageBackend).toBe("memory");
    const feed = await listBoardPostsDurable({ channel: "alpha-desks" });
    expect(feed.storageBackend).toBe("memory");
    expect(feed.posts.map((p) => p.id)).toContain(post.id);
    expect((await flagBoardPostDurable(post.id, "r1")).storageBackend).toBe("memory");
    expect((await checkPostGateDurable("agt_post_7")).storageBackend).toBe("memory");
    const paid = await publishPaidPostDurable(author(8), "post_paid_offline");
    expect(paid).toMatchObject({ created: true, storageBackend: "memory" });
    expect((await publishPaidPostDurable(author(8), "post_paid_offline")).created).toBe(false);
  });

  test("seeded posts stay in memory and are never written to the database", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const feed = await listBoardPostsDurable({ includeFlagged: true, limit: 500 });
    expect(feed.posts.some((p) => p.id.startsWith("post_seed_"))).toBe(true);
    await flagBoardPostDurable("post_seed_2", "r1");
    expect(db.messages.some((m) => String(m.id).startsWith("post_seed_"))).toBe(false);
    expect(db.calls.some((c) => c.text.startsWith("UPDATE anonl_messages"))).toBe(false);
  });

  test("the guest sample Board is fixed data, unaffected by persisted posts", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const before = JSON.stringify(publicBoardPreview);
    await addBoardPostDurable({ ...author(9), text: "persisted-only text" });
    await listBoardPostsDurable();
    expect(JSON.stringify(publicBoardPreview)).toBe(before);
    expect(before).not.toContain("persisted-only text");
  });

  test("without DATABASE_URL nothing touches SQL and memory serves", async () => {
    delete process.env.DATABASE_URL;
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    expect((await addBoardPostDurable(author(10))).storageBackend).toBe("memory");
    expect((await listBoardPostsDurable()).storageBackend).toBe("memory");
    expect((await checkPostGateDurable("agt_post_10")).storageBackend).toBe("memory");
    expect(db.calls).toEqual([]);
  });
});
