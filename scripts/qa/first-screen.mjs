import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

// First screen: the chat opens on the top of the last seeded card (not its tail), the scout strip
// stays above the composer, and once the visitor sends something the feed follows the new turn:
// at the bottom when it fits, on its top when the reply is taller than the feed.
// FIRST_SCREEN_SHOTS=<dir> also writes <FIRST_SCREEN_LABEL or "after">-<width>x<height>.png.
// #whale-tape at 390x844: the room card sits under pulse lines that grow after first paint, where
// Chromium's native scroll anchoring used to unpin the first screen (it landed on the card's tail).
const CASES = [
  { width: 390, height: 844, room: null },
  { width: 1280, height: 800, room: null },
  { width: 390, height: 844, room: "whale-tape" },
];
const shots = process.env.FIRST_SCREEN_SHOTS;
const label = process.env.FIRST_SCREEN_LABEL ?? "after";
const assertAnchor = process.env.FIRST_SCREEN_ASSERT !== "0";

const browser = await launch();
try {
  for (const { room, ...size } of CASES) {
    const ctx = await browser.newContext({ viewport: size });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(room ? `${baseURL}/?room=${room}` : baseURL);
    const feed = page.getByRole("region", { name: "Chat messages" });
    const composer = page.getByRole("textbox", { name: /slash command/ });
    await composer.waitFor();
    const lastSeeded = feed.locator("[data-chat-open-anchor]").last();
    await lastSeeded.waitFor();
    // Let the seeded cards finish their own loading (the swap card fetches a quote) and settle.
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(800);
    // The scout strip is a #solana-trenches feature.
    if (!room) await page.getByRole("region", { name: "Latest from the scout" }).waitFor();

    const geometry = () =>
      page.evaluate(() => {
        const viewport = document.querySelector('[role="region"][aria-label="Chat messages"]');
        const anchors = viewport.querySelectorAll("[data-chat-open-anchor]");
        const anchor = anchors[anchors.length - 1];
        const strip = document.querySelector('[aria-label="Latest from the scout"]');
        const v = viewport.getBoundingClientRect();
        const a = anchor?.getBoundingClientRect();
        const s = strip?.getBoundingClientRect();
        return {
          viewportTop: v.top, viewportBottom: v.bottom,
          anchorTop: a ? a.top : null,
          stripVisible: Boolean(s && s.height > 0 && s.top >= 0 && s.bottom <= window.innerHeight),
          bottomGap: viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight,
          docOverflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });

    const first = await geometry();
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `${label}-${room ? `${room}-` : ""}${size.width}x${size.height}.png`) });
    }
    const where = `${room ? `#${room} ` : ""}${size.width}x${size.height}`;
    if (assertAnchor) {
      assert.ok(first.anchorTop !== null, `${where}: last seeded card found`);
      assert.ok(
        first.anchorTop >= first.viewportTop - 1 && first.anchorTop < first.viewportBottom - 40,
        `${where}: top edge of the last seeded card is inside the message viewport (card top ${Math.round(first.anchorTop)}, viewport ${Math.round(first.viewportTop)}-${Math.round(first.viewportBottom)})`,
      );
      if (!room) assert.ok(first.stripVisible, `${where}: "Latest from the scout" strip is visible above the composer`);
      assert.equal(first.docOverflow, false, `${where}: no horizontal page overflow`);
      // Still there once late layout (images, quotes) has settled.
      await page.waitForTimeout(1_500);
      const later = await geometry();
      assert.ok(Math.abs(later.anchorTop - first.anchorTop) < 2, `${where}: first screen stays put while it settles`);
    }

    // After the visitor sends one message, the feed follows the newest message again.
    const before = await feed.locator("article").count();
    await composer.fill("/scan new solana pools");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await feed.locator("article").nth(before + 1).locator("section").first().waitFor();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    await page.waitForTimeout(800);
    const after = await geometry();
    if (shots) await page.screenshot({ path: join(shots, `${label}-${where}-sent.png`) });
    if (assertAnchor) {
      assert.equal(after.anchorTop, null, `${where}: the open anchor is gone once the visitor sent something`);
      // The feed follows the new turn (the visitor's message and its reply): at the bottom when the
      // turn fits, and on the top of the turn when it is taller than the feed (scripts/qa/reply-anchor.mjs).
      const turn = await page.evaluate(() => {
        const viewport = document.querySelector('[role="region"][aria-label="Chat messages"]');
        const messages = viewport.querySelectorAll("article:not(article article)");
        const top = messages[messages.length - 2].getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        return { top, fits: viewport.scrollHeight - (top + viewport.scrollTop) + 8 <= viewport.clientHeight };
      });
      if (turn.fits) assert.ok(after.bottomGap < 8, `${where}: after sending, the feed is at the bottom (gap ${Math.round(after.bottomGap)}px)`);
      else assert.ok(Math.abs(turn.top - 8) < 2, `${where}: after sending, a reply taller than the feed opens on the top of the new turn (turn top ${Math.round(turn.top)}px, bottom gap ${Math.round(after.bottomGap)}px)`);
    }
    console.log(`${assertAnchor ? "PASS" : "measured"} first screen ${where}: card top ${Math.round(first.anchorTop ?? -1)} in ${Math.round(first.viewportTop)}-${Math.round(first.viewportBottom)}, bottom gap after send ${Math.round(after.bottomGap)}px`);
    await ctx.close();
  }
} catch (error) {
  await captureQaFailure("first-screen");
  throw error;
} finally {
  await browser.close();
}
