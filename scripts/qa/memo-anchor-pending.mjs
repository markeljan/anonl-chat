import assert from "node:assert/strict";
import { baseURL, launch } from "./browser.mjs";

const id = "bin-qa-pending";
const receipt = "1".repeat(64);
const browser = await launch();
try {
  const page = await browser.newPage();
  const verificationRequests = [];
  await page.clock.install();
  await page.addInitScript(({ id, receipt }) => {
    // Simulate a receipt retained by the earlier client, which stored a bare signature.
    if (!sessionStorage.getItem("qa-seeded")) {
      sessionStorage.setItem(`anonl:pending-memo:${id}`, receipt);
      sessionStorage.setItem("qa-seeded", "1");
    }
  }, { id, receipt });
  await page.route("**/api/board/access", route => route.fulfill({
    json: { unlocked: true, expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
  }));
  await page.route("**/api/bin/list", route => route.fulfill({
    json: { items: [{
      id, title: "Pending memo fixture", contentType: "text", status: "quarantined", cid: "fixture",
      previewSummary: "Pending receipt", unlockPriceUsd: 0.01, averageRating: 0,
      promptInjectionRisk: "none", injectionMatches: [], anchorEligible: true,
    }] },
  }));
  await page.route(`**/api/bin/${id}/anchor`, route => {
    verificationRequests.push(route.request().postDataJSON());
    return route.fulfill({
      status: 409, json: { error: "transaction_not_finalized", message: "Waiting for finalization." },
    });
  });
  await page.goto(baseURL + "/?mode=board");
  const item = page.getByRole("listitem").filter({ hasText: "Pending memo fixture" });
  const check = item.getByRole("button", { name: "Check signature" });
  const discard = item.getByRole("button", { name: "Discard pending signature" });
  await check.click();
  await item.getByText("Waiting for finalization.").waitFor();
  assert.equal(await discard.count(), 0);
  await page.clock.fastForward(60_000);
  await page.reload();
  await check.waitFor();
  assert.equal(await discard.count(), 0);
  // Reloading and rechecking preserve the original waiting period.
  await check.click();
  await item.getByText("Waiting for finalization.").waitFor();
  await page.clock.fastForward(50_000);
  assert.equal(await discard.count(), 0);
  await page.clock.fastForward(10_000);
  await discard.click();
  await page.reload();
  await item.getByText("Not anchored", { exact: true }).waitFor();
  assert.equal(await check.count(), 0);
  assert.equal(await discard.count(), 0);
  assert.equal(await item.locator("a[href*='explorer.solana.com']").count(), 0);
  assert.deepEqual(verificationRequests, [{ signature: receipt }, { signature: receipt }]);
  console.log("Legacy pending receipt survived reload and 409, became discardable after two minutes, and cleared without requesting or publishing another transaction.");
} finally {
  await browser.close();
}
