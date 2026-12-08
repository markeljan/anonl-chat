#!/usr/bin/env bun
/**
 * Judge path on a phone-sized viewport (docs/qa/MOBILE_PATH.md, docs/qa/PHONE_TAP_TARGETS.md).
 *
 * Replays: first screen → /scan pools chip → Inspect on the first row (token dossier) → /scout log
 * (scrolled through the scorecard) → #rwa-stocks seeded card → two free-text prompts → /scan and
 * /scout as direct URLs → the five quick-action dialogs (Onboard, Referrals, Launchpad, Vault,
 * Pay) → "Board + Terminal" mode (both Board and Terminal tabs).
 *
 * Fails on horizontal page overflow, a card wider than the viewport, text cut off at a message
 * bubble's edge, the composer off screen, an unscrollable tall dialog, a console error / uncaught
 * page error, or any visible interactive control below 40×40 CSS px on mobile viewports (<1024 px)
 * outside ACCEPTED_SMALL_TARGETS.
 *
 * Default (as wired into `bun run qa`): Chromium (Chrome channel) at 390x844 against QA_BASE_URL.
 * Options (for the cross-browser / Privy pass, emulation only — not a real device):
 *   MOBILE_PATH_BROWSER=chromium|webkit|firefox   MOBILE_PATH_VIEWPORT=390x844
 *   MOBILE_PATH_SHOTS=<dir>  (one PNG per step)   MOBILE_PATH_LABEL=<prefix for the PNGs>
 *   MOBILE_PATH_REPORT=<file.json>                (per-step measurements)
 *   MOBILE_PATH_SOFT=1                            (report failures, do not stop)
 *   MOBILE_PATH_PRIVY=1 | NEXT_PUBLIC_PRIVY_APP_ID=<id>  (assert enabled "Connect Solana wallet")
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
/** MOBILE_PATH_PRIVY=1 (or NEXT_PUBLIC_PRIVY_APP_ID set): assert enabled Privy wallet button. */
const expectPrivy = process.env.MOBILE_PATH_PRIVY === "1" || Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID);
const mobile = width < 1024;
const MIN_TAP_PX = 40;

/**
 * Named allowlist for interactive controls intentionally accepted below 40×40 CSS px on phones
 * (documented in docs/qa/PHONE_TAP_TARGETS.md). Every other control on <1024 px fails.
 */
const ACCEPTED_SMALL_TARGETS = [
  {
    id: "wterm-hidden-textarea",
    reason: "@wterm/react internal cursor-positioned IME textarea; tapping anywhere on .wterm focuses it",
    match: (c) => c.tag === "textarea" && c.ariaLabel === "Terminal" && c.inWterm,
  },
  {
    id: "wrapped-checkbox-input",
    reason: "16×16 checkbox indicator wrapped inside a >=40×40 <label> tap target",
    match: (c) => c.tag === "input" && c.inputType === "checkbox" && c.labelWidth >= MIN_TAP_PX && c.labelHeight >= MIN_TAP_PX,
  },
];

