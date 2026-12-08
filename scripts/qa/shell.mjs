import assert from "node:assert/strict";
import { launch, baseURL } from "./browser.mjs";

const browser = await launch();
try {
  const resizePage = await browser.newPage({ viewport: { width: 1024, height: 844 } });
  await resizePage.goto(baseURL);
  for (const chooser of ["Chat room panes", "Console panes"]) {
    if (chooser === "Console panes") {
      await resizePage.getByRole("button", { name: /Board \+ Terminal/ }).click();
    }
    const tablist = resizePage.locator(`[role="tablist"][aria-label="${chooser}"]`);
    const tabs = await tablist.getByRole("tab", { includeHidden: true }).all();
    assert.equal(tabs.length, chooser === "Console panes" ? 2 : 3);
    for (const width of [1024, 1023, 1024]) {
      await resizePage.setViewportSize({ width, height: 844 });
      const tabbed = width < 1024;
      await tablist.waitFor({ state: tabbed ? "visible" : "hidden" });
      for (const tab of tabs) {
        const panelId = await tab.getAttribute("aria-controls");
        const panel = resizePage.locator(`[id="${panelId}"]`);
        const semantics = panel.and(resizePage.locator('[role="tabpanel"][aria-labelledby]'));
        await semantics.waitFor({ state: tabbed ? "attached" : "detached", timeout: 3000 });
        if (tabbed) {
          assert.equal(await panel.getAttribute("aria-labelledby"), await tab.getAttribute("id"));
        } else {
          assert.ok(await panel.isVisible());
          assert.equal(await panel.getAttribute("role"), null);
          assert.equal(await panel.getAttribute("aria-labelledby"), null);
        }
      }
    }
  }
  await resizePage.close();

  for (const [width, height] of [[390, 844], [768, 1024], [1280, 720]]) {
    const context = await browser.newContext({
      viewport: { width, height },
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
    const actions = page.getByRole("navigation", { name: "Quick actions" }).getByRole("button");
    assert.equal(await actions.count(), 5);
    await page.evaluate(() => document.fonts.ready);
    const modes = page.getByRole("group", { name: "Interface mode" }).getByRole("button");
    const credit = page.getByRole("contentinfo").getByRole("link", { name: "Data by CoinGecko API" });
    const toolbar = page.locator(".aol-toolbar");
    const chips = toolbar.getByRole("button");
    assert.equal(await chips.count(), 10);
    const composer = page.locator(".aol-composer");
    const visibleTargets = [
      ...await actions.all(), ...await modes.all(),
      composer.getByRole("textbox"), composer.getByRole("button", { name: "Send" }), credit,
    ];
    for (const control of visibleTargets) {
      const box = await control.boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, "Shell control has a 40px hit area");
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, "Shell control is reachable without panning");
      assert.ok(box.y >= 0 && box.y + box.height <= height + 1, "Shell control fits the viewport");
    }
    const toolbarBox = await toolbar.boundingBox();
    assert.ok(toolbarBox);
    if (width < 1024) {
      assert.ok(toolbarBox.height <= 56, "command chips stay on one scrolling row");
    }
    if (width === 390) {
      const feed = await page.getByRole("region", { name: "Chat messages" }).boundingBox();
      assert.ok(feed && feed.height >= 420, "chat feed is at least 420px at 390x844");
      for (const action of await actions.all()) {
        const overflow = await action.evaluate((el) => {
          const nodes = [el, ...el.querySelectorAll("*")];
          return nodes.some((node) => node.scrollWidth > node.clientWidth + 1);
        });
        assert.equal(overflow, false, "quick-action text is truncated at 390");
      }
      await page.setViewportSize({ width: 360, height: 844 });
      for (const action of await actions.all()) {
        const box = await action.boundingBox();
        assert.ok(box && box.width >= 40 && box.height >= 40, "Shell control has a 40px hit area at 360");
        const overflow = await action.evaluate((el) => {
          const nodes = [el, ...el.querySelectorAll("*")];
          return nodes.some((node) => node.scrollWidth > node.clientWidth + 1);
        });
        assert.equal(overflow, false, "quick-action text is truncated at 360");
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    for (const chip of await chips.all()) {
      await chip.scrollIntoViewIfNeeded();
      const box = await chip.boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, "Chip has a 40px hit area");
      assert.ok(box.y >= 0 && box.y + box.height <= height + 1, "Chip fits the viewport");
      assert.ok(await chip.evaluate((el) => {
        const bar = el.closest(".aol-toolbar");
        if (!bar) return false;
        const r = el.getBoundingClientRect();
        const tr = bar.getBoundingClientRect();
        return r.left >= tr.left - 1 && r.right <= tr.right + 1;
      }), "Chip is in the toolbar viewport after scrolling");
    }
    assert.equal(await page.getByText("10% Referral Discount").count(), 0);
    if (width < 1024) {
      const chatPane = page.getByRole("tab", { name: "Chat", exact: true });
      await chatPane.focus();
      for (const [key, name] of [["Home", /Rooms/], ["ArrowRight", /^Chat$/], ["End", /People/]]) {
        await page.keyboard.press(key);
        await page.getByRole("tabpanel", { name }).waitFor();
        assert.ok(await page.getByRole("tab", { name, selected: true }).evaluate(el => el === document.activeElement));
      }
    }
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
    if (width < 1024) await rooms.click();
    const ping = page.getByRole("switch");
    assert.equal(await ping.getAttribute("aria-checked"), "true");
    await ping.click();
    assert.equal(await ping.getAttribute("aria-checked"), "false");
    await page.reload();
    if (width < 1024) await rooms.click();
    await page.locator('[role="switch"][aria-checked="false"]').waitFor();
    await ping.click();
    await page.locator('[role="switch"][aria-checked="true"]').waitFor();
    await page.reload();
    if (width < 1024) await rooms.click();
    await page.locator('[role="switch"][aria-checked="true"]').waitFor();
    if (width < 1024) await page.getByRole("tab", { name: "Chat", exact: true }).click();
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
    if (width < 1024) await rooms.click();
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
    if (width < 1024) await page.getByRole("tab", { name: /People/ }).click();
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
