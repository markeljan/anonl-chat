// Walks the pay dialog signed out in production's payout configuration (docs/qa/PAY_DIALOG_CONFIGURED.md).
// Usage: QA_BASE_URL=http://127.0.0.1:4151 PAY_WALK_OUT=<dir> PAY_WALK_LABEL=before node scripts/qa/pay-configured-walk.mjs
// PAY_WALK_REPLAY=production replays production's HTTP 402 answers to the browser, fetched with read-only GETs
// that carry no payment header. Any request carrying a PAYMENT-SIGNATURE goes to the local server only.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { baseURL, launch } from "./browser.mjs";

const out = process.env.PAY_WALK_OUT ?? "pay-walk";
const label = process.env.PAY_WALK_LABEL ?? "walk";
const replay = process.env.PAY_WALK_REPLAY === "production";
const PRODUCTION = "https://anonl.fun";
await mkdir(out, { recursive: true });

const results = { label, replay, baseURL, widths: {}, productionGets: [], signatureRequests: [] };
const browser = await launch();

async function capture(dialog) {
  return dialog.evaluate((el) => {
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
    const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const buttons = [...el.querySelectorAll("button")].filter(shown).map((b) => ({
      label: clean(b.innerText) || b.getAttribute("aria-label"),
      enabled: !b.disabled,
      height: Math.round(b.getBoundingClientRect().height),
      ...(b.title ? { title: b.title } : {}),
      ...(b.getAttribute("role") === "tab" ? { tab: true, selected: b.getAttribute("aria-selected") === "true" } : {}),
    }));
    const notes = [...el.querySelectorAll("p,[role=alert],[role=status]")].filter(shown).map((p) => clean(p.innerText)).filter(Boolean);
    const textareas = [...el.querySelectorAll("textarea,input,select")].filter(shown).map((t) => ({
      id: t.id || t.name, enabled: !t.disabled, height: Math.round(t.getBoundingClientRect().height),
    }));
    const overflowing = [...el.querySelectorAll("*")].filter((n) => shown(n) && n.scrollWidth > n.clientWidth + 1 &&
      !["auto", "scroll"].includes(getComputedStyle(n).overflowX) && getComputedStyle(n).overflowX !== "visible")
      .map((n) => clean(n.innerText).slice(0, 80));
    return {
      buttons, notes, textareas,
      decoded: el.querySelector("pre")?.innerText ?? null,
      dialogOverflowX: el.scrollWidth > el.clientWidth + 1,
      clippedText: overflowing,
      text: clean(el.innerText),
    };
  });
}

