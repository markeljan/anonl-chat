import { listRawBin, publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const items = listRawBin({
    status,
    limit: Number.isFinite(limit) ? limit : 50,
  }).map(publicView);
  return Response.json({ items });
}
