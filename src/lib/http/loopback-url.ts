import "server-only";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
/** Literal authority check before WHATWG URL IPv4 canonicalization (blocks decimal/hex/octal/short IPs, userinfo, and look-alikes). */
const LITERAL_LOOPBACK_AUTHORITY = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(?:\/|$)/i;

/**
 * True only for `http://127.0.0.1[:port]`, `http://localhost[:port]`, or `http://[::1][:port]`
 * with no userinfo, query string, or fragment. Uses both a literal authority check (so decimal,
 * hex, octal, or short IPv4 notations like `http://2130706433` or `http://127.1` are refused)
 * and `new URL` parsing (so look-alike hosts like `localhost.evil.com` or `127.0.0.1@evil.com`
 * are refused).
 */
export function isLoopbackHttpUrl(raw: string): boolean {
  if (!LITERAL_LOOPBACK_AUTHORITY.test(raw)) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === "http:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      LOOPBACK_HOSTS.has(url.hostname)
    );
  } catch {
    return false;
  }
}
