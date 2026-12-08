/** Only locally authored diagnostics may reach the transcript. */
export class CheckFailure extends Error {}

export interface DeployChecks {
  base: URL;
  readOnly: boolean;
  expectPostgres: boolean;
  expectSamples: boolean;
  request: (path: string, init?: RequestInit) => Promise<Response>;
  image: (url: URL) => Promise<Response>;
  check: (name: string, run: () => Promise<string | void>) => Promise<void>;
  skip: (name: string, reason: string) => void;
}

export function parseOptions(args: string[]) {
  let base = new URL("http://localhost:3000");
  let readOnly = false;
  let expectSamples = false;
  let forcePostgres = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--") continue;
    if (flag === "--read-only") readOnly = true;
    else if (flag === "--expect-samples" || flag === "--no-live") expectSamples = true;
    // A local origin backed by a (throwaway) Postgres, e.g. scripts/rehearse-deploy.ts.
    else if (flag === "--expect-postgres") forcePostgres = true;
    else if (flag === "--base") {
      const url = URL.parse(args[++i] ?? "");
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
          url.pathname !== "/" || url.search || url.hash) throw new CheckFailure("Expected an HTTP(S) origin for --base");
      base = url;
    } else {
      throw new CheckFailure("Unknown option. Use --base ORIGIN, --read-only, --expect-samples and/or --expect-postgres");
    }
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (!local && base.protocol !== "https:") throw new CheckFailure("Use HTTPS for a remote deploy check");
  return { base, readOnly, expectPostgres: !local || forcePostgres, expectSamples };
}

// A bare documented prefix such as "anonl_sk_..." is not a credential.
export function hasSecret(text: string): boolean {
  return /(?:\b|_)sk[_-][A-Za-z0-9_-]+|postgres(?:ql)?:\/\/|private_key|-----BEGIN [^-]*PRIVATE KEY-----/i.test(text);
}

const sessionKey = /^anonl_sk_[A-Za-z0-9_-]{16,128}$/;
export function bodyHasSecret(text: string, registration: boolean): boolean {
  // Registration intentionally issues one new credential. Inspect everything else,
  // including another occurrence of the same credential in the response.
  if (registration) {
    const field = /"sessionApiKey"\s*:\s*"(anonl_sk_[A-Za-z0-9_-]+)"/;
    const match = field.exec(text);
    if (match && sessionKey.test(match[1])) {
      try {
        if (JSON.parse(text)?.sessionApiKey === match[1]) text = text.replace(field, '"sessionApiKey":""');
      } catch { /* A malformed registration reply gets the ordinary scan. */ }
    }
  }
  if (hasSecret(text)) return true;
  // Also detect credentials hidden by JSON string escaping, including nested data.
  if (/\\[u/]/.test(text)) {
    return hasSecret(text.replace(/\\u([\da-f]{4})/gi, (_, code: string) =>
      String.fromCharCode(parseInt(code, 16))).replaceAll("\\/", "/"));
  }
  return false;
}

export function headersHaveSecret(headers: Headers) {
  for (const [name, value] of headers) {
    if (hasSecret(name) || hasSecret(value)) return true;
    if (name.toLowerCase() === "payment-required" && hasSecret(Buffer.from(value, "base64").toString())) return true;
  }
  return false;
}

async function responseBytes(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.length;
      if (length > 8 * 1024 * 1024) {
        await reader.cancel();
        throw new CheckFailure("response exceeds the 8 MiB inspection limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function safeDiagnostic(text: string) {
  return !hasSecret(text) && !Array.from(text).some(char => char.charCodeAt(0) < 32);
}

export type FetchDeploy = (url: URL, init: RequestInit) => Promise<Response>;

export function makeChecks(options: ReturnType<typeof parseOptions>, output: (line: string) => void, fetcher: FetchDeploy = fetch) {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let scanned = 0;
  let flagged = 0;
  let incomplete = 0;

  async function inspect(url: URL, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetcher(url, { ...init, redirect: "manual", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(30_000) });
    } catch { throw new CheckFailure("request failed or timed out"); }
    const headerLeak = headersHaveSecret(res.headers);
    const registration = url.pathname === "/api/agents/register" && init.method === "POST" && res.ok;
    let bytes: Buffer;
    try { bytes = await responseBytes(res); }
    catch {
      incomplete++;
      if (headerLeak) flagged++;
      throw new CheckFailure("could not fully inspect response");
    }
    scanned++;
    if (headerLeak || bodyHasSecret(bytes.toString("utf8"), registration)) {
      flagged++;
      throw new CheckFailure("credential-like value detected in response (redacted)");
    }
    return new Response(res.body === null ? null : new Uint8Array(bytes), { status: res.status, headers: res.headers });
  }

  const c: DeployChecks = {
    ...options,
    async request(path, init) {
      const url = new URL(path, options.base);
      if (url.origin !== options.base.origin || url.username || url.password) throw new CheckFailure("unexpected request origin");
      return inspect(url, init);
    },
    async image(url) {
      if ((url.origin !== options.base.origin && url.origin !== "https://anonl.fun") || url.username || url.password) {
        throw new CheckFailure("unexpected image origin");
      }
      return inspect(url);
    },
    async check(name, run) {
      try {
        const detail = await run();
        if (detail && !safeDiagnostic(detail)) throw new CheckFailure("unsafe diagnostic omitted");
        output(`ok   ${name}${detail ? " — " + detail : ""}`);
        passed++;
      } catch (error) {
        const detail = error instanceof CheckFailure && safeDiagnostic(error.message)
          ? error.message : "unexpected response or request failure";
        output(`FAIL ${name} — ${detail}`);
        failed++;
      }
    },
    skip(name, reason) {
      const detail = safeDiagnostic(reason) ? reason : "omitted";
      output(`skip ${name} — ${detail}`);
      skipped++;
    },
  };

  return {
    c,
    async finish() {
      await c.check("Response body and header credential scan", async () => {
        if (flagged || incomplete || !scanned) throw new CheckFailure(`${flagged} flagged, ${incomplete} incomplete, ${scanned} inspected`);
        return `${scanned} responses inspected`;
      });
      const mode = options.readOnly ? "read-only" : "writes enabled";
      if (options.expectSamples) {
        output(`Summary: ${passed} ok, ${failed} FAIL, ${skipped} skipped (${mode}, expect-samples)`);
      } else {
        output(`Summary: ${passed} ok, ${failed} FAIL (${mode})`);
      }
      return failed ? 1 : 0;
    },
  };
}