function allowlistMatch(control) {
  return ACCEPTED_SMALL_TARGETS.find((entry) => entry.match(control))?.id ?? null;
}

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
  if (expectPrivy) {
    // Keep placeholder Privy app IDs offline and deterministic.
    await page.route("**/*privy.io/**", (route) => route.abort());
    await page.route("**/*walletconnect.com/**", (route) => route.abort());
  }
  const consoleErrors = [];
  let allowExpected402 = false;
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text().slice(0, 300);
    // Opening Universal Pay probes /api/x402/board which intentionally replies HTTP 402.
    if (allowExpected402 && /status of 402\b/.test(text)) return;
    consoleErrors.push(text);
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
      const openDialogs = [...document.querySelectorAll("dialog[open]")];
      const activeDialog = openDialogs[openDialogs.length - 1] ?? null;
      const scope = activeDialog ?? document;
      const INTERACTIVE_SEL = [
        "button",
        "a[href]",
        'input:not([type="hidden"])',
        "select",
        "textarea",
        "summary",
        '[role="button"]',
        '[role="tab"]',
        '[role="switch"]',
      ].join(", ");
      const rawSmallControls = [];
      for (const el of scope.querySelectorAll(INTERACTIVE_SEL)) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        // Skip sr-only controls and off-screen scrolled rows when inspecting the full document.
        if (r.width <= 1.5 && r.height <= 1.5) continue;
        if (!activeDialog && (r.bottom < 0 || r.top > vh)) continue;
        if (r.width < 40 || r.height < 40) {
          const ariaLabel = el.getAttribute("aria-label") || "";
          const name = (ariaLabel || el.textContent || el.getAttribute("placeholder") || el.getAttribute("title") || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 50);
          const lbl = el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio") ? el.closest("label") : null;
          const lr = lbl ? lbl.getBoundingClientRect() : null;
          rawSmallControls.push({
            tag: el.tagName.toLowerCase(),
            inputType: el.tagName === "INPUT" ? el.type : null,
            ariaLabel,
            name,
            width: Math.round(r.width * 10) / 10,
            height: Math.round(r.height * 10) / 10,
            inWterm: Boolean(el.closest(".wterm")),
            labelWidth: lr ? Math.round(lr.width * 10) / 10 : 0,
            labelHeight: lr ? Math.round(lr.height * 10) / 10 : 0,
          });
        }
      }
      let dialogCheck = null;
      if (activeDialog) {
        const dr = activeDialog.getBoundingClientRect();
        const needsScroll = activeDialog.scrollHeight > activeDialog.clientHeight + 2;
        let canScroll = !needsScroll;
        if (needsScroll) {
          const before = activeDialog.scrollTop;
          activeDialog.scrollTop = before + 24;
          canScroll = activeDialog.scrollTop > before;
          activeDialog.scrollTop = before;
        }
        dialogCheck = {
          overflowX: activeDialog.scrollWidth > activeDialog.clientWidth + 1,
          tallerThanViewport: dr.height > vh + 1,
          stuckScroll: needsScroll && !canScroll,
          scrollHeight: activeDialog.scrollHeight,
          clientHeight: activeDialog.clientHeight,
        };
      }
      const box = document.querySelector('textarea, input[aria-label*="slash command"], [aria-label*="slash command"]');
      const c = box?.getBoundingClientRect();
      return {
        scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
        innerWidth: vw,
        horizontalOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) > vw,
        wideCards: [...new Set(wideCards)].slice(0, 8),
        clippedText: [...new Set(clippedText)].slice(0, 8),
        rawSmallControls,
        dialogCheck,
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
    const smallButtons = [];
    const allowedSmallButtons = [];
    for (const c of m.rawSmallControls) {
      const desc = `${c.tag}:"${c.name}" (${c.width}x${c.height}px)`;
      const matched = allowlistMatch(c);
      if (matched) allowedSmallButtons.push(`${desc}[${matched}]`);
      else smallButtons.push(desc);
    }
    const uniqueSmall = [...new Set(smallButtons)].slice(0, 20);
    const uniqueAllowed = [...new Set(allowedSmallButtons)].slice(0, 10);
    const dialogFailed = Boolean(m.dialogCheck && (m.dialogCheck.overflowX || m.dialogCheck.tallerThanViewport || m.dialogCheck.stuckScroll));
    const tapFailed = mobile && uniqueSmall.length > 0;
    const record = {
      step: stepIndex,
      name,
      browser: browserName,
      width,
      height,
      file: shots ? file : null,
      scrollWidth: m.scrollWidth,
      innerWidth: m.innerWidth,
      horizontalOverflow: m.horizontalOverflow,
      wideCards: m.wideCards,
      clippedText: m.clippedText,
      smallButtons: uniqueSmall,
      allowedSmallButtons: uniqueAllowed,
      dialogCheck: m.dialogCheck,
      composer: m.composer,
      consoleErrors: errors,
    };
    steps.push(record);
    const where = `${browserName} ${width}x${height} step ${stepIndex} ${name}`;
    const hasDefect = m.horizontalOverflow || m.wideCards.length || m.clippedText.length || errors.length || dialogFailed || tapFailed;
    console.log(
      `${hasDefect ? "FAIL" : "ok  "} ${where}` +
        (uniqueSmall.length ? ` · small targets (<${MIN_TAP_PX}px): ${uniqueSmall.join(", ")}` : "") +
        (uniqueAllowed.length ? ` · accepted: ${uniqueAllowed.join(", ")}` : ""),
    );
    if (soft) return;
    assert.equal(m.horizontalOverflow, false, `${where}: horizontal page overflow (scrollWidth ${m.scrollWidth} > ${m.innerWidth})`);
    assert.deepEqual(m.wideCards, [], `${where}: element wider than the viewport`);
    assert.deepEqual(m.clippedText, [], `${where}: text runs past its message bubble and is cut off`);
    assert.deepEqual(errors, [], `${where}: console errors`);
    if (m.dialogCheck) {
      assert.equal(m.dialogCheck.overflowX, false, `${where}: dialog horizontal overflow`);
      assert.equal(m.dialogCheck.tallerThanViewport, false, `${where}: dialog taller than viewport`);
      assert.equal(m.dialogCheck.stuckScroll, false, `${where}: tall dialog cannot scroll (${m.dialogCheck.scrollHeight} > ${m.dialogCheck.clientHeight})`);
    }
    if (mobile) {
      assert.deepEqual(uniqueSmall, [], `${where}: interactive control(s) under ${MIN_TAP_PX}×${MIN_TAP_PX} CSS px`);
    }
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
  if (expectPrivy) {
    const walletBtn = page.getByRole("button", { name: "Connect Solana wallet", exact: true });
    await walletBtn.waitFor();
    assert.equal(await walletBtn.isDisabled(), false, "Privy mode: Connect Solana wallet button must be enabled");
  }
  await step("first-screen");

  // 2. /scan pools chip.
  const scan = await reply(() => page.getByRole("button", { name: "/scan pools", exact: true }).click());
  await settle();
  await scrollFeedTo(scan);
  await step("scan-pools");

  // 3. Inspect on a live row → token dossier; on a keyless saved-sample scan verify row Inspect is disabled
  //    and open the labelled saved WIF dossier sample in one tap.
  const liveInspect = scan.getByRole("button", { name: /^Inspect [^·].* token dossier$/ }).first();
  let dossier;
  if ((await liveInspect.count()) > 0) {
    dossier = await reply(() => liveInspect.click());
  } else {
    const disabledInspect = scan.getByRole("button", { name: /^Inspect · needs live CoinGecko data/ }).first();
    await disabledInspect.waitFor();
    assert.equal(await disabledInspect.isDisabled(), true, "Keyless saved-sample /scan row Inspect must be disabled");
    dossier = await reply(() =>
      scan.getByRole("button", { name: "Open saved WIF dossier sample (different token)", exact: true }).click(),
    );
  }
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

  // 8. Five quick-action dialogs (Onboard, Referrals, Launchpad, Vault, Pay).
  const quick = page.getByRole("navigation", { name: "Quick actions" });
  for (const [slug, actionName] of [
    ["onboard", "Onboard Agent"],
    ["referrals", "Referrals"],
    ["launchpad", "Launchpad"],
    ["vault", "Shielded Vault"],
    ["pay", "Universal Pay"],
  ]) {
    if (slug === "pay") allowExpected402 = true;
    await quick.getByRole("button", { name: new RegExp(actionName) }).click();
    const dlg = page.getByRole("dialog").last();
    await dlg.waitFor();
    await page.waitForTimeout(250);
    await step(`dialog-${slug}`, { composerExpected: false });
    if (slug === "launchpad") {
      await dlg.getByRole("tab", { name: /Launch from Alpha/ }).click();
      await page.waitForTimeout(150);
      await step("dialog-launchpad-create", { composerExpected: false });
    } else if (slug === "pay") {
      await dlg.getByRole("button", { name: /Any SPL/ }).click();
      await page.waitForTimeout(150);
      await step("dialog-pay-spl", { composerExpected: false });
    }
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden" });
    allowExpected402 = false;
  }

  // 9. Board + Terminal mode.
  await page.getByRole("group", { name: "Interface mode" }).getByRole("button", { name: /Board/ }).click();
  const board = page.getByRole("region", { name: "Board and terminal console" });
  await board.waitFor();
  await settle(1_200);
  await step("board-terminal", { composerExpected: false });
  if (mobile) {
    await board.getByRole("tab", { name: /terminal/i }).click();
    await page.waitForTimeout(500);
    await step("terminal-pane", { composerExpected: false });
  }

  const failed = steps.filter(
    (s) =>
      s.horizontalOverflow ||
      s.wideCards.length ||
      s.clippedText.length ||
      s.consoleErrors.length ||
      (mobile && s.smallButtons.length > 0) ||
      Boolean(s.dialogCheck && (s.dialogCheck.overflowX || s.dialogCheck.tallerThanViewport || s.dialogCheck.stuckScroll)),
  );
  if (soft && failed.length) console.log(`SOFT mobile path ${browserName} ${width}x${height}: ${failed.length} step(s) with defects`);
  else console.log(`PASS mobile path ${browserName} ${width}x${height}: ${steps.length} steps, no overflow, no console errors, all tap targets >= ${MIN_TAP_PX}px`);
  await ctx.close();
} catch (error) {
  await captureQaFailure("mobile-path");
  throw error;
} finally {
  if (reportPath) await writeFile(reportPath, JSON.stringify(steps, null, 2));
  await browser.close();
}
