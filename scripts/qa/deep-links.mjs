import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

const browser = await launch();
try {
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(12_000);

    const board = await page.goto(`${baseURL}/board`, { waitUntil: "domcontentloaded" });
    assert.equal(board?.status(), 200);
    assert.match(page.url(), /[?&]mode=board(?:&|$)/);
    assert.equal(await page.getByText("This page could not be found.").count(), 0);
    await page.getByRole("region", { name: "Board and terminal console" }).waitFor();
    await page.getByRole("heading", { name: /board/ }).waitFor();
    const boardMode = page.getByRole("group", { name: "Interface mode" }).getByRole("button", { name: /Board/ });
    assert.equal(await boardMode.getAttribute("aria-pressed"), "true");

    for (const [path, prompt] of [
      ["/scan", "/scan new solana pools"],
      ["/scout", "/scout"],
      ["/rwa", "/rwa circle-internet-group"],
    ]) {
      const response = await page.goto(`${baseURL}${path}`, { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200, `${path} should not 404`);
      assert.equal(await page.getByText("This page could not be found.").count(), 0);
      const composer = page.getByRole("textbox", { name: /slash command/ });
      await composer.waitFor();
      assert.equal(await composer.inputValue(), prompt);
    }
    await page.close();
  }
} catch (error) {
  await captureQaFailure("deep-links");
  throw error;
} finally {
  await browser.close();
}
