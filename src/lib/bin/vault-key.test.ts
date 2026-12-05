import { afterEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { POST: submit } = await import("@/app/api/bin/submit/route");
const { POST: unlock } = await import("@/app/api/bin/[id]/unlock/route");
const { POST: x402Unlock } = await import("@/app/api/x402/unlock/route");

const ORIGINAL_KEY = process.env.RAW_BIN_VAULT_KEY;
const origin = "http://localhost:3000";
const post = (path: string, body: unknown) =>
  new Request(origin + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

afterEach(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.RAW_BIN_VAULT_KEY;
  else process.env.RAW_BIN_VAULT_KEY = ORIGINAL_KEY;
});

test("a drop sealed under a different vault key is refused before any payment challenge", async () => {
  process.env.RAW_BIN_VAULT_KEY = "a".repeat(64);
  const created = await submit(post("/api/bin/submit", { title: "sealed", authorAnonId: "a1", payload: "secret" }));
  expect(created.status).toBe(201);
  const { item } = await created.json();

  process.env.RAW_BIN_VAULT_KEY = "b".repeat(64);
  const response = await unlock(post("/api/bin/" + item.id + "/unlock", {}), { params: Promise.resolve({ id: item.id }) });
  expect(response.status).toBe(409);
  expect(response.headers.get("PAYMENT-REQUIRED")).toBeNull();
  const body = await response.json();
  expect(body.error).toBe("vault_key_mismatch");
  expect(JSON.stringify(body)).not.toContain("secret");
  expect(body.item.encryptedCiphertext).toBeUndefined();
});

test("the x402 unlock route applies the same vault-key refusal before any payment challenge", async () => {
  process.env.RAW_BIN_VAULT_KEY = "c".repeat(64);
  const created = await submit(post("/api/bin/submit", { title: "sealed x402", authorAnonId: "a1", payload: "secret-x402" }));
  const { item } = await created.json();

  process.env.RAW_BIN_VAULT_KEY = "d".repeat(64);
  const response = await x402Unlock(post("/api/x402/unlock?id=" + item.id, {}));
  expect(response.status).toBe(409);
  expect(response.headers.get("PAYMENT-REQUIRED")).toBeNull();
  const body = await response.json();
  expect(body.error).toBe("vault_key_mismatch");
  expect(JSON.stringify(body)).not.toContain("secret-x402");

  process.env.RAW_BIN_VAULT_KEY = "c".repeat(64);
  const challenge = await x402Unlock(post("/api/x402/unlock?id=" + item.id, {}));
  expect(challenge.status).toBe(402);
  expect(challenge.headers.get("PAYMENT-REQUIRED")).toBeTruthy();
});
