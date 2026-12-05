import "server-only";
import { listRawBinDurable } from "@/lib/bin/store";
import { publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const { items, storageBackend } = await listRawBinDurable({
    status,
    limit: Number.isFinite(limit) ? limit : 50,
  });
  return Response.json({ items: items.map(publicView), storageBackend });
}
