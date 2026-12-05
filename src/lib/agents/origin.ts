export const AGENT_CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, Authorization, Accept, MCP-Protocol-Version, Mcp-Session-Id",
};

/** Public app origin for onboarding links. Never reads secret env vars. */
export function resolveAppOrigin(request?: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {
      // Ignore a malformed request URL and use the local default.
    }
  }
  return "http://localhost:3000";
}
