#!/usr/bin/env node
/**
 * Judge walk (docs/qa/JUDGE_REHEARSAL_FINAL.md): replays the README "Judge quickstart" against a
 * local server and writes one PNG per step plus <label>.json (time to reply, labels found,
 * horizontal overflow, reply text, console errors). Not part of `bun run qa`.
 *
 *   node scripts/qa/judge-walk.mjs <base> <outdir> <label> [chromium|webkit] [WxH] [first]
 *
 * Steps: first screen, /scan + Send, Inspect on row 1, /token moodeng, /token WIF, /token sol,
 * /scout, /rwa CRCL, /swap 0.5 SOL to USDC, /chart SOL 7d, /vault, /board, guest terminal
 * (help, streams, tail). "first" stops after the first screen.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";

const [base, out, label, bname = "chromium", vp = "1440x900", only = ""] = process.argv.slice(2);
const [width, height] = vp.split("x").map(Number);
await mkdir(out, { recursive: true });
const browser = bname === "webkit" ? await webkit.launch() : await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 1024 && bname !== "webkit" ? true : undefined, hasTouch: width < 1024 });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
page.on("pageerror", (e) => errors.push("pageerror " + e.message.slice(0, 200)));
const results = [];
const feed = page.getByRole("region", { name: "Chat messages" });
const composer = page.getByRole("textbox", { name: /slash command/ });
const sendButton = page.getByRole("button", { name: "Send", exact: true });

async function layout() {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const over = document.documentElement.scrollWidth > vw + 1;
    const wide = [];
    for (const el of document.querySelectorAll('[aria-label="Chat messages"] article *')) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      let p = el.parentElement, sc = false;
      while (p && p !== document.body) { const s = getComputedStyle(p); if (["auto","scroll","hidden","clip"].includes(s.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1) { sc = true; break; } } p = p.parentElement; }
      if (!sc && (r.right > vw + 1)) wide.push(el.tagName + ":" + (el.textContent || "").slice(0, 40));
    }
    return { horizontalOverflow: over, wide: wide.slice(0, 5) };
  });
}
function labels(t) {
  return {
    cg: /Data by CoinGecko API|Powered by CoinGecko API/.test(t),
    live: /\blive\b/i.test(t),
    saved: /saved sample|Saved sample|partly saved|Partly live/i.test(t),
    appComputed: /App-computed/.test(t),
    nia: /Not investment advice/i.test(t),
  };
}
async function shot(name) {
  const p = join(out, `${label}-${name}.png`);
  await page.screenshot({ path: p });
  return p;
}
async function reply(name, action) {
  const n = await feed.locator("article").count();
  const t0 = Date.now();
  await action();
  const r = feed.locator("article").nth(n + 1);
  // first visible feedback (any new article or busy state)
  let firstFeedback = null;
  const fb = (async () => { await feed.locator("article").nth(n).waitFor({ timeout: 60000 }); firstFeedback = Date.now() - t0; })();
  await r.waitFor({ timeout: 90000 });
  await sendButton.waitFor({ timeout: 90000 });
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30000 }).catch(() => {});
  await fb.catch(() => {});
  const ms = Date.now() - t0;
  await page.waitForTimeout(700);
  await r.evaluate((el) => { const vp = el.closest('[role="region"][aria-label="Chat messages"]'); if (vp) vp.scrollTop += el.getBoundingClientRect().top - vp.getBoundingClientRect().top - 8; });
  await page.waitForTimeout(300);
  const text = (await r.innerText()).replace(/\s+\n/g, "\n");
  const lay = await layout();
  const file = await shot(name);
  results.push({ step: name, ms, firstFeedbackMs: firstFeedback, labels: labels(text), ...lay, text: text.slice(0, 2500), file });
  console.log(`${label} ${name}: ${ms}ms`, JSON.stringify(labels(text)), lay.horizontalOverflow ? "OVERFLOW" : "", lay.wide.length ? "WIDE " + lay.wide.join("|") : "");
  return r;
}
async function send(text) {
  await composer.fill(text);
  await sendButton.click();
}

try {
  // 1 first screen
  const t0 = Date.now();
  await page.goto(base + "/");
  await composer.waitFor();
  await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
  const fsText = await page.locator("main").innerText().catch(() => page.locator("body").innerText());
  results.push({ step: "first-screen", ms: Date.now() - t0, labels: labels(fsText), ...(await layout()), text: fsText.slice(0, 3000), file: await shot("01-first-screen") });
  console.log(label, "first-screen", Date.now() - t0);
  if (only === "first") throw "done";
  // 2 /scan and Send
  await page.goto(base + "/scan");
  await composer.waitFor();
  await page.waitForTimeout(800);
  const pre = await composer.inputValue();
  results.push({ step: "scan-prefill", text: `composer value: ${pre}` });
  const scan = await reply("02-scan", () => sendButton.click());
  // 3 inspect
  await reply("03-inspect", () => scan.getByRole("button", { name: /^Inspect .* token dossier$/ }).first().click());
  for (const [n, cmd] of [["04-token-moodeng", "/token moodeng"], ["05-token-wif", "/token WIF"], ["06-token-sol", "/token sol"], ["07-scout", "/scout"], ["08-rwa-crcl", "/rwa CRCL"], ["09-swap", "/swap 0.5 SOL to USDC"], ["10-chart", "/chart SOL 7d"], ["11-vault", "/vault"]]) {
    try { await reply(n, () => send(cmd)); } catch (e) { results.push({ step: n, error: String(e).slice(0, 300) }); console.log(label, n, "ERROR", String(e).slice(0, 200)); await shot(n + "-error"); }
  }
  // 12 board + terminal
  await page.goto(base + "/board");
  const board = page.getByRole("region", { name: "Board and terminal console" });
  await board.waitFor();
  await page.waitForTimeout(1500);
  const bText = await board.innerText();
  results.push({ step: "12-board", labels: labels(bText), ...(await layout()), text: bText.slice(0, 2500), file: await shot("12-board") });
  if (width < 1024) { await board.getByRole("tab", { name: "terminal", exact: true }).click(); await page.waitForTimeout(500); }
  const term = board.locator(".wterm");
  await term.locator(".term-row").first().waitFor({ timeout: 10000 });
  const readTerm = () => term.evaluate((el) => [...el.querySelectorAll(".term-row")].map((r) => r.textContent ?? "").join("\n"));
  for (const cmd of ["help", "streams", "tail"]) {
    await term.click();
    await page.keyboard.type(cmd);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1200);
  }
  const tt = await readTerm();
  results.push({ step: "13-terminal", text: tt.slice(-3000), file: await shot("13-terminal") });
  console.log(label, "terminal done");
} catch (e) {
  if (e !== "done") { console.log(label, "FATAL", String(e).slice(0, 400)); results.push({ fatal: String(e).slice(0, 500), file: await shot("fatal").catch(() => null) }); }
} finally {
  results.push({ consoleErrors: errors });
  await writeFile(join(out, `${label}.json`), JSON.stringify(results, null, 2));
  await browser.close();
}
