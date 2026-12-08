import { afterEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
const { isAuthorizedFeeAdminKey, suppliedFeeAdminKey } = await import("./fee-admin");
const { PATCH } = await import("@/app/api/rewards/route");

const KEY = "fee-admin-test-key-0123456789abcdef";
const saved = process.env.FEE_ADMIN_KEY;
afterEach(() => {
  if (saved === undefined) delete process.env.FEE_ADMIN_KEY;
  else process.env.FEE_ADMIN_KEY = saved;
});

describe("FEE_ADMIN_KEY compare", () => {
  it("accepts only the exact key, whatever the supplied length", () => {
    expect(isAuthorizedFeeAdminKey(KEY, KEY)).toBe(true);
    expect(isAuthorizedFeeAdminKey(KEY.slice(0, -1) + "X", KEY)).toBe(false);
    expect(isAuthorizedFeeAdminKey(KEY.slice(0, 5), KEY)).toBe(false);
    expect(isAuthorizedFeeAdminKey(KEY + "extra", KEY)).toBe(false);
    expect(isAuthorizedFeeAdminKey("", KEY)).toBe(false);
  });

  it("lets nobody in when the key is unset, empty, or shorter than 16 characters", () => {
    expect(isAuthorizedFeeAdminKey("", undefined)).toBe(false);
    expect(isAuthorizedFeeAdminKey("", "")).toBe(false);
    expect(isAuthorizedFeeAdminKey("anything", undefined)).toBe(false);
    expect(isAuthorizedFeeAdminKey("short-key", "short-key")).toBe(false);
    expect(isAuthorizedFeeAdminKey("123456789012345", "123456789012345")).toBe(false);
  });

  it("hashes before comparing, so no length check runs first", async () => {
    const source = await Bun.file(new URL("./fee-admin.ts", import.meta.url)).text();
    const route = await Bun.file(new URL("../../app/api/rewards/route.ts", import.meta.url)).text();
    expect(source).toContain('createHash("sha256")');
    expect(source).not.toContain("byteLength");
    expect(route).not.toContain("byteLength");
    expect(route).toContain("isAuthorizedFeeAdminKey(");
  });

  it("reads the key from a Bearer header or x-fee-admin-key", () => {
    expect(suppliedFeeAdminKey(new Request("https://anonl.test", { headers: { authorization: `Bearer ${KEY}` } }))).toBe(KEY);
    expect(suppliedFeeAdminKey(new Request("https://anonl.test", { headers: { "x-fee-admin-key": KEY } }))).toBe(KEY);
    expect(suppliedFeeAdminKey(new Request("https://anonl.test"))).toBe("");
  });
});

describe("PATCH /api/rewards", () => {
  const patch = (headers: Record<string, string>) =>
    PATCH(new Request("https://anonl.test/api/rewards", { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: "{}" }));

  it("returns 401 for a wrong key of the same length, a different length, no key, and an unset server key", async () => {
    process.env.FEE_ADMIN_KEY = KEY;
    expect((await patch({ authorization: `Bearer ${KEY.slice(0, -1)}X` })).status).toBe(401);
    expect((await patch({ "x-fee-admin-key": "short" })).status).toBe(401);
    expect((await patch({})).status).toBe(401);
    delete process.env.FEE_ADMIN_KEY;
    expect((await patch({ authorization: `Bearer ${KEY}` })).status).toBe(401);
  });

  it("gets past the key check with the right key (an invalid body then gives 400, not 401)", async () => {
    process.env.FEE_ADMIN_KEY = KEY;
    const res = await PATCH(new Request("https://anonl.test/api/rewards", {
      method: "PATCH", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, body: JSON.stringify({ totalFeeBps: 9999 }),
    }));
    expect(res.status).toBe(400);
  });
});
