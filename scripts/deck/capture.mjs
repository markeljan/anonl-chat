// Captures the real card screenshots used by the pitch deck from a running local build.
//
//   QA_BASE_URL=http://localhost:3590 node scripts/deck/capture.mjs [scan|dossier|scout|first] ...
//
// Writes PNGs to docs/submission/deck/img/ plus a JSON sidecar per shot recording the card's
// freshness badge text and capture time, so each slide caption can say "live CoinGecko data" or
// "saved sample" from what was actually on screen. Start the server with only a CoinGecko key for
// live data (see docs/submission/deck/README.md). Talks only to the local server.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { baseURL, launch } from "../qa/browser.mjs";

const OUT = join(import.meta.dirname, "../../docs/submission/deck/img");
const wanted = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ["first", "scan", "dossier", "scout"]);

async function openChat(browser, viewport = { width: 1280, height: 4200 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(baseURL);
  // Hide the `next dev` indicator so it does not land in a slide.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.getByRole("textbox", { name: /slash command/ }).waitFor();
  await page.waitForLoadState("networkidle").catch(() => {});
  return { ctx, page };
}

async function send(page, text) {
  const feed = page.getByRole("region", { name: "Chat messages" });
  const before = await feed.locator("article").count();
  await page.getByRole("textbox", { name: /slash command/ }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const card = feed.locator("article").nth(before + 1).locator("section").first();
  await card.waitFor();
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1_500);
  return card;
}

async function shoot(locator, name) {
  await locator.scrollIntoViewIfNeeded();
  await locator.screenshot({ path: join(OUT, `${name}.png`) });
  const text = await locator.innerText();
  const meta = {
    capturedAt: new Date().toISOString(),
    baseURL,
    live: /\blive\b/i.test(text) && !/saved sample/i.test(text),
    savedSample: /saved sample/i.test(text),
    attribution: /Data by CoinGecko API/.test(text),
    appComputed: /App-computed — not a CoinGecko field/.test(text),
    firstLines: text.split("\n").slice(0, 6),
  };
  await writeFile(join(OUT, `${name}.json`), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(name, meta.live ? "live" : meta.savedSample ? "saved sample" : "unknown", meta.capturedAt);
}

await mkdir(OUT, { recursive: true });
const browser = await launch();
try {
  if (wanted.has("first")) {
    const { ctx, page } = await openChat(browser, { width: 1280, height: 800 });
    await page.getByRole("region", { name: "Latest from the scout" }).waitFor();
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: join(OUT, "first-screen.png") });
    const strip = await page.getByRole("region", { name: "Latest from the scout" }).innerText();
    const meta = { capturedAt: new Date().toISOString(), baseURL, scoutStrip: strip.split("\n").slice(0, 4) };
    await writeFile(join(OUT, "first-screen.json"), `${JSON.stringify(meta, null, 2)}\n`);
    console.log("first-screen", meta.capturedAt, meta.scoutStrip.join(" | "));
    await ctx.close();
  }
  if (wanted.has("scan") || wanted.has("dossier")) {
    const { ctx, page } = await openChat(browser);
    const scan = await send(page, "/scan new solana pools");
    if (wanted.has("scan")) await shoot(scan.locator("xpath=.."), "scan");
    if (wanted.has("dossier")) {
      const feed = page.getByRole("region", { name: "Chat messages" });
      const before = await feed.locator("article").count();
      await scan.getByRole("button", { name: /Inspect .* token dossier/ }).first().click();
      const card = feed.locator("article").nth(before + 1).locator("section").first();
      await card.waitFor();
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(2_000);
      await shoot(card.locator("xpath=.."), "dossier");
    }
    await ctx.close();
  }
  if (wanted.has("scout")) {
    const { ctx, page } = await openChat(browser);
    const card = await send(page, "/scout");
    await shoot(card.locator("xpath=.."), "scout");
    await ctx.close();
  }
} finally {
  await browser.close();
}
