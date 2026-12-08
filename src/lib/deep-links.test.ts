import { describe, expect, test } from "bun:test";

import { CHAT_QUICK_PROMPTS } from "@/components/AnOnLApp";
import sitemap from "@/app/sitemap";
import {
  allowedInitialPrompt,
  DEEP_LINK_NAMES,
  DEEP_LINK_PROMPTS,
  deepLinkHref,
  firstSearchParam,
} from "@/lib/deep-links";

describe("deep links", () => {
  test("command aliases match the chat chips", () => {
    const byLabel = Object.fromEntries(CHAT_QUICK_PROMPTS.map((item) => [item.label, item.prompt]));
    expect(byLabel["/scan pools"]).toBe(DEEP_LINK_PROMPTS.scan);
    expect(byLabel["/scout log"]).toBe(DEEP_LINK_PROMPTS.scout);
    expect(byLabel["/rwa CRCL"]).toBe(DEEP_LINK_PROMPTS.rwa);
  });

  test("board opens the existing mode query and commands pre-fill q", () => {
    expect(deepLinkHref("board")).toBe("/?mode=board");
    expect(deepLinkHref("scan")).toBe(`/?q=${DEEP_LINK_PROMPTS.scan}`);
    expect(deepLinkHref("scout")).toBe(`/?q=${DEEP_LINK_PROMPTS.scout}`);
    expect(deepLinkHref("rwa")).toBe(`/?room=rwa-stocks&q=${DEEP_LINK_PROMPTS.rwa}`);
    const rwaUrl = new URL(deepLinkHref("rwa"), "https://anonl.fun");
    expect(rwaUrl.searchParams.get("room")).toBe("rwa-stocks");
    expect(rwaUrl.searchParams.get("q")).toBe(DEEP_LINK_PROMPTS.rwa);
    expect(allowedInitialPrompt(rwaUrl.searchParams.get("q") ?? undefined)).toBe(DEEP_LINK_PROMPTS.rwa);
    expect(DEEP_LINK_NAMES).toEqual(["board", "scan", "scout", "rwa"]);
    for (const name of DEEP_LINK_NAMES) {
      const href = deepLinkHref(name);
      expect(href.startsWith("/?")).toBe(true);
      expect(href).not.toContain("//");
      expect(href).not.toMatch(/^[a-z]+:/i);
    }
  });

  test("only the three chip prompts are accepted as initial composer text", () => {
    expect(allowedInitialPrompt(DEEP_LINK_PROMPTS.scan)).toBe(DEEP_LINK_PROMPTS.scan);
    expect(allowedInitialPrompt(["/scout"])).toBe("/scout");
    expect(allowedInitialPrompt("  /rwa circle-internet-group  ")).toBe(DEEP_LINK_PROMPTS.rwa);
    expect(allowedInitialPrompt("/scan pools")).toBeUndefined();
    expect(allowedInitialPrompt("/swap 0.5 SOL to USDC")).toBeUndefined();
    expect(allowedInitialPrompt("")).toBeUndefined();
    expect(firstSearchParam(["board", "aol"])).toBe("board");
  });

  test("sitemap omits the aliases because they redirect to /", () => {
    const urls = sitemap().map((entry) => new URL(entry.url).pathname);
    expect(urls).toEqual(["/", "/llms.txt", "/skill.md"]);
    for (const name of DEEP_LINK_NAMES) {
      expect(urls).not.toContain(`/${name}`);
    }
  });
});
