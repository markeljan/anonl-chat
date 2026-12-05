import { publicBoardPreview } from "@/lib/board/public-preview";

export function GET() {
  return Response.json(publicBoardPreview, {
    headers: { "Cache-Control": "public, max-age=300", "X-Data-Freshness": "saved_sample" },
  });
}
