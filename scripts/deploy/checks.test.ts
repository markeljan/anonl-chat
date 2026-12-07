import { expect, test } from "bun:test";
import { bodyHasSecret, headersHaveSecret, makeChecks, parseOptions } from "./checks";
import { paymentChallenge, runDeployCheck } from "../check-deploy";

test("CLI accepts Bun's separator, defaults to localhost and validates the remote origin", () => {
  expect(parseOptions([]).base.href).toBe("http://localhost:3000/");
  expect(parseOptions(["--", "--base", "https://anonl.fun", "--read-only"])).toMatchObject({
    readOnly: true, expectPostgres: true, expectSamples: false,
  });
  expect(parseOptions(["--read-only", "--expect-samples"])).toMatchObject({
    readOnly: true, expectSamples: true, expectPostgres: false,
  });
  expect(parseOptions(["--no-live"]).expectSamples).toBe(true);
  expect(parseOptions(["--base", "http://localhost:3123"]).expectPostgres).toBe(false);
  expect(parseOptions(["--base", "http://localhost:3123", "--expect-postgres"]).expectPostgres).toBe(true);
  for (const base of ["", "file:///tmp", "https://localhost/?q=1", "https://u:p@example.org", "http://example.org"]) {
    expect(() => parseOptions(["--base", base])).toThrow();
  }
});

test("expect-samples records skipped checks without failing the run", async () => {
  const lines: string[] = [];
  const { c, finish } = makeChecks(parseOptions(["--expect-samples"]), line => lines.push(line), async () =>
    new Response("{}", { headers: { "content-type": "application/json" } }));
  await c.request("/fixture");
  c.skip("Live CoinGecko-only probe", "requires COINGECKO_API_KEY; keyless build serves saved samples");
  expect(await finish()).toBe(0);
  expect(lines.some(line => line.startsWith("skip Live CoinGecko-only probe"))).toBe(true);
  expect(lines.at(-1)).toContain("1 skipped");
  expect(lines.at(-1)).toContain("expect-samples");
});

test("default summary omits skipped when expect-samples is off", async () => {
  const lines: string[] = [];
  const { c, finish } = makeChecks(parseOptions(["--read-only"]), line => lines.push(line), async () =>
    new Response("{}", { headers: { "content-type": "application/json" } }));
  await c.request("/fixture");
  expect(await finish()).toBe(0);
  expect(lines.at(-1)).toBe("Summary: 1 ok, 0 FAIL (read-only)");
});

test("scan permits the one newly issued registration field and detects extra copies anywhere else", () => {
  const fixture = "anonl_sk_unissued_test_fixture";
  const issued = JSON.stringify({ sessionApiKey: fixture, help: "Bearer anonl_sk_..." });
  expect(bodyHasSecret(issued, true)).toBe(false);
  expect(bodyHasSecret(issued, false)).toBe(true);
  expect(bodyHasSecret(JSON.stringify({ sessionApiKey: fixture, echo: fixture }), true)).toBe(true);
  expect(bodyHasSecret('{"note":"sk\\u005ffake"}', false)).toBe(true);
  expect(bodyHasSecret("postgresql://invalid/deploy-test", false)).toBe(true);
  expect(bodyHasSecret("PRIVATE_KEY", false)).toBe(true);
  expect(headersHaveSecret(new Headers({ "x-leaked": fixture }))).toBe(true);
  expect(headersHaveSecret(new Headers({ "payment-required": btoa('{"note":"sk_fixture"}') }))).toBe(true);
});

test("a response leak fails the check and the scan without including upstream text in the transcript", async () => {
  const lines: string[] = [];
  const { c, finish } = makeChecks(parseOptions([]), line => lines.push(line), async () =>
    Response.json({ message: "sk_do_not_log_test" }));
  await c.check("Test route", async () => { await c.request("/fixture"); });
  expect(await finish()).toBe(1);
  expect(lines.filter(line => line.startsWith("FAIL"))).toHaveLength(2);
  expect(lines.join(" ")).not.toContain("sk_do_not_log_test");
});

test("an x402 status without a decodable versioned offer list fails", () => {
  const challenge = (header?: string) => new Response(null, {
    status: 402, headers: header ? { "payment-required": header } : undefined,
  });
  expect(() => paymentChallenge(challenge())).toThrow();
  expect(() => paymentChallenge(challenge(btoa('{"x402Version":2}')))).toThrow();
  expect(paymentChallenge(challenge(btoa('{"x402Version":2,"accepts":[]}')))).toContain("0 offers");
});

test("read-only mode on an older app never registers, submits a drop, writes a post or starts a swap", async () => {
  const posts: [string, string][] = [];
  const lines: string[] = [];
  const result = await runDeployCheck(["--read-only"], line => lines.push(line), async (url, init) => {
    if (init.method === "POST") posts.push([url.pathname, String(init.body)]);
    return Response.json({}, { status: 404 });
  });
  expect(result).toBe(1);
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(["/api/board/post", "{}"]);
  expect(posts[1][0]).toMatch(/^\/api\/bin\/deploy-check-absent-[a-f\d-]+\/verify$/);
  expect(JSON.parse(posts[1][1])).toEqual({ verdict: "fail", rating: 1 });
  expect(lines.at(-1)).toContain("Summary:");
});
