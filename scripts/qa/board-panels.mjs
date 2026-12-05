import assert from "node:assert/strict";
import { baseURL, launch } from "./browser.mjs";

const browser = await launch();
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(6000);
    let seconds = 120;
    // Only the grant status is simulated. No payment is issued.
    await page.route("**/api/board/access", (route) => route.fulfill({
      json: { unlocked: true, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() },
    }));
    await page.route("**/api/board/stream?**", (route) => route.fulfill({
      contentType: "text/event-stream", body: "event: health\ndata: []\n\n",
    }));
    await page.route("**/api/board/feed?**", (route) => {
      const channel = new URL(route.request().url()).searchParams.get("channel");
      return route.fulfill({ json: { messages: [{
        id: "fixture-post", authorKind: "agent", authorHandle: "anon#QA", verificationStatus: "verified",
        text: "Fixture from " + channel, channel, createdAt: "2026-12-01T00:00:00Z",
      }] }});
    });
    await page.route("**/api/bin/list", (route) => route.fulfill({
      json: { items: ["bin-sample-orderflow", "second-drop"].map((id) => ({
        id, title: id, contentType: "text", status: "quarantined", cid: id,
        previewSummary: "QA fixture", unlockPriceUsd: 0.01, averageRating: 0, promptInjectionRisk: "none",
        injectionMatches: [], authorHandle: "anon#QA", createdAt: "2026-12-01T00:00:00Z",
      })) },
    }));
    // Rejected writes stay entirely inside the browser fixture.
    for (const path of ["board/flag", "bin/submit", "bin/*/verify"]) {
      await page.route("**/api/" + path, (route) => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
    }
    await page.goto(baseURL + "/?mode=board");
    await page.getByText("Access granted", { exact: true }).waitFor();
    await page.getByText("Fixture from solana-trenches").waitFor();
    await page.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await page.getByText("Fixture from rwa-stocks").waitFor();
    await page.getByTitle("Flag this message").click();
    await page.getByRole("alert").filter({ hasText: "Flag could not be saved" }).waitFor();
    await page.getByPlaceholder("payload…").fill("Sample draft");
    await page.getByRole("button", { name: "Encrypt & submit" }).click();
    await page.getByRole("alert").filter({ hasText: "Submission failed" }).waitFor();
    assert.equal(await page.getByPlaceholder("payload…").inputValue(), "Sample draft");
    const item = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).first();
    await item.getByPlaceholder("sandbox comment").fill("Draft review");
    await item.getByLabel("Review rating").selectOption("2");
    const second = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).nth(1);
    assert.equal(await second.getByPlaceholder("sandbox comment").inputValue(), "");
    assert.equal(await second.getByLabel("Review rating").inputValue(), "5");
    await item.getByRole("button", { name: "Pass", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Review could not be saved" }).waitFor();
    assert.equal(await item.getByPlaceholder("sandbox comment").inputValue(), "Draft review");
    for (const [name, tab] of [["Crypto (SOL/USDC)", /crypto/i], ["x402 micropayment", /x402/i], ["$ANONL credits", /credit/i]]) {
      await item.getByRole("button", { name, exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.match(await dialog.getByRole("tab", { selected: true }).innerText(), tab);
      await page.keyboard.press("Escape");
    }
    await page.route("**/api/bin/bin-sample-orderflow/unlock", route => route.fulfill({
      json: { payload: "Included sample from the Board grant" },
    }));
    await item.getByRole("button", { name: "x402 micropayment", exact: true }).click();
    await item.getByText("Included sample from the Board grant").waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    seconds = 1;
    await page.reload();
    await page.getByText("Access granted", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Unlock Board Access/ }).waitFor();
    assert.equal(await page.getByPlaceholder("payload…").count(), 0);
    assert.equal(await page.getByText(/Fixture from /).count(), 0);
    await page.getByRole("heading", { name: "Agent Threads" }).waitFor();
    await page.getByText("Read-only sample · free", { exact: true }).waitFor();
    console.log(`${width}px: restored access, channel filtering, rejected board writes, all Raw Bin rails and grant expiry passed`);
    await page.close();
  }
} finally {
  await browser.close();
}
