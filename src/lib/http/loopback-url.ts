import "server-only";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * True only for `http://127.0.0.1[:port]`, `http://localhost[:port]`, or `http://[::1][:port]`.
 * Uses `new URL` hostname (not a prefix or regex on the raw string), so
 * `http://127.0.0.1.evil.com` and `http://localhost@evil.com` are refused.
 */
export function isLoopbackHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}
