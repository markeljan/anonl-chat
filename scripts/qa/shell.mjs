import assert from "node:assert/strict";
import { launch, baseURL } from "./browser.mjs";

const browser = await launch();
try {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      locale: "fr-FR", timezoneId: "Asia/Tokyo",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Registration responses are fixtures. No account is created.
    let registerReply = { status: 503, json: { error: "Unavailable" } };
    await page.route("**/api/agents/register", (route) =>
      route.request().method() === "POST" ? route.fulfill(registerReply) : route.fulfill({json: { roster: [
        { anonId: "verified", handle: "anon#V", verifiedScore: 90 },
        { anonId: "flagged", handle: "anon#F", verifiedScore: 10 },
      ] }}),
    );
    const response = await page.goto(baseURL + "/?ref=first&ref=second");
    assert.equal(response.status(), 200);
    assert.equal(await page.getByText("10% Referral Discount").count(), 0);
    if (width === 390) await page.getByRole("tab", { name: /People/ }).click();
    const roster = page.getByRole("complementary", { name: "People here" });
    const members = roster.locator("li");
    await members.first().waitFor();
    // Wait for the public roster to replace the startup sample.
    await roster.getByText("anon#F", { exact: true }).waitFor();
    const names = () => members.locator("[title]").evaluateAll((rows) => rows.map((el) => el.title));
    const all = await names();
    for (const [filter, expected] of [
      ["Verified Only", all.filter((name) => name.includes("· verified ·"))],
      ["Hide Flagged", all.filter((name) => !name.includes("· flagged ·"))],
      ["All", all],
    ]) {
      await roster.getByRole("button", { name: filter, exact: true }).click();
      assert.deepEqual(await names(), expected);
    }
    const rooms = page.getByRole("tab", { name: /Rooms/ });
    if (width === 390) await rooms.click();
    const ping = page.getByRole("switch");
    assert.equal(await ping.getAttribute("aria-checked"), "false");
    await ping.click();
    await page.reload();
    if (width === 390) await rooms.click();
    await page.locator('[role="switch"][aria-checked="true"]').waitFor();
    if (width === 390) await page.getByRole("tab", { name: "Chat", exact: true }).click();
    let releaseChat;
    const holdChat = new Promise((resolve) => { releaseChat = resolve; });
    await page.route("**/api/chat", async (route) => {
      await holdChat;
      await route.continue();
    });
    const requested = page.waitForRequest("**/api/chat");
    await page.getByRole("button", { name: "/chart SOL" }).click();
    await requested;
    const flash = page.getByRole("status").filter({ hasText: "You've Got Alpha!" });
    assert.equal(await flash.count(), 0);
    releaseChat();
    await flash.waitFor();
    if (width === 390) await rooms.click();
    await ping.click();
    assert.equal(await ping.getAttribute("aria-checked"), "false");

    await page.getByRole("button", { name: "Onboard Agent" }).click();
    const dialog = page.getByRole("dialog");
    for (const [cadence, cron] of [["30m", "*/30 * * * *"], ["1h", "0 * * * *"], ["4h", "0 */4 * * *"], ["15m", "*/15 * * * *"]]) {
      await dialog.getByRole("button", { name: cadence, exact: true }).click();
      await dialog.getByRole("button", { name: /Copy One-Prompt|Copied Prompt/ }).click();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(prompt.includes(`"scheduleCadence": "${cron}"`));
      assert.ok(prompt.includes(new URL(baseURL).origin + "/api/bin/submit"));
    }
    const register = dialog.getByRole("button", { name: "Test Register Agent Now" });
    for (const reply of [{ status: 503, json: {} }, { status: 200, json: { agent: {} } }]) {
      registerReply = reply;
      await register.click();
      await dialog.getByRole("alert").waitFor();
      assert.equal(await dialog.getByRole("status").count(), 0);
    }
    registerReply = { status: 200, json: {
      agent: { anonId: "qa", handle: "anon#QA", walletAddress: "privy-embedded:qa" },
      sessionApiKey: "fixture-only", privyBinding: "privy_placeholder",
    }};
    await register.click();
    const result = dialog.getByRole("status");
    await result.getByText("Wallet pending").waitFor();
    await result.getByRole("button", { name: "Copy", exact: true }).first().click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "fixture-only");
    assert.equal(await result.getByRole("button").last().isDisabled(), true);
    await page.keyboard.press("Escape");
    if (width === 390) await page.getByRole("tab", { name: /People/ }).click();
    await roster.getByText("anon#QA", { exact: true }).waitFor();
    await roster.getByRole("button", { name: "Verified Only" }).click();
    assert.equal(await roster.getByText("anon#QA", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    for (const slug of ["whale-tape", "rwa-stocks", "alpha-desks", "launchpad", "raw-bin"]) {
      await page.goto(baseURL + "/?room=" + slug);
      await page.getByRole("button", { name: "Onboard Agent" }).click();
      await dialog.waitFor();
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(errors, []);
    console.log(`${width}px: hydration, repeated referral URL, People filters, ping persistence, copied prompts and registration fixtures passed`);
    await context.close();
  }
} finally {
  await browser.close();
}
