import { redirect } from "next/navigation";

/** Path aliases that land on `/` with Board open or a command chip pre-filled. */
export const DEEP_LINK_NAMES = ["board", "scan", "scout", "rwa"] as const;
export type DeepLinkName = (typeof DEEP_LINK_NAMES)[number];

/** Exact composer text for `/scan`, `/scout`, and `/rwa`. Matches `CHAT_QUICK_PROMPTS`. */
export const DEEP_LINK_PROMPTS = {
  scan: "/scan new solana pools",
  scout: "/scout",
  rwa: "/rwa circle-internet-group",
} as const;

export type DeepLinkPrompt = (typeof DEEP_LINK_PROMPTS)[keyof typeof DEEP_LINK_PROMPTS];

const DEEP_LINK_HREFS: Record<DeepLinkName, string> = {
  board: "/?mode=board",
  scan: `/?q=${DEEP_LINK_PROMPTS.scan}`,
  scout: `/?q=${DEEP_LINK_PROMPTS.scout}`,
  rwa: `/?room=rwa-stocks&q=${DEEP_LINK_PROMPTS.rwa}`,
};

const ALLOWED_PROMPTS = new Set<string>(Object.values(DEEP_LINK_PROMPTS));

export function firstSearchParam(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function allowedInitialPrompt(value: string | string[] | undefined): DeepLinkPrompt | undefined {
  const q = firstSearchParam(value);
  if (!q || !ALLOWED_PROMPTS.has(q)) return undefined;
  return q as DeepLinkPrompt;
}

export function deepLinkHref(name: DeepLinkName): string {
  return DEEP_LINK_HREFS[name];
}

export function redirectToDeepLink(name: DeepLinkName): never {
  redirect(deepLinkHref(name));
}
