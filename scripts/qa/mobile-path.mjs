#!/usr/bin/env bun
/**
 * Judge path on a phone-sized viewport (docs/qa/MOBILE_PATH.md).
 *
 * Replays: first screen → /scan pools chip → Inspect on the first row (token dossier) → /scout log
 * (scrolled through the scorecard) → #rwa-stocks seeded card → two free-text prompts → /scan and
 * /scout as direct URLs → "Board + Terminal" mode.
 *
 * Fails on horizontal page overflow, a card wider than the viewport, text cut off at a message
 * bubble's edge, the composer off screen, or a
 * console error / uncaught page error at any step. Buttons under 40 px are reported, not failed.
 *
 * Default (as wired into `bun run qa`): Chromium (Chrome channel) at 390x844 against QA_BASE_URL.
 * Options (for the cross-browser pass, emulation only — not a real device):
 *   MOBILE_PATH_BROWSER=chromium|webkit|firefox   MOBILE_PATH_VIEWPORT=390x844
 *   MOBILE_PATH_SHOTS=<dir>  (one PNG per step)   MOBILE_PATH_LABEL=<prefix for the PNGs>
 *   MOBILE_PATH_REPORT=<file.json>                (per-step measurements)
 *   MOBILE_PATH_SOFT=1                            (report failures, do not stop)
 */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { firefox, webkit } from "playwright-core";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

const browserName = process.env.MOBILE_PATH_BROWSER ?? "chromium";
const [width, height] = (process.env.MOBILE_PATH_VIEWPORT ?? "390x844").split("x").map(Number);
const shots = process.env.MOBILE_PATH_SHOTS;
const label = process.env.MOBILE_PATH_LABEL ?? `${browserName}-${width}`;
const reportPath = process.env.MOBILE_PATH_REPORT;
/** MOBILE_PATH_SOFT=1: print FAIL lines and keep going (to capture a whole "before" pass). */
const soft = process.env.MOBILE_PATH_SOFT === "1";
const mobile = width < 1024;

function launchBrowser() {
  if (browserName === "webkit") return webkit.launch({ headless: true });
  if (browserName === "firefox") return firefox.launch({ headless: true });
  return launch();
}

