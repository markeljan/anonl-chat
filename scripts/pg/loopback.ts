/** Throwaway-database helpers refuse anything that is not a loopback Postgres URL. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLoopbackPostgresUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") && LOOPBACK_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function assertLoopbackPostgresUrl(url: string | undefined): string {
  if (!isLoopbackPostgresUrl(url)) {
    throw new Error("Refusing a database that is not on localhost: these helpers only run against a throwaway local cluster.");
  }
  return url;
}
