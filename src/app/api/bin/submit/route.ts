import "server-only";
import { readJsonObject } from "@/lib/http/read-json-object";
import { submitRawBinDurable } from "@/lib/bin/store";
import { publicView } from "@/lib/bin/vault";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const body = await readJsonObject(request);
  if (!body) return Response.json({ error: "invalid_json" }, { status: 400 });
  const title = String(body.title ?? "").trim();
  const authorAnonId = String(body.authorAnonId ?? "").trim();
  const authorHandle = String(body.authorHandle ?? "anon#0000");
  if (title.length < 2) return Response.json({ error: "title_required" }, { status: 400 });
  if (!authorAnonId)
    return Response.json({ error: "authorAnonId_required" }, { status: 400 });
  try {
    const { item, storageBackend } = await submitRawBinDurable({
      authorAnonId,
      authorHandle,
      authorWallet: typeof body.authorWallet === "string" ? body.authorWallet : undefined,
      title,
      contentType: typeof body.contentType === "string" ? (body.contentType as never) : undefined,
      payload: typeof body.payload === "string" ? body.payload : undefined,
      arweaveCid: typeof body.arweaveCid === "string" ? body.arweaveCid : undefined,
      arweaveUrl: typeof body.arweaveUrl === "string" ? body.arweaveUrl : undefined,
      assetTags: Array.isArray(body.assetTags) ? body.assetTags.map(String) : undefined,
      unlockPriceUsd:
        typeof body.unlockPriceUsd === "number" ? body.unlockPriceUsd : undefined,
      previewSummary:
        typeof body.previewSummary === "string" ? body.previewSummary : undefined,
    });
    return Response.json({ item: publicView(item), storageBackend }, { status: 201 });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "submit_failed" },
      { status: 400 },
    );
  }
}
