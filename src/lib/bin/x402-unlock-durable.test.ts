import { afterEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { __resetVaultForTests } = await import("./vault");
const { submitRawBinDurable } = await import("./store");
const { GET: x402UnlockGet, POST: x402Unlock } = await import("@/app/api/x402/unlock/route");
type SqlClient = import("@/lib/db/neon").SqlClient;

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

afterEach(() => {
  setSqlClientFactoryForTests(null);
  if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
});

test("x402 unlock finds a drop persisted by another isolate and issues the challenge instead of 404", async () => {
  process.env.DATABASE_URL = "postgresql://user:pw@fake-neon.invalid/db";
  const stored: unknown[][] = [];
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    if (/^(CREATE|ALTER)/.test(text)) return [];
    if (text.startsWith("INSERT INTO anonl_raw_bin")) {
      stored.push(values);
      return [];
    }
    if (text.includes("FROM anonl_raw_bin") && text.includes("WHERE id =")) {
      const row = stored.find((v) => v[0] === values[0]);
      if (!row) return [];
      const cols = ["id", "author_anon_id", "author_handle", "author_wallet", "title", "content_type", "storage_kind", "cid",
        "arweave_url", "encrypted_ciphertext", "iv", "auth_tag", "key_fingerprint", "preview_summary", "asset_tags",
        "unlock_price_usd", "status", "average_rating", "verifications", "promoted_message_id", "prompt_injection_risk",
        "injection_matches", "created_at"];
      return [Object.fromEntries(cols.map((c, i) => [c, row[i]]))];
    }
    throw new Error("unexpected SQL");
  };
  setSqlClientFactoryForTests(() => client);
  const { item } = await submitRawBinDurable({ authorAnonId: "a1", authorHandle: "anon#a1a1", title: "durable", payload: "p" });

  __resetVaultForTests();
  const response = await x402Unlock(new Request("http://localhost:3000/api/x402/unlock?id=" + item.id, { method: "POST" }));
  expect(response.status).toBe(402);
  expect(response.headers.get("PAYMENT-REQUIRED")).toBeTruthy();

  const missing = await x402Unlock(new Request("http://localhost:3000/api/x402/unlock?id=bin_missing", { method: "POST" }));
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "Bin not found", storageBackend: "neon_postgres" });

  const missingGet = await x402UnlockGet(new Request("http://localhost:3000/api/x402/unlock?id=bin_missing", { method: "GET" }));
  expect(missingGet.status).toBe(404);
  expect(await missingGet.json()).toEqual({ error: "Bin not found", storageBackend: "neon_postgres" });

  delete process.env.DATABASE_URL;
  setSqlClientFactoryForTests(null);
  const keylessMissing = await x402UnlockGet(new Request("http://localhost:3000/api/x402/unlock?id=bin_missing", { method: "GET" }));
  expect(keylessMissing.status).toBe(404);
  expect(await keylessMissing.json()).toEqual({ error: "Bin not found", storageBackend: "memory" });
});
