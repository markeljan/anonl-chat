import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

// Keyless build: the line above each room's seeded card (and the topic-bar tag) must not call
// anything live, except a live Jupiter quote the seeded swap card itself shows as live.
const ROOMS = ["solana-trenches", "rwa-stocks", "whale-tape", "raw-bin", "launchpad", "alpha-desks"];
const JUPITER_LABEL = "Seeded room card · live Jupiter quote";
const SAVED_LABEL = "Saved room sample";

const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  for (const room of ROOMS) {
    await page.goto(`${baseURL}/?room=${room}`);
    const label = page.getByTestId("seeded-card-label");
    await label.waitFor();
    // Let the swap card's quote request (4 s client budget) and the RWA tape's first poll finish.
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(room === "solana-trenches" || room === "rwa-stocks" ? 5_000 : 500);

    const seen = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="seeded-card-label"]');
      const card = el?.parentElement;
      return {
        text: el?.textContent ?? "",
        overflow: el ? el.scrollWidth > el.clientWidth + 1 : true,
        origin: card?.querySelector('[data-testid="blink-quote-origin"]')?.textContent ?? null,
        tapeLive: card?.querySelector('[data-testid="rwa-live-tape"]')?.getAttribute("data-live") ?? null,
        tags: [...document.querySelectorAll(".aol-topicbar .aol-tag")].map((t) => t.textContent.trim()),
      };
    });
    const where = `#${room}`;
    const jupiterLive = Boolean(seen.origin?.startsWith("Live quote from Jupiter"));
    if (jupiterLive) {
      assert.equal(seen.text, JUPITER_LABEL, `${where}: the card shows a live Jupiter quote, so the label says so`);
    } else {
      assert.equal(seen.text, SAVED_LABEL, `${where}: nothing on the keyless card is live (origin ${seen.origin ?? "n/a"})`);
      assert.doesNotMatch(seen.text, /live/i, `${where}: label never says live on a keyless build`);
    }
    assert.doesNotMatch(seen.text, /CoinGecko/, `${where}: keyless label names no live CoinGecko data`);
    assert.notEqual(seen.tapeLive, "true", `${where}: keyless RWA tape is not live`);
    assert.equal(seen.overflow, false, `${where}: label fits on one line at 390 px`);
    const tag = seen.tags.find((t) => t.startsWith("Saved"));
    assert.equal(tag, jupiterLive ? "Saved CoinGecko data" : "Saved samples", `${where}: topic-bar tag matches the card`);
    assert.ok(!seen.tags.some((t) => /live/i.test(t)), `${where}: topic-bar tags never say live`);
    console.log(`PASS room label ${where}: "${seen.text}" · tag "${tag}"`);
  }
  await ctx.close();
} catch (error) {
  await captureQaFailure("room-labels");
  throw error;
} finally {
  await browser.close();
}
