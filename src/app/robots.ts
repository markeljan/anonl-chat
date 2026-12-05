import type { MetadataRoute } from "next";

import { resolveCanonicalOrigin } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  const origin = resolveCanonicalOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
