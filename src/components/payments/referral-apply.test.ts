import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { isApplicableInviteCode } = await import("./ReferralModal");

describe("Apply Code gating", () => {
  test("an empty or malformed code cannot be applied", () => {
    for (const input of ["", "  ", "ab", "anon-1234", "x".repeat(33), "ANON 1234"]) {
      expect(isApplicableInviteCode(input)).toBe(false);
    }
  });

  test("a well-formed code can be applied whatever its case", () => {
    for (const input of ["ANON1234", "anon1234", " abc ", "a".repeat(32)]) {
      expect(isApplicableInviteCode(input)).toBe(true);
    }
  });
});
