#!/usr/bin/env node
/**
 * Card label sweep (docs/qa/CARD_LABELS.md): opens every card type the chat returns and records,
 * per card, the freshness labels it shows, its CoinGecko credits (and their hrefs), whether the
 * "App-computed — not a CoinGecko field." disclaimer is on it, and any label that is clipped
 * (cut by an overflow box or past the card's edge). Writes <label>.json and one PNG per card.
 * Not part of `bun run qa`.
 *
 *   node scripts/qa/card-sweep.mjs <base> <outdir> <label> [WxH]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const [base, out, label, vp = "1440x900"] = process.argv.slice(2);
const [width, height] = vp.split("x").map(Number);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 1024 ? true : undefined, hasTouch: width < 1024 });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror " + e.message.slice(0, 200)));
const feed = page.getByRole("region", { name: "Chat messages" });
const composer = page.getByRole("textbox", { name: /slash command/ });
const sendButton = page.getByRole("button", { name: "Send", exact: true });
const results = [];

async function inspectCard(name, card) {
  await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(400);
  const info = await card.evaluate((root) => {
    const text = root.innerText;
    const cardRect = root.getBoundingClientRect();
    const freshness = [...new Set(
      text.split("\n").map((l) => l.trim())
        .filter((l) => l && l.length < 140 && /\blive\b|saved|sample|illustrative|not a quote|preview|unchecked|partly/i.test(l)),
    )];
    const credits = [...root.querySelectorAll("a")].filter((a) => /CoinGecko API/.test(a.textContent ?? ""))
      .map((a) => ({ text: (a.closest('[data-testid="coingecko-credit-scope"]') ?? a).textContent.trim(), href: a.getAttribute("href") }));
    const clipped = [];
    for (const el of root.querySelectorAll("span, p, a, h2, h3, div, dt, dd, li")) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
      if (!own || !/CoinGecko|App-computed|\blive\b|sample|saved|Illustrative|not a quote/i.test(own)) continue;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const cut = (s.overflowX !== "visible" || s.textOverflow === "ellipsis") && el.scrollWidth > el.clientWidth + 1;
      const outside = r.right > cardRect.right + 1 || r.left < cardRect.left - 1;
      if (cut || outside) clipped.push(own.slice(0, 80));
    }
    return {
      freshness,
      credits,
      appComputed: text.includes("App-computed — not a CoinGecko field."),
      clipped,
    };
  });
  const file = join(out, `${label}-${name}.png`);
  await card.screenshot({ path: file, animations: "disabled" });
  results.push({ card: name, ...info, file });
  console.log(label, name, JSON.stringify({ f: info.freshness.slice(0, 4), cg: info.credits.length, ac: info.appComputed, clip: info.clipped }));
}

async function command(text, action) {
  const n = await feed.locator("article").count();
  if (action) await action();
  else {
    await composer.fill(text);
    await sendButton.click();
  }
  const reply = feed.locator("article").nth(n + 1);
  await reply.waitFor({ timeout: 90_000 });
  await sendButton.waitFor({ timeout: 90_000 });
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  // A reply without a card (e.g. a name the keyless server cannot look up) is inspected as text.
  const card = reply.locator("section").first();
  return (await card.count()) ? card : reply;
}

try {
  await page.goto(base + "/");
  await composer.waitFor();
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(2500); // the seeded card asks for a live Jupiter quote after mount
  await inspectCard("00-seeded", feed.locator("section").first());
  const steps = [
    ["01-scan", "/scan"],
    ["02-inspect", null],
    ["03-token-moodeng", "/token moodeng"],
    ["04-token-wif", "/token WIF"],
    ["05-scout", "/scout"],
    ["06-rwa-crcl", "/rwa CRCL"],
    ["07-swap", "/swap 0.5 SOL to USDC"],
    ["08-chart", "/chart SOL 7d"],
    ["09-vault", "/vault"],
    ["10-recap", "/recap"],
    ["11-bin", "/bin"],
    ["12-launch", "/launch"],
  ];
  let scan = null;
  for (const [name, cmd] of steps) {
    try {
      const card = cmd
        ? await command(cmd)
        : await command("", () => scan.getByRole("button", { name: /^Inspect .* token dossier$/ }).first().click());
      if (name === "01-scan") scan = card;
      await inspectCard(name, card);
    } catch (e) {
      results.push({ card: name, error: String(e).slice(0, 300) });
      console.log(label, name, "ERROR", String(e).slice(0, 200));
    }
  }
} finally {
  results.push({ consoleErrors: errors });
  await writeFile(join(out, `${label}.json`), JSON.stringify(results, null, 2));
  await browser.close();
}