const browser = await launchBrowser();
const steps = [];
let stepIndex = 0;
try {
  const ctx = await browser.newContext({
    viewport: { width, height },
    // Touch + mobile UA only where the engine supports it (Firefox has no isMobile).
    ...(browserName !== "firefox" && mobile ? { hasTouch: true, isMobile: browserName === "chromium" } : {}),
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20_000);
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message.slice(0, 300)}`));

  const feed = page.getByRole("region", { name: "Chat messages" });
  const composer = page.getByRole("textbox", { name: /slash command/ });
  const sendButton = page.getByRole("button", { name: "Send", exact: true });

  async function settle(ms = 600) {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(ms);
  }

  async function measure() {
    return page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const doc = document.documentElement;
      const wideCards = [];
      for (const el of document.querySelectorAll("article, section, li, table, pre, [role=region]")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        // Ignore elements inside a horizontal scroller (chip rows, tables built to scroll).
        let p = el.parentElement;
        let clipped = false;
        while (p && p !== document.body) {
          const s = getComputedStyle(p);
          if (s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowX === "hidden" || s.overflowX === "clip") {
            const pr = p.getBoundingClientRect();
            if (pr.right <= vw + 1 && pr.left >= -1) { clipped = true; break; }
          }
          p = p.parentElement;
        }
        if (clipped) continue;
        if (r.right > vw + 1 || r.left < -1) {
          wideCards.push(`${el.tagName.toLowerCase()}${el.getAttribute("aria-label") ? `[${el.getAttribute("aria-label")}]` : ""} ${Math.round(r.left)}..${Math.round(r.right)}`);
        }
      }
      // Text running past its message bubble (the feed clips it, so it is cut off, not scrollable).
      const clippedText = [];
      for (const article of document.querySelectorAll('[aria-label="Chat messages"] article')) {
        const a = article.getBoundingClientRect();
        if (a.height === 0 || a.bottom < 0 || a.top > vh) continue;
        for (const el of article.querySelectorAll("p, span, h2, h3, a, button, dd, li")) {
          // The text's own box: a block keeps its width while a long unbroken token spills out of it.
          const range = document.createRange();
          range.selectNodeContents(el);
          const r = range.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || r.right <= a.right + 1) continue;
          let p = el.parentElement;
          let scroller = false;
          while (p && p !== article) {
            const ox = getComputedStyle(p).overflowX;
            if (ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") { scroller = true; break; }
            p = p.parentElement;
          }
          if (!scroller) clippedText.push(`${(el.textContent || "").trim().slice(0, 40)} (+${Math.round(r.right - a.right)}px)`);
        }
      }
      const smallButtons = [];
      for (const el of document.querySelectorAll("button, [role=button], [role=tab]")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > vh) continue;
        if (getComputedStyle(el).visibility === "hidden") continue;
        if (r.height < 40) {
          const name = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50);
          smallButtons.push(`${name} (${Math.round(r.height)}px)`);
        }
      }
      const box = document.querySelector('textarea, input[aria-label*="slash command"], [aria-label*="slash command"]');
      const c = box?.getBoundingClientRect();
      return {
        scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
        innerWidth: vw,
        horizontalOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) > vw,
        wideCards: [...new Set(wideCards)].slice(0, 8),
        clippedText: [...new Set(clippedText)].slice(0, 8),
        smallButtons: [...new Set(smallButtons)].slice(0, 20),
        composer: c && c.height > 0 ? { top: Math.round(c.top), bottom: Math.round(c.bottom), onScreen: c.top >= 0 && c.bottom <= vh } : null,
      };
    });
  }

  async function step(name, { composerExpected = true } = {}) {
    stepIndex += 1;
    const file = `${label}-${String(stepIndex).padStart(2, "0")}-${name}.png`;
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: join(shots, file) });
    }
    const m = await measure();
    const errors = consoleErrors.splice(0);
    const record = { step: stepIndex, name, browser: browserName, width, height, file: shots ? file : null, ...m, consoleErrors: errors };
    steps.push(record);
    const where = `${browserName} ${width}x${height} step ${stepIndex} ${name}`;
    console.log(
      `${m.horizontalOverflow || m.wideCards.length || m.clippedText.length || errors.length ? "FAIL" : "ok  "} ${where}` +
        (m.smallButtons.length ? ` · small buttons: ${m.smallButtons.join(", ")}` : ""),
    );
    if (soft) return;
    assert.equal(m.horizontalOverflow, false, `${where}: horizontal page overflow (scrollWidth ${m.scrollWidth} > ${m.innerWidth})`);
    assert.deepEqual(m.wideCards, [], `${where}: element wider than the viewport`);
    assert.deepEqual(m.clippedText, [], `${where}: text runs past its message bubble and is cut off`);
    assert.deepEqual(errors, [], `${where}: console errors`);
    if (composerExpected) assert.ok(m.composer?.onScreen, `${where}: composer is on screen (${JSON.stringify(m.composer)})`);
  }

  /** Run something that appends a prompt + reply and return the reply article (keyless replies may be text only). */
  async function reply(action) {
    const n = await feed.locator("article").count();
    await action();
    const result = feed.locator("article").nth(n + 1);
    await result.waitFor();
    await sendButton.waitFor();
    return result;
  }

  async function scrollFeedTo(locator) {
    // Scroll the message viewport only (scrollIntoView would also shift overflow-hidden ancestors,
    // which a finger cannot do, and produce misleading screenshots).
    await locator.evaluate((el) => {
      const vp = el.closest('[role="region"][aria-label="Chat messages"]');
      if (!vp) return;
      vp.scrollTop += el.getBoundingClientRect().top - vp.getBoundingClientRect().top - 8;
    });
    await page.waitForTimeout(300);
  }

  /** Page the message viewport through a tall card (at most 4 screens), one screenshot per page. */
  async function scrollThrough(card, name) {
    const { pageHeight, cardBottom } = await card.evaluate((el) => {
      const vp = el.closest('[role="region"][aria-label="Chat messages"]');
      const v = vp.getBoundingClientRect();
      return { pageHeight: Math.max(200, vp.clientHeight - 60), cardBottom: el.getBoundingClientRect().bottom - v.bottom };
    });
    const pages = Math.min(4, Math.max(0, Math.ceil(cardBottom / pageHeight)));
    for (let i = 1; i <= pages; i += 1) {
      await feed.evaluate((vp, dy) => vp.scrollBy(0, dy), pageHeight);
      await page.waitForTimeout(300);
      await step(`${name}-${i}`);
    }
  }

  // 1. First screen.
  await page.goto(baseURL);
  await composer.waitFor();
  await settle(800);
  await step("first-screen");

  // 2. /scan pools chip.
  const scan = await reply(() => page.getByRole("button", { name: "/scan pools", exact: true }).click());
  await settle();
  await scrollFeedTo(scan);
  await step("scan-pools");

  // 3. Inspect on the first row → token dossier.
  const dossier = await reply(() => scan.getByRole("button", { name: /^Inspect .* token dossier$/ }).first().click());
  await settle();
  await scrollFeedTo(dossier);
  await step("token-dossier");

  // 4. /scout log, scrolled through the scorecard.
  const chip = page.getByRole("button", { name: "/scout log", exact: true });
  const scout = await reply(() => chip.click());
  await settle();
  await scrollFeedTo(scout);
  await step("scout-log-top");
  await scrollThrough(scout, "scout-log-scroll");

  // 5. #rwa-stocks and its seeded card.
  if (mobile) await page.getByRole("tab", { name: /^Rooms/ }).click();
  await page.getByRole("button", { name: /#rwa-stocks/ }).click();
  if (mobile && (await page.getByRole("tab", { name: /^Chat/ }).getAttribute("aria-selected")) !== "true") {
    await page.getByRole("tab", { name: /^Chat/ }).click();
  }
  await feed.getByText("*** You are in #rwa-stocks.", { exact: false }).waitFor();
  const seeded = page.getByTestId("seeded-card-label").last();
  await seeded.waitFor();
  await settle(1_200);
  await scrollFeedTo(seeded);
  await step("rwa-stocks-card");
  await scrollThrough(seeded.locator("xpath=.."), "rwa-stocks-scroll");

  // 6. Free text.
  for (const [slug, text] of [["safest-new-pool", "whats the safest new pool"], ["buy-bonk", "buy 2 sol of bonk"]]) {
    const answer = await reply(async () => {
      await composer.fill(text);
      await sendButton.click();
    });
    await settle();
    await scrollFeedTo(answer);
    await step(`free-text-${slug}`);
  }

  // 7. Direct URLs.
  for (const path of ["scan", "scout"]) {
    await page.goto(`${baseURL}/${path}`);
    await composer.waitFor();
    await settle(800);
    await step(`direct-${path}`);
  }

  // 8. Board + Terminal mode.
  await page.getByRole("group", { name: "Interface mode" }).getByRole("button", { name: /Board/ }).click();
  await page.getByRole("region", { name: "Board and terminal console" }).waitFor();
  await settle(1_200);
  await step("board-terminal", { composerExpected: false });

  const failed = steps.filter((s) => s.horizontalOverflow || s.wideCards.length || s.clippedText.length || s.consoleErrors.length);
  if (soft && failed.length) console.log(`SOFT mobile path ${browserName} ${width}x${height}: ${failed.length} step(s) with defects`);
  else console.log(`PASS mobile path ${browserName} ${width}x${height}: ${steps.length} steps, no overflow, no console errors`);
  await ctx.close();
} catch (error) {
  await captureQaFailure("mobile-path");
  throw error;
} finally {
  if (reportPath) await writeFile(reportPath, JSON.stringify(steps, null, 2));
  await browser.close();
}
