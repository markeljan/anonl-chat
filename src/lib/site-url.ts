/** Production origin used when NEXT_PUBLIC_APP_URL is unset. */
export const CANONICAL_ORIGIN = "https://anonl.fun";

/**
 * Public site origin for metadata, sitemap, and robots.
 * Respects NEXT_PUBLIC_APP_URL; falls back to https://anonl.fun (not localhost).
 */
export function resolveCanonicalOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Ignore a malformed public URL and use the production default.
    }
  }
  return CANONICAL_ORIGIN;
}

export function resolveMetadataBase(): URL {
  return new URL(`${resolveCanonicalOrigin()}/`);
}
