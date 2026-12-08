// Walks the launch buy path signed out and keyless (docs/qa/LAUNCH_PATH_TRUTH.md): launchpad drawer tabs,
// every saved launch's purchase preview, the create form, /launch replies and the #launchpad room card.
// It never connects a wallet, signs or pays; with LAUNCH_WALK_SAVE=1 its only write is one "Save launch plan" POST to the local server.
// Usage: QA_BASE_URL=http://127.0.0.1:4161 LAUNCH_WALK_OUT=<dir> LAUNCH_WALK_LABEL=after node scripts/qa/launch-path-walk.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { baseURL, launch } from "./browser.mjs";

const out = process.env.LAUNCH_WALK_OUT ?? "launch-walk";
const label = process.env.LAUNCH_WALK_LABEL ?? "walk";
const SEEDED = ["CRCLGAP", "TRENCH", "AHGPU", "KEEPER", "0DTE", "X402"];
await mkdir(out, { recursive: true });

const results = { label, baseURL, widths: {} };
const browser = await launch();

function capture(locator) {
  return locator.evaluate((el) => {
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
    const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    return {
      text: clean(el.innerText),
      disabled: [...el.querySelectorAll("button,input,select,textarea")].filter((n) => shown(n) && n.disabled)
        .map((n) => clean(n.innerText) || n.getAttribute("aria-label") || n.id),
      links: [...el.querySelectorAll("a[href]")].filter(shown).map((a) => `${clean(a.innerText)} -> ${a.getAttribute("href")}`),
      overflowX: el.scrollWidth > el.clientWidth + 1,
    };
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
  const mobile = width < 1024;
  const feed = page.getByRole("region", { name: "Chat messages" });
  const composer = page.getByRole("textbox", { name: /slash command/ });
  const sendButton = page.getByRole("button", { name: "Send", exact: true });
  const pay = page.locator("dialog[open]").filter({ has: page.getByRole("tablist", { name: "Universal 3-way payment rails" }) });
  const shot = (locator, name) => locator.screenshot({ path: join(out, `${label}-${width}-${name}.png`) });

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

  /** Reads the open pay dialog on each rail, then closes it. */
  async function readPay(entry, shotName) {
    await pay.waitFor();
    await page.waitForFunction(() => !document.querySelector("dialog[open]")?.innerText.includes("Loading x402"), null, { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(400);
    const state = { entry, heading: await pay.getByRole("heading").first().innerText(), rails: {} };
    for (const [tabName, slug] of [[/^Crypto/, "crypto"], [/^x402/, "x402"], [/Credits/, "credits"]]) {
      await pay.getByRole("tab", { name: tabName }).click();
      await page.waitForTimeout(400);
      state.rails[slug] = await capture(pay);
      if (shotName && slug === "crypto") await shot(pay, shotName);
    }
    states.push(state);
    await page.keyboard.press("Escape");
    await pay.waitFor({ state: "hidden" }).catch(() => {});
    await page.waitForTimeout(300);
  }

  /** Clicks each amount preset on a launch card and reads the pay dialog it opens. */
  async function walkCard(card, entry, shotName) {
    const state = { entry, card: await capture(card) };
    states.push(state);
    if (shotName) await shot(card, shotName);
    for (const preset of await card.getByRole("button", { name: /^[\d.]+ [A-Z0-9]+$/ }).all()) {
      const presetLabel = (await preset.innerText()).trim();
      await preset.click();
      const buy = card.getByRole("button", { name: /Preview buy flow/ });
      if (!(await buy.count()) || !(await buy.isEnabled())) continue;
      await buy.click();
      await readPay(`${entry} @ ${presetLabel}`, shotName && presetLabel.startsWith("0.5") ? `${shotName}-pay` : null);
      if (/room/.test(entry) && presetLabel.startsWith("0.5")) {
        await card.getByRole("button", { name: /Copy Blink|Copied/ }).click();
        const copied = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => `clipboard error ${e}`);
        const url = new URL(copied);
        const local = await fetch(baseURL + "/api/actions" + url.pathname + url.search).then((r) => r.status).catch((e) => String(e));
        states.push({ entry: `${entry} Copy Blink`, copied, localActionStatus: local });
      }
      states.push({ entry: `${entry} @ ${presetLabel} feedback`, text: (await capture(card)).text });
    }
  }

  try {
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    const quick = page.getByRole("navigation", { name: "Quick actions" });
    await quick.getByRole("button", { name: /Launchpad/ }).first().waitFor();
    await page.waitForTimeout(1500);

    // 1. Launchpad drawer: overview, feed (every saved launch), create form.
    await quick.getByRole("button", { name: /Launchpad/ }).first().click();
    const drawer = page.locator("dialog[open]").filter({ hasText: "Launch Feed" }).last();
    await drawer.waitFor();
    await page.waitForTimeout(800);
    states.push({ entry: "drawer-overview", ...(await capture(drawer)) });
    await drawer.getByRole("tab", { name: /Launch Feed/ }).click();
    await drawer.locator("article").first().waitFor();
    states.push({ entry: "drawer-feed", ...(await capture(drawer)) });
    await shot(drawer, "drawer-feed");
    const cards = drawer.locator("article");
    for (let i = 0; i < (await cards.count()); i += 1) {
      const card = cards.nth(i);
      const symbol = (await card.innerText()).trim().split(/\s+/)[0];
      await card.getByRole("button", { name: /Preview .* purchase/ }).click();
      await readPay(`drawer-feed ${symbol}`, i === 0 ? "drawer-pay" : null);
    }
    await drawer.getByRole("tab", { name: /Launch from Alpha/ }).click();
    const form = drawer.locator("form");
    await form.waitFor();
    for (const pair of await form.locator("fieldset button").all()) {
      await pair.click();
      states.push({ entry: `drawer-create ${(await pair.innerText()).replace(/\s+/g, " ")}`, ...(await capture(form)) });
    }
    await form.getByLabel(/Initial Seed Buy/).fill("0");
    states.push({ entry: "drawer-create seed 0", ...(await capture(form)) });
    await form.getByLabel(/Initial Seed Buy/).fill("5");
    states.push({ entry: "drawer-create seed 5", ...(await capture(form)) });
    await shot(drawer, "drawer-create");
    // LAUNCH_WALK_SAVE=1 also saves one plan ($WALKQA) to the local server's store, to read the saved state.
    if (!mobile && process.env.LAUNCH_WALK_SAVE === "1") {
      await form.getByLabel("Symbol").fill("WALKQA");
      await form.getByRole("button", { name: /launch plan/ }).click();
      await form.getByRole("status").or(form.getByRole("alert")).first().waitFor();
      states.push({ entry: "drawer-create saved", ...(await capture(form)) });
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);

    // 2. /launch in chat: the default reply, an unlisted symbol, then every saved launch.
    states.push({ entry: "chat /launch", card: await capture(await send("/launch")) });
    const unlisted = await send("/launch NOSUCH");
    states.push({ entry: "chat /launch NOSUCH", card: await capture(unlisted) });
    await shot(unlisted, "chat-unlisted");
    for (const symbol of SEEDED) {
      const reply = await send(`/launch ${symbol}`);
      await walkCard(reply, `chat /launch ${symbol}`, symbol === "CRCLGAP" ? "chat-card" : null);
    }

    // 3. The #launchpad room's seed card.
    if (mobile) await page.getByRole("tab", { name: /^Rooms/ }).click();
    await page.getByRole("button", { name: /#launchpad/ }).click();
    if (mobile && (await page.getByRole("tab", { name: /^Chat/ }).getAttribute("aria-selected")) !== "true") {
      await page.getByRole("tab", { name: /^Chat/ }).click();
    }
    await page.waitForTimeout(1500);
    // The room's seed card is not inside an <article>: climb from its buy button to the card that holds the credit.
    const roomCard = feed.getByRole("button", { name: /Preview buy flow|Unlisted launch preview/ }).first()
      .locator("xpath=ancestor::*[.//*[@data-testid='coingecko-credit-scope']][1]");
    await walkCard(roomCard, "room #launchpad card", "room-card");
  } catch (error) {
    states.push({ entry: "FAILED", error: String(error).slice(0, 600) });
    await page.screenshot({ path: join(out, `${label}-${width}-failed.png`) });
  }
  states.push({ entry: "pageerrors", errors });
  await context.close();
}

await browser.close();
await writeFile(join(out, `${label}.json`), JSON.stringify(results, null, 2));
const failed = Object.values(results.widths).flat().filter((s) => s.entry === "FAILED");
console.log(JSON.stringify({ label, states: Object.fromEntries(Object.entries(results.widths).map(([w, s]) => [w, s.length])), failed }, null, 2));
process.exit(failed.length ? 1 : 0);
