import { resolveAppOrigin } from "@/lib/agents/origin";
import { renderSkillMarkdown } from "@/lib/agents/skill-doc";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const configuredOrigin = Boolean(process.env.NEXT_PUBLIC_APP_URL?.trim());
  return new Response(renderSkillMarkdown(resolveAppOrigin(request)), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      // Only publicly cacheable when NEXT_PUBLIC_APP_URL pins the origin; otherwise Host-derived.
      "cache-control": configuredOrigin ? "public, max-age=300" : "private, no-store",
      ...(configuredOrigin ? {} : { vary: "Host" }),
    },
  });
}
