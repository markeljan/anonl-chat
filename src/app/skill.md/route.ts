import { resolveAppOrigin } from "@/lib/agents/origin";
import { renderSkillMarkdown } from "@/lib/agents/skill-doc";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return new Response(renderSkillMarkdown(resolveAppOrigin(request)), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