async function replayFromProduction(route) {
  const request = route.request();
  if (request.method() !== "GET" || request.headers()["payment-signature"] || request.headers()["x-payment-rail"]) {
    results.signatureRequests.push({ method: request.method(), url: new URL(request.url()).pathname + new URL(request.url()).search });
    return route.continue();
  }
  const url = new URL(request.url());
  const target = PRODUCTION + url.pathname + url.search;
  const response = await fetch(target, { method: "GET", redirect: "error", headers: { accept: "application/json" } });
  const body = await response.text();
  const header = response.headers.get("payment-required");
  results.productionGets.push({ path: url.pathname + url.search, status: response.status, header });
  await route.fulfill({
    status: response.status, body, contentType: "application/json",
    headers: { "Cache-Control": "private, no-store", ...(header ? { "PAYMENT-REQUIRED": header } : {}) },
  });
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  const states = [];
  results.widths[width] = states;
  const context = await browser.newContext({ viewport: { width, height }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  if (replay) {
    await page.route("**/api/x402/board", replayFromProduction);
    await page.route("**/api/x402/unlock?**", replayFromProduction);
  }
  const mobile = width < 1024;
  const feed = page.getByRole("region", { name: "Chat messages" });
  const composer = page.getByRole("textbox", { name: /slash command/ });
  const sendButton = page.getByRole("button", { name: "Send", exact: true });
  const dialog = page.locator("dialog[open]").filter({ has: page.getByRole("tablist", { name: "Universal 3-way payment rails" }) });

  async function send(text) {
    const n = await feed.locator("article").count();
    await composer.fill(text);
    await sendButton.click();
    const result = feed.locator("article").nth(n + 1);
    await result.waitFor({ timeout: 45_000 });
    await sendButton.waitFor({ timeout: 45_000 });
    await page.waitForTimeout(800);
    return result;
  }

  async function walkTabs(entry) {
    await dialog.waitFor();
    await page.waitForTimeout(400);
    // Wait for the challenge to settle (loading → final).
    await page.waitForFunction(() => !document.querySelector("dialog[open]")?.innerText.includes("Loading x402"), null, { timeout: 15_000 }).catch(() => {});
    for (const [tabName, slug] of [[/^Crypto/, "crypto"], [/^x402/, "x402"], [/Credits/, "credits"]]) {
      await dialog.getByRole("tab", { name: tabName }).click();
      await page.waitForTimeout(500);
      if (slug === "x402") {
        await page.waitForFunction(() => !document.querySelector("dialog[open]")?.innerText.includes("Loading x402"), null, { timeout: 15_000 }).catch(() => {});
      }
      const state = { entry, tab: slug, ...(await capture(dialog)) };
      const file = `${label}-${width}-${entry}-${slug}.png`;
      await dialog.screenshot({ path: join(out, file) });
      state.file = file;
      states.push(state);
    }
  }

  async function close() {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" }).catch(() => {});
    await page.waitForTimeout(300);
  }

  try {
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    const quick = page.getByRole("navigation", { name: "Quick actions" });
    await quick.getByRole("button", { name: /Universal Pay|^Pay/ }).first().waitFor();
    await page.waitForTimeout(1500);

    // 1. Top bar Universal Pay.
    await quick.getByRole("button", { name: /Universal Pay|^Pay/ }).first().click();
    await walkTabs("universal-pay");
    // Copy raw + made-up PAYMENT-SIGNATURE (local server only).
    await dialog.getByRole("tab", { name: /^x402/ }).click();
    const copy = dialog.getByRole("button", { name: /Copy raw|Copied/ });
    if (await copy.count()) {
      await copy.click();
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => "clipboard error " + e);
      const copied = await copy.innerText();
      states.push({ entry: "universal-pay", tab: "x402-copy", clipboardLength: clip.length, clipboardMatchesProduction: results.productionGets.some((g) => g.header === clip), copiedLabel: copied, height: (await copy.boundingBox())?.height });
    }
    for (const [name, fake] of [
      ["garbage", "not-a-real-signature"],
      ["shaped", Buffer.from(JSON.stringify({ x402Version: 2, accepted: { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", payTo: "9xhCVzDP9dH2s7zMSdGhNUAMasRGR3LUPEYC3R3Mtdyy", amount: "10000", maxTimeoutSeconds: 90, extra: {} }, payload: { transaction: "AAAA" } })).toString("base64")],
    ]) {
      await dialog.locator("#manual-payment-sig").fill(fake);
      const settle = dialog.getByRole("button", { name: "Settle Header" });
      const enabled = await settle.isEnabled();
      if (enabled) {
        await settle.click();
        await dialog.getByRole("alert").first().waitFor({ timeout: 20_000 }).catch(() => {});
      }
      const snap = await capture(dialog);
      const file = `${label}-${width}-universal-pay-x402-fake-${name}.png`;
      await dialog.screenshot({ path: join(out, file) });
      states.push({ entry: "universal-pay", tab: `x402-fake-${name}`, settleEnabled: enabled, alerts: snap.notes, paidShown: /LIVE SETTLED|Payment verified/.test(snap.text), file });
    }
    await close();

    // 2. Swap card: Review swap options.
    const swap = await send("/swap 0.5 SOL to USDC");
    const review = swap.getByRole("button", { name: /Review swap options/ });
    states.push({ entry: "swap-card", opener: { count: await review.count(), enabled: await review.first().isEnabled().catch(() => null) } });
    await review.first().click();
    await walkTabs("swap-card");
    await close();

    // 3. Raw Bin: Unlock sample.
    const bin = await send("/bin");
    const unlock = bin.getByRole("button", { name: /Unlock sample/ });
    await unlock.first().click();
    await walkTabs("raw-bin");
    await close();

    // 4a. Launch card: Preview buy flow (the #launchpad room's saved launch card carries a Blink URL;
    // a /launch reply for an unlisted launch shows a disabled "Unlisted launch preview" instead).
    const launchReply = await send("/launch");
    states.push({ entry: "launch-command", opener: {
      label: await launchReply.getByRole("button", { name: /Preview buy flow|Unlisted launch preview/ }).first().innerText().catch(() => null),
      enabled: await launchReply.getByRole("button", { name: /Preview buy flow|Unlisted launch preview/ }).first().isEnabled().catch(() => null),
    } });
    if (mobile) await page.getByRole("tab", { name: /^Rooms/ }).click();
    await page.getByRole("button", { name: /#launchpad/ }).click();
    if (mobile && (await page.getByRole("tab", { name: /^Chat/ }).getAttribute("aria-selected")) !== "true") {
      await page.getByRole("tab", { name: /^Chat/ }).click();
    }
    await page.waitForTimeout(1500);
    const buy = feed.getByRole("button", { name: /Preview buy flow/ });
    const buyLabel = await buy.first().innerText().catch(() => null);
    const buyEnabled = await buy.first().isEnabled().catch(() => null);
    states.push({ entry: "launch-card", opener: { label: buyLabel, enabled: buyEnabled } });
    if (buyEnabled) {
      await buy.first().click();
      await walkTabs("launch-card");
      await close();
    }

    // 4b. Launchpad drawer: Preview purchase.
    await quick.getByRole("button", { name: /Launchpad/ }).first().click();
    const drawer = page.locator("dialog[open]").filter({ hasText: "Launch Feed" }).last();
    await drawer.getByRole("tab", { name: /Launch Feed/ }).click();
    const preview = drawer.getByRole("button", { name: /Preview .* purchase/ }).first();
    await preview.click();
    await walkTabs("launchpad-purchase");
    await close();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // 5. Board: Unlock Board Access.
    await page.goto(baseURL + "/board", { waitUntil: "domcontentloaded" });
    const board = page.getByRole("region", { name: "Board and terminal console" });
    await board.waitFor();
    await page.waitForTimeout(1200);
    await board.getByRole("button", { name: /Unlock Board Access/ }).first().click();
    await walkTabs("board");
    await close();
  } catch (error) {
    states.push({ fatal: String(error).slice(0, 600) });
    await page.screenshot({ path: join(out, `${label}-${width}-fatal.png`) }).catch(() => {});
  }
  states.push({ pageErrors: errors });
  await context.close();
}
await browser.close();
assert.ok(results.productionGets.every((g) => g.path.startsWith("/api/x402/")));
await writeFile(join(out, `${label}.json`), JSON.stringify(results, null, 2));
console.log("wrote", join(out, `${label}.json`));
