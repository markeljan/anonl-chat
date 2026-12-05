import "server-only";
import type { BoardAccessGrant } from "@/contracts/board";

const cookieName = "anonl_bin_grant";

// A browser can hold a separate HttpOnly cookie for each purchased drop.
export function binGrantCookie(request: Request) {
  return request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
}

export function rememberBinGrant(response: Response, request: Request, id: string, grant: BoardAccessGrant) {
  const path = "/api/bin/" + encodeURIComponent(id) + "/unlock";
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  response.headers.set("Set-Cookie", cookieName + "=" + grant.grantId + "; Path=" + path +
    "; HttpOnly; SameSite=Strict; Expires=" + new Date(grant.expiresAt).toUTCString() + secure);
  return response;
}
