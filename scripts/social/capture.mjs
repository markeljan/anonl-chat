// Raw 2x captures for the X launch-thread media kit (docs/submission/media/social/).
// Usage: node scripts/social/capture.mjs --base http://127.0.0.1:4121 --out <dir>
// Only GETs and the app's own POST /api/chat leave the browser (see ../demo/browser.mjs).
// Each card records whether it read Live or Saved sample, so alt text can say which.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openCaptureBrowser } from "../demo/browser.mjs";

const { values } = parseArgs({ options: { base: { type: "string" }, out: { type: "string" } } });
const base = new URL(values.base).href;
const out = values.out;
await mkdir(out, { recursive: true });
const origin = new URL(base).origin;
const log = {};

const browser = await openCaptureBrowser();
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1500 }, deviceScaleFactor: 2, serviceWorkers: "block",
    locale: "en-US", timezoneId: "UTC", colorScheme: "dark",
  });
  await context.route("**/*", async route => {
    const r = route.request();
    const u = new URL(r.url());
    if (["GET", "HEAD"].includes(r.method()) || (r.method() === "POST" && u.origin === origin && u.pathname === "/api/chat")) await route.continue();
    else await route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const feed = page.getByRole("region", { name: "Chat messages" });
  const composer = page.getByRole("textbox", { name: /slash command/ });

  async function newCard(send) {
    const before = await feed.locator("article").count();
    await send();
    const card = feed.locator("article").nth(before + 1).locator("section").first();
    await card.waitFor();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    await page.waitForTimeout(2500);
    return card;
  }
  async function shoot(name, card) {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1, 1);
    // The transcript clips tall cards, so grow the viewport until the card fits, then align it.
    await page.setViewportSize({ width: 1280, height: 4400 });
    await page.waitForTimeout(500);
    await card.evaluate(node => {
      const t = node.closest('[role="region"][aria-label="Chat messages"]');
      t.scrollBy({ top: node.getBoundingClientRect().top - t.getBoundingClientRect().top - 8, behavior: "instant" });
    });
    await page.waitForTimeout(300);
    const text = await card.innerText();
    log[name] = {
      label: (text.match(/\n(LIVE|PARTLY LIVE|SAVED SAMPLE[^\n]*|Saved sample[^\n]*)\n/) || [])[1] || null,
      at: new Date().toISOString(),
    };
    await card.screenshot({ path: join(out, name + ".png"), animations: "disabled", caret: "hide" });
    await writeFile(join(out, name + ".txt"), text);
    console.log(name, JSON.stringify(log[name]));
    await page.setViewportSize({ width: 1280, height: 1500 });
  }

  // 1. First screen.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.getByTestId("scout-teaser").waitFor();
  await feed.getByTestId("blink-quote-source").first().getByText(/Jupiter quote/).waitFor();
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: join(out, "first-screen.png"), animations: "disabled", caret: "hide" });
  log["first-screen"] = { at: new Date().toISOString(), teaser: await page.getByTestId("scout-teaser").getAttribute("data-source") };
  await page.setViewportSize({ width: 1280, height: 1500 });

  // 2. /scan pools.
  await page.getByRole("button", { name: /#solana-trenches/ }).click();
  const scan = await newCard(() => page.getByRole("button", { name: "/scan pools", exact: true }).click());
  await scan.getByText(/of 6 flags/).first().waitFor();
  await shoot("scan", scan);

  // 3/4. /token popcat, then Inspect the first candidate.
  const search = await newCard(async () => { await composer.fill("/token popcat"); await composer.press("Enter"); });
  await search.getByText(/^Names and tickers are not unique/).waitFor();
  await shoot("token-search", search);
  const dossier = await newCard(() => search.getByRole("button", { name: /^Inspect .* token dossier$/ }).first().click());
  await dossier.getByRole("region", { name: "Holders and traders" }).waitFor();
  await page.waitForTimeout(2000);
  await shoot("dossier", dossier);

  // 6. Plain-English swap -> Blink preview.
  const swap = await newCard(async () => { await composer.fill("buy 2 sol of bonk"); await composer.press("Enter"); });
  await swap.getByTestId("blink-quote-source").waitFor();
  await page.waitForTimeout(2000);
  await shoot("blink", swap);
} finally {
  await browser.close();
  await writeFile(join(out, "capture-log.json"), JSON.stringify(log, null, 2));
}
