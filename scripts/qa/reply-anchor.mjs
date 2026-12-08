import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { webkit } from "playwright-core";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

// A reply taller than the chat feed opens on its top, not its tail: after `/scan pools` the
// visitor's message and the card's heading are at the top of the feed, and after Inspect (the
// saved WIF sample on this keyless build) the dossier's header is inside the feed viewport.
// The position then holds while the cards settle, a scroll by the reader is left alone, and a
// reply that fits still sticks to the bottom.
//   REPLY_ANCHOR_SHOTS=<dir>     also writes <REPLY_ANCHOR_LABEL or "after">-<width>x<height>-{scan,dossier}.png
//   REPLY_ANCHOR_ASSERT=0        measure and shoot only (for "before" screenshots of an older build)
//   REPLY_ANCHOR_BROWSER=webkit  run in WebKit instead of Chrome
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
const shots = process.env.REPLY_ANCHOR_SHOTS;
const label = process.env.REPLY_ANCHOR_LABEL ?? "after";
const check = process.env.REPLY_ANCHOR_ASSERT !== "0";
const browserName = process.env.REPLY_ANCHOR_BROWSER ?? "chromium";
// Matches ANCHOR_GAP_PX in src/components/shell/chat-scroll.ts.
const GAP = 8;

const browser = browserName === "webkit" ? await webkit.launch({ headless: true }) : await launch();
try {
  for (const size of SIZES) {
    const where = `${browserName} ${size.width}x${size.height}`;
    const ctx = await browser.newContext({ viewport: size });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(baseURL);
    const feed = page.getByRole("region", { name: "Chat messages" });
    const composer = page.getByRole("textbox", { name: /slash command/ });
    const send = page.getByRole("button", { name: "Send", exact: true });
    await composer.waitFor();
    await feed.locator("[data-chat-open-anchor]").last().waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(800);

    /** Where the turn that starts at message `index` sits in the feed, and where `header` is. */
    const geometry = (index, header) =>
      page.evaluate(
        ({ index, header }) => {
          const viewport = document.querySelector('[role="region"][aria-label="Chat messages"]');
          const messages = viewport.querySelectorAll("article:not(article article)");
          const v = viewport.getBoundingClientRect();
          const turn = messages[index].getBoundingClientRect();
          const reply = messages[index + 1];
          const head = header
            ? [...reply.querySelectorAll("*")].find((el) => el.children.length === 0 && el.textContent.includes(header))
            : reply.querySelector("section");
          const h = head.getBoundingClientRect();
          return {
            viewportTop: v.top,
            viewportBottom: v.bottom,
            turnTop: turn.top,
            turnHeight: viewport.scrollHeight - (turn.top - v.top + viewport.scrollTop),
            headerTop: h.top,
            headerBottom: header ? h.bottom : h.top + 1,
            scrollTop: viewport.scrollTop,
            bottomGap: viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight,
            docOverflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        },
        { index, header },
      );

    async function settle(index, header) {
      await send.waitFor();
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(800);
      return geometry(index, header);
    }

    function assertOpensOnTop(g, what) {
      const range = `viewport ${Math.round(g.viewportTop)}-${Math.round(g.viewportBottom)}`;
      assert.ok(g.turnHeight > g.viewportBottom - g.viewportTop, `${where}: ${what} is taller than the feed (${Math.round(g.turnHeight)}px)`);
      assert.ok(
        Math.abs(g.turnTop - (g.viewportTop + GAP)) < 2,
        `${where}: the visitor's message above ${what} is at the top of the feed (message top ${Math.round(g.turnTop)}, ${range})`,
      );
      assert.ok(
        g.headerTop >= g.viewportTop && g.headerBottom <= g.viewportBottom,
        `${where}: the header of ${what} is inside the feed viewport (header ${Math.round(g.headerTop)}-${Math.round(g.headerBottom)}, ${range})`,
      );
      assert.ok(g.bottomGap > 8, `${where}: the feed is not on the tail of ${what}`);
      assert.equal(g.docOverflow, false, `${where}: no horizontal page overflow`);
    }

    async function shoot(name) {
      if (!shots) return;
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `${label}-${size.width}x${size.height}-${name}.png`) });
    }

    // 1. /scan pools: taller than the feed at every size.
    const scanIndex = await feed.locator("article:not(article article)").count();
    await composer.fill("/scan pools");
    await send.click();
    await feed.locator("article:not(article article)").nth(scanIndex + 1).locator("section").first().waitFor();
    const scan = await settle(scanIndex);
    await shoot("scan");
    if (check) {
      assertOpensOnTop(scan, "the /scan pools card");
      await page.waitForTimeout(1_200);
      const later = await geometry(scanIndex);
      assert.ok(Math.abs(later.scrollTop - scan.scrollTop) < 2, `${where}: the /scan pools card stays put while it settles`);
    }

    // 2. Inspect (the saved WIF sample, the enabled one on a keyless build): the dossier.
    const dossierIndex = await feed.locator("article:not(article article)").count();
    await page.getByRole("button", { name: "Open saved WIF dossier sample (different token)", exact: true }).first().click();
    const dossierHeader = "Token dossier · saved sample (WIF)";
    await feed.locator("article:not(article article)").nth(dossierIndex + 1).getByText(dossierHeader).first().waitFor();
    const dossier = await settle(dossierIndex, dossierHeader);
    await shoot("dossier");
    if (check) {
      assertOpensOnTop(dossier, "the token dossier");
      await page.waitForTimeout(1_200);
      const later = await geometry(dossierIndex, dossierHeader);
      assert.ok(Math.abs(later.scrollTop - dossier.scrollTop) < 2, `${where}: the token dossier stays put while it settles`);

      // 3. The reader scrolls down into the dossier: nothing pulls them back to its top.
      await feed.hover();
      await page.mouse.wheel(0, 420);
      await page.waitForTimeout(1_200);
      const moved = await geometry(dossierIndex, dossierHeader);
      assert.ok(moved.scrollTop > dossier.scrollTop + 200, `${where}: the reader can scroll into the dossier (scrollTop ${Math.round(dossier.scrollTop)} -> ${Math.round(moved.scrollTop)})`);

      // The demo recorder frames cards with an instant relative scrollBy (scripts/demo/story.mjs):
      // that position must hold too.
      const framed = await feed.evaluate((el) => {
        el.scrollBy({ top: 240, behavior: "instant" });
        return el.scrollTop;
      });
      await page.waitForTimeout(1_200);
      const held = await geometry(dossierIndex, dossierHeader);
      assert.ok(Math.abs(held.scrollTop - framed) < 2, `${where}: a scripted scrollBy inside the dossier holds (scrollTop ${Math.round(framed)} -> ${Math.round(held.scrollTop)})`);

      // 4. A reply that fits still sticks to the bottom (and re-pins after the reader scrolled up).
      const shortIndex = await feed.locator("article:not(article article)").count();
      await composer.fill("/help");
      await send.click();
      await feed.locator("article:not(article article)").nth(shortIndex + 1).waitFor();
      await send.waitFor();
      await page.waitForTimeout(800);
      const short = await page.evaluate((index) => {
        const viewport = document.querySelector('[role="region"][aria-label="Chat messages"]');
        const turn = viewport.querySelectorAll("article:not(article article)")[index].getBoundingClientRect();
        const v = viewport.getBoundingClientRect();
        return {
          fits: viewport.scrollHeight - (turn.top - v.top + viewport.scrollTop) + 8 <= viewport.clientHeight,
          bottomGap: viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight,
          turnTop: turn.top - v.top,
        };
      }, shortIndex);
      if (short.fits) assert.ok(short.bottomGap < 8, `${where}: a reply that fits leaves the feed at the bottom (gap ${Math.round(short.bottomGap)}px)`);
      else assert.ok(Math.abs(short.turnTop - GAP) < 2, `${where}: a reply taller than the feed opens on its top (turn top ${Math.round(short.turnTop)}px)`);
      console.log(`  ${where}: /help reply ${short.fits ? "fits, feed at bottom" : "overflows, opens on its top"}`);
    }
    console.log(
      `${check ? "PASS" : "measured"} reply anchor ${where}: scan turn top ${Math.round(scan.turnTop - scan.viewportTop)}px, dossier header ${Math.round(dossier.headerTop)} in ${Math.round(dossier.viewportTop)}-${Math.round(dossier.viewportBottom)} (turn ${Math.round(dossier.turnHeight)}px tall)`,
    );
    await ctx.close();
  }
} catch (error) {
  await captureQaFailure("reply-anchor");
  throw error;
} finally {
  await browser.close();
}
