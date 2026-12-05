import { requireBoardGrant } from "@/lib/board/access";

export async function GET(request: Request) {
  const result = await requireBoardGrant(request);
  if (result instanceof Response) return result;
  return Response.json({ grant: result.grant }, { headers: result.headers });
}

export const POST = GET;
