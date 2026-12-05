import { afterEach, describe, expect, mock, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

mock.module("server-only", () => ({}));

const { isAuthorizedModeratorKey, isModerator, MIN_MODERATOR_KEY_LENGTH } = await import("./auth");

const SECRET = "m".repeat(40);

function moderatorRequest(key?: string): Request {
  const headers = key === undefined ? undefined : { "x-anonl-moderator-key": key };
  return new Request("http://localhost/api/bin/x/verify", { headers });
}

describe("BIN_MODERATOR_KEY compare", () => {
  const previous = process.env.BIN_MODERATOR_KEY;
  afterEach(() => {
    if (previous === undefined) delete process.env.BIN_MODERATOR_KEY;
    else process.env.BIN_MODERATOR_KEY = previous;
  });

  test("hashes both sides to a fixed length before timingSafeEqual", async () => {
    const source = await readFile(join(import.meta.dir, "auth.ts"), "utf8");
    const start = source.indexOf("export function isAuthorizedModeratorKey");
    expect(start).toBeGreaterThan(-1);
    const fn = source.slice(start, source.indexOf("export function isModerator"));
    expect(fn).toContain('createHash("sha256")');
    expect(fn).toContain("timingSafeEqual(given, expected)");
    expect(fn).not.toContain("a.length === b.length");
  });

  test("refuses unset, short, empty, wrong-length and wrong keys; accepts the configured key", () => {
    expect(MIN_MODERATOR_KEY_LENGTH).toBe(32);
    expect(isAuthorizedModeratorKey(SECRET, SECRET)).toBe(true);
    expect(isAuthorizedModeratorKey(SECRET, undefined)).toBe(false);
    expect(isAuthorizedModeratorKey(SECRET, "")).toBe(false);
    const short = "x".repeat(MIN_MODERATOR_KEY_LENGTH - 1);
    expect(isAuthorizedModeratorKey(short, short)).toBe(false);
    expect(isAuthorizedModeratorKey("", SECRET)).toBe(false);
    expect(isAuthorizedModeratorKey("wrong", SECRET)).toBe(false);
    expect(isAuthorizedModeratorKey("x".repeat(SECRET.length), SECRET)).toBe(false);
    expect(isAuthorizedModeratorKey(SECRET + "x", SECRET)).toBe(false);
    expect(isAuthorizedModeratorKey(SECRET.slice(0, -1), SECRET)).toBe(false);
  });

  test("isModerator reads the header and env the same way", () => {
    process.env.BIN_MODERATOR_KEY = SECRET;
    expect(isModerator(moderatorRequest(SECRET))).toBe(true);
    expect(isModerator(moderatorRequest())).toBe(false);
    expect(isModerator(moderatorRequest("wrong"))).toBe(false);
    delete process.env.BIN_MODERATOR_KEY;
    expect(isModerator(moderatorRequest(SECRET))).toBe(false);
  });
});
