import { renderLlmsTxt } from "@/lib/agents/llms-txt";
import { resolveAppOrigin } from "@/lib/agents/origin";

export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return new Response(renderLlmsTxt(resolveAppOrigin(request)), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
