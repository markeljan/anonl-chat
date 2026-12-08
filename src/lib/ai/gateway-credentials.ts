import "server-only";

/**
 * Presence check for Vercel AI Gateway credentials. Never returns or logs the
 * credential itself.
 *
 * On Vercel, a running function does not get `process.env.VERCEL_OIDC_TOKEN`
 * (that variable exists only at build time and after `vercel env pull`).
 * The runtime token arrives on each request as the `x-vercel-oidc-token`
 * header, which the AI SDK gateway provider reads on its own. So the request
 * headers have to be part of this check, or production always falls back.
 */
export const VERCEL_OIDC_HEADER = "x-vercel-oidc-token";

export function hasGatewayCredentials(
  requestHeaders?: Pick<Headers, "get">,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.AI_GATEWAY_API_KEY?.trim() ||
      env.VERCEL_OIDC_TOKEN?.trim() ||
      requestHeaders?.get(VERCEL_OIDC_HEADER)?.trim(),
  );
}
