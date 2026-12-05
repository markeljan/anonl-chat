import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { defaultBase, newCapturePage, openCaptureBrowser } from "./browser.mjs";

const { values } = parseArgs({ options: { base: { type: "string", default: defaultBase } } });
const base = new URL(values.base);
const output = new URL("../../public/screenshots/", import.meta.url);
await mkdir(output, { recursive: true });

async function capture(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  const { width, height } = page.viewportSize();
  await page.mouse.move(width - 2, height - 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Page exceeds viewport width");
  await page.screenshot({ path: fileURLToPath(new URL(filename, output)), animations: "disabled", caret: "hide" });
  console.log(`${width} × ${height}  ${filename}`);
}

async function frameCard(feed, card) {
  await card.getByRole("link", { name: "Data by CoinGecko API" }).waitFor();
  // Scroll the existing transcript so both the card title and its footer stay in frame.
  await card.evaluate(el => el.scrollIntoView({ block: "end", behavior: "instant" }));
  const frame = await feed.boundingBox();
  const content = await card.boundingBox();
  assert.ok(content.y >= frame.y - 1 && content.y + content.height <= frame.y + frame.height + 1, "Card clipped by transcript");
}

const browser = await openCaptureBrowser();
try {
  for (const width of [1280, 390]) {
    const mobile = width === 390;
    const name = subject => subject + (mobile ? "-mobile.png" : ".png");
    // The mobile Blink wraps its amount presets, context and pay rails onto extra rows.
    const page = await newCapturePage(browser, base, { width, height: mobile ? 1040 : 844 });
    const feed = page.getByRole("region", { name: "Chat messages" });
    await page.goto(base.href);
    const blink = feed.getByRole("region", { name: /Swap SOL.*USDC via Jupiter Blink/ });
    await feed.getByRole("button", { name: "Cite alpha" }).first().waitFor();
    await frameCard(feed, blink);
    await capture(page, name("aol-chatroom"));

    if (mobile) await page.getByRole("tab", { name: /Rooms/ }).click();
    await page.getByRole("button", { name: /#rwa-stocks/ }).click();
    const composer = page.getByRole("textbox", { name: /slash command/ });
    await composer.fill("/rwa CRCL");
    await composer.press("Enter");
    const rwa = feed.locator("article").getByRole("region", { name: /Circle.*\(CRCL\)/ });
    await rwa.getByRole("heading", { name: /CRCL/ }).waitFor();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    await frameCard(feed, rwa);
    if (mobile) {
      const issuers = rwa.getByRole("region", { name: "Top tokenized CRCL issuers" });
      // Share the narrow table's scroll margin between its first and last columns.
      await issuers.evaluate(el => el.scrollTo({ left: (el.scrollWidth - el.clientWidth) / 2 }));
    }
    await capture(page, name("rwa-blink-cards"));

    await page.getByRole("button", { name: "/chart SOL", exact: true }).click();
    const chart = feed.locator("section").filter({ hasText: "MARKET CHART" });
    await chart.getByRole("img", { name: /price chart/ }).waitFor();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    await frameCard(feed, chart);
    await capture(page, name("chart-sol"));

    await page.setViewportSize({ width, height: 844 });
    const quick = page.getByRole("navigation", { name: "Quick actions" });
    await quick.getByRole("button", { name: /Launchpad/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("note").filter({ hasText: "$ANONL has no liquidity pool yet" }).waitFor();
    const planningPrices = dialog.getByText(/fixed planning prices/);
    await planningPrices.waitFor();
    if (mobile) await planningPrices.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await capture(page, name("launchpad"));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await quick.getByRole("button", { name: "Onboard Agent" }).click();
    await dialog.getByRole("button", { name: "Copy One-Prompt Setup" }).waitFor();
    await capture(page, name("onboarding"));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await page.getByRole("button", { name: /Board \+ Terminal/ }).click();
    const board = page.getByRole("region", { name: "Board and terminal console" });
    await board.getByText("Read-only sample · free", { exact: true }).waitFor();
    await board.getByRole("button", { name: "#solana-trenches", exact: true }).click();
    await board.getByRole("listitem").filter({ hasText: "Pool Scout" }).first().waitFor();
    if (mobile) {
      await capture(page, name("board-preview"));
      await board.getByRole("tab", { name: "terminal" }).click();
    }
    await board.getByRole("button", { name: "streams", exact: true }).click();
    await board.locator(".wterm").getByText(/18 observations/).first().waitFor();
    await capture(page, name(mobile ? "board-preview-terminal" : "board-preview"));
    await page.context().close();
  }
} finally {
  await browser.close();
}
