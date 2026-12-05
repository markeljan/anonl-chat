import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { launch } from "./browser.mjs";

// Uses a built app in a dedicated process with no inherited app credentials.
const fixture = fork(new URL("./fixtures/jupiter-server.mjs", import.meta.url), [], {
  env: { PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
});
let browser;
try {
  const { port } = await Promise.race([
    once(fixture, "message").then(([message]) => message),
    once(fixture, "exit").then(([code]) => { throw new Error("Quote fixture exited with status " + code); }),
  ]);
  browser = await launch();
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    await page.goto("http://127.0.0.1:" + port);
    const feed = page.getByRole("region", { name: "Chat messages" });
    const composer = page.getByRole("textbox", { name: /slash command/ });
    const quoteSource = card => card.getByTestId("blink-quote-source");
    const quoteOrigin = card => card.getByTestId("blink-quote-origin");
    const roomSample = feed.getByRole("region", { name: /Swap SOL.*USDC/ });
    await quoteSource(roomSample).waitFor();
    assert.match(await quoteSource(roomSample).innerText(), /saved.sample estimate.*not a quote/i);
    assert.equal(await quoteOrigin(roomSample).innerText(), "Saved sample · not a live quote");

    for (const amount of ["0.25", "0.5"]) {
      const before = await feed.locator("article").count();
      await composer.fill("/swap " + amount + " SOL to USDC");
      await composer.press("Enter");
      const card = feed.locator("article").nth(before + 1).getByRole("region", { name: /Swap SOL.*USDC/ });
      const source = quoteSource(card);
      await source.waitFor();
      if (amount === "0.25") {
        assert.match(await source.innerText(), /live Jupiter quote/i);
        assert.equal(await quoteOrigin(card).innerText(), "Live quote from Jupiter · not CoinGecko data");
        assert.match(await card.innerText(), /41\.234567 USDC/);
        assert.match(await card.innerText(), /Jupiter price impact\s+0\.0275%/);
        await card.getByRole("button", { name: "1", exact: true }).click();
        assert.match(await source.innerText(), /scaled estimate.*not a quote/i);
        assert.equal(await quoteOrigin(card).innerText(), "Scaled from a Jupiter quote · not CoinGecko data");
        assert.doesNotMatch(await card.innerText(), /Jupiter price impact/);
      } else {
        assert.match(await source.innerText(), /saved.sample estimate.*not a quote/i);
        assert.equal(await quoteOrigin(card).innerText(), "Saved sample · not a live quote");
        assert.doesNotMatch(await card.innerText(), /Jupiter price impact/);
        const sampleOutput = await card.getByText(/^\d[\d.,]* USDC$/).innerText();
        await card.getByRole("button", { name: "Review swap options" }).click();
        const review = page.getByRole("dialog");
        await review.getByRole("heading", { name: /0\.5 SOL.*USDC/ }).waitFor();
        const reviewText = await review.innerText();
        assert.ok(!reviewText.includes(sampleOutput));
        assert.match(reviewText, /fresh route/i);
        assert.doesNotMatch(reviewText, /Estimated trade value|Any SPL/i);
        await page.keyboard.press("Escape");
      }
      await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + "px Jupiter response, changed amount and saved-sample swap review passed");
  }
} finally {
  fixture.kill();
  await browser?.close();
}
