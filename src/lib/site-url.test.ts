import { afterEach, describe, expect, test } from "bun:test";

import { CANONICAL_ORIGIN, resolveCanonicalOrigin, resolveMetadataBase } from "./site-url";

const saved = process.env.NEXT_PUBLIC_APP_URL;

afterEach(() => {
  if (saved === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = saved;
});

describe("canonical site origin", () => {
  test("defaults to https://anonl.fun when NEXT_PUBLIC_APP_URL is unset", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(resolveCanonicalOrigin()).toBe(CANONICAL_ORIGIN);
    expect(resolveMetadataBase().href).toBe(`${CANONICAL_ORIGIN}/`);
  });

  test("respects NEXT_PUBLIC_APP_URL origin and strips a trailing path", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://anonl.fun/preview/";
    expect(resolveCanonicalOrigin()).toBe("https://anonl.fun");
  });

  test("falls back when NEXT_PUBLIC_APP_URL is not a URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "not a url";
    expect(resolveCanonicalOrigin()).toBe(CANONICAL_ORIGIN);
  });
});
