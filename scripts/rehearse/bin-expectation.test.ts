import { describe, expect, test } from "bun:test";
import { oldDropListMismatch, oldDropScheme } from "./bin-expectation";

const V2_CID = "vault-v2-" + "ab".repeat(32);
const LEGACY_CID = "bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy";

describe("rehearse-deploy: old Raw Bin drop expectation depends on the drop's scheme", () => {
  test("scheme comes from the old drop's cid", () => {
    expect(oldDropScheme(V2_CID)).toBe("hmac-sha256-v2");
    expect(oldDropScheme(LEGACY_CID)).toBe("legacy");
    expect(oldDropScheme("vault-v2-short")).toBe("legacy");
  });

  test("8f7b95e (v2): no public keyFingerprint is expected, and showing one fails", () => {
    const seed = { binCid: V2_CID, binKeyFingerprint: "0123456789abcdef" };
    expect(oldDropListMismatch({ cid: V2_CID, commitmentScheme: "hmac-sha256-v2" }, seed)).toBeNull();
    expect(oldDropListMismatch({ cid: V2_CID, commitmentScheme: "hmac-sha256-v2", keyFingerprint: "0123456789abcdef" }, seed)).toContain("exposes keyFingerprint");
    expect(oldDropListMismatch({ cid: V2_CID }, seed)).toContain("commitmentScheme");
    expect(oldDropListMismatch({ cid: "vault-v2-" + "cd".repeat(32), commitmentScheme: "hmac-sha256-v2" }, seed)).toBe("cid changed");
  });

  test("3282e3f (legacy): the public keyFingerprint must be unchanged", () => {
    const seed = { binCid: LEGACY_CID, binKeyFingerprint: "0123456789abcdef" };
    expect(oldDropListMismatch({ cid: LEGACY_CID, keyFingerprint: "0123456789abcdef" }, seed)).toBeNull();
    expect(oldDropListMismatch({ cid: LEGACY_CID, keyFingerprint: "ffffffffffffffff" }, seed)).toContain("keyFingerprint changed");
    expect(oldDropListMismatch({ cid: LEGACY_CID }, seed)).toContain("keyFingerprint changed");
  });

  test("rehearse-deploy uses the scheme-aware check", async () => {
    const src = await Bun.file(new URL("../rehearse-deploy.ts", import.meta.url)).text();
    expect(src).toContain("oldDropListMismatch(item, seed)");
  });
});
