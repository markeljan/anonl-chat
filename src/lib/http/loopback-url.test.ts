import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { isLoopbackHttpUrl } = await import("./loopback-url");

describe("isLoopbackHttpUrl", () => {
  it("honors loopback HTTP URLs with an optional port and path", () => {
    expect(isLoopbackHttpUrl("http://127.0.0.1:9/api/v3")).toBe(true);
    expect(isLoopbackHttpUrl("http://localhost:9/")).toBe(true);
    expect(isLoopbackHttpUrl("http://[::1]:9/foo")).toBe(true);
    expect(isLoopbackHttpUrl("http://127.0.0.1")).toBe(true);
    expect(isLoopbackHttpUrl("http://localhost")).toBe(true);
    expect(isLoopbackHttpUrl("http://[::1]")).toBe(true);
  });

  it("ignores a non-loopback host and the look-alike hosts", () => {
    expect(isLoopbackHttpUrl("https://pro-api.coingecko.com/api/v3")).toBe(false);
    expect(isLoopbackHttpUrl("http://example.com")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1.evil.com/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://localhost.evil.com/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://localhost@evil.com/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1@evil.com/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://user:pass@127.0.0.1:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1:8080?x=1")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.1:8080#frag")).toBe(false);
    expect(isLoopbackHttpUrl("http://2130706433:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://0x7f000001:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://0177.0.0.1:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.1:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://127.0.0.2:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://0.0.0.0:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("http://[::ffff:127.0.0.1]:8080/x")).toBe(false);
    expect(isLoopbackHttpUrl("https://127.0.0.1/x")).toBe(false);
    expect(isLoopbackHttpUrl("not a url")).toBe(false);
  });
});
