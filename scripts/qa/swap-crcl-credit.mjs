#!/usr/bin/env node
/**
 * `/swap SOL to CRCL` CoinGecko credit check (docs/qa/GATEWAY_GROUNDING.md): keys the command into
 * the chat at each width, then records the swap card's credit line (scope + link text + href) and
 * saves a PNG of the card. Not part of `bun run qa`; run it against a keyed server.
 *
 *   node scripts/qa/swap-crcl-credit.mjs <base> <outdir> [width ...]   # default widths 1440 390
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [base, out, ...widthArgs] = process.argv.slice(2);
if (!base || !out) {
  console.error("usage: node scripts/qa/swap-crcl-credit.mjs <base> <outdir> [width ...]");
  process.exit(2);
}
const widths = widthArgs.length ? widthArgs.map(Number) : [1440, 390];
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];

try {
  for (const width of widths) {
    const mobile = width < 1024;
    const ctx = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile || undefined, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
    const feed = page.getByRole("region", { name: "Chat messages" });
    const composer = page.getByRole("textbox", { name: /slash command/ });
    const send = page.getByRole("button", { name: "Send", exact: true });
    await page.goto(base + "/");
    await composer.waitFor();
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    const before = await feed.locator("article").count();
    await composer.fill("/swap SOL to CRCL");
    await send.click();
    const reply = feed.locator("article").nth(before + 1);
    await reply.waitFor({ timeout: 90_000 });
    await send.waitFor({ timeout: 90_000 });
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const card = reply.locator("section").first();
    await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const info = await card.evaluate((root) => {
      const scope = root.querySelector('[data-testid="coingecko-credit-scope"]');
      const links = [...root.querySelectorAll("a")].filter((a) => /CoinGecko API/.test(a.textContent ?? ""));
      return {
        creditLine: scope ? scope.textContent.replace(/\s+/g, " ").trim() : null,
        links: links.map((a) => ({ text: a.textContent.trim(), href: a.getAttribute("href") })),
        estimateLine: [...root.querySelectorAll("*")].map((el) => el.textContent ?? "").find((t) => /CRCL/.test(t) && /quote|estimate|sample/i.test(t) && t.length < 160) ?? null,
      };
    });
    // A tall card under the sticky composer stitches badly on a phone: card PNG on desktop only.
    const file = mobile ? null : join(out, `swap-sol-crcl-${width}.png`);
    if (file) await card.screenshot({ path: file, animations: "disabled" });
    // The viewport with the credit line centred, as a reader sees it.
    const credit = card.getByTestId("coingecko-credit-scope");
    await credit.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const viewFile = join(out, `swap-sol-crcl-${width}-footer.png`);
    await page.screenshot({ path: viewFile, animations: "disabled" });
    const creditVisible = await credit.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
      return Boolean(top && el.contains(top));
    });
    results.push({ width, ...info, creditVisible, file, viewFile, pageErrors: errors });
    console.log(width, "credit visible on screen:", creditVisible);
    console.log(width, JSON.stringify(info));
    await ctx.close();
  }
} finally {
  await writeFile(join(out, "swap-sol-crcl.json"), JSON.stringify(results, null, 2));
  await browser.close();
}
