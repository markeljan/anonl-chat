// Ordinary browsers can follow the same shared link as a Solana Actions client.
export async function GET(request: Request, context: { params: Promise<{ cardId: string }> }) {
  const { cardId } = await context.params;
  const url = new URL(request.url);
  if (cardId === "launch-anonl-01") {
    url.pathname = "/";
    url.searchParams.set("room", "launchpad");
  } else {
    url.pathname = cardId === "blink-sol-usdc-live"
      ? "/api/actions/swap"
      : `/api/actions/blink/${encodeURIComponent(cardId)}`;
  }
  return Response.redirect(url, 307);
}
