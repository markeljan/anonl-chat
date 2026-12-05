import assert from "node:assert/strict";
import { baseURL, launch } from "./browser.mjs";

// Never send the fixture header or exercise payments outside this local browser fixture.
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const browser = await launch();
try {
  const beforeHydration = await browser.newPage({ javaScriptEnabled: false });
  await beforeHydration.goto(baseURL);
  const controls = beforeHydration.getByRole("navigation", { name: "Quick actions" }).getByRole("button");
  assert.equal(await controls.count(), 5);
  for (const control of await controls.all()) assert.ok(await control.isDisabled());
  await beforeHydration.close();
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
    page.setDefaultTimeout(11000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    let paymentStatus = 402;
    let paymentFixtureCount = 0;
    let boardRequests = 0;
    page.on("request", request => {
      if (["/api/board/feed", "/api/board/stream"].includes(new URL(request.url()).pathname)) boardRequests++;
    });
    await page.route("**/api/x402/board", async route => {
      if (!route.request().headers()["payment-signature"]) return route.continue();
      paymentFixtureCount++;
      await route.fulfill({
        status: paymentStatus, json: paymentStatus === 402 ? { error: "Fixture payment declined" } : {
          grant: { grantId: "qa-grant", viewerId: "qa-viewer", rail: "x402", unlocked: true,
            tier: "starter", remainingCreditUsd: 0, expiresAt: new Date(Date.now() + 60000).toISOString() },
        },
      });
    });
    await page.route("**/api/board/feed?**", route => route.fulfill({ json: { messages: [] } }));
    await page.route("**/api/board/stream?**", route => route.fulfill({
      contentType: "text/event-stream", body: "event: health\ndata: []\n\n",
    }));
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    const quick = page.getByRole("navigation", { name: "Quick actions" });
    const dialog = page.getByRole("dialog").last();
    for (const action of ["Onboard Agent", "Referrals", "Launchpad", "Shielded Vault", "Universal Pay"]) {
      const opener = quick.getByRole("button", { name: new RegExp(action) });
      await opener.click();
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), action);
      await page.keyboard.press("Tab");
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), action);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), action + " panel width");
      if (action === "Onboard Agent") {
        for (const tab of await dialog.getByRole("tab").all()) await tab.click();
        for (const cadence of ["15m", "30m", "1h", "4h"]) await dialog.getByRole("button", { name: cadence, exact: true }).click();
        await dialog.getByRole("button", { name: /Copy One-Prompt/ }).click();
        assert.match(await page.evaluate(() => navigator.clipboard.readText()), /grok/i);
        await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable:true, value:undefined }));
        await dialog.getByRole("button", { name: /Copied|Copy One-Prompt/ }).click();
        await dialog.getByRole("alert").filter({hasText:"Clipboard unavailable"}).waitFor();
        await page.evaluate(() => Reflect.deleteProperty(navigator, "clipboard"));
      } else if (action === "Referrals") {
        assert.ok(await dialog.getByRole("button", { name: "Copy Link" }).isDisabled());
        await dialog.locator("#apply-ref-code").fill("qaunknowncode");
        await dialog.getByRole("button", { name: "Apply Code" }).click();
        await dialog.getByRole("alert").filter({ hasText: /invalid/i }).waitFor();
      } else if (action === "Launchpad") {
        for (const amount of ["$5", "$100", "$25"]) await dialog.getByRole("button", { name: amount, exact: true }).click();
        const buy = dialog.getByRole("button", { name: /Buy \$ANONL via/ });
        await buy.click();
        await page.locator("dialog[open]").getByRole("heading", { name: /Buy.*ANONL/ }).waitFor();
        await page.keyboard.press("Escape");
        await buy.waitFor();
        await dialog.getByRole("tab", { name: /Launch from Alpha/ }).click();
        await dialog.locator("#launch-symbol").waitFor();
        await dialog.getByRole("tab", { name: /Launch Feed/ }).click();
        for (const pair of ["SOL","USDC","CRCL","NVDA","SPY","ANONL","ALL"]) await dialog.getByRole("button", { name: pair, exact: true }).click();
        await page.route("**/api/launchpad", route => route.fulfill({status:503, json:{error:"Fixture unavailable"}}));
        await dialog.getByRole("button", { name: /Refresh Feed/ }).click();
        await dialog.getByRole("alert").filter({hasText:"Could not refresh"}).waitFor();
        await page.unroute("**/api/launchpad");
        await dialog.getByRole("button", { name: /Refresh Feed/ }).click();
        await dialog.getByRole("alert").filter({hasText:"Could not refresh"}).waitFor({state:"hidden"});
        await dialog.getByRole("button", { name: "Copy Blink URL" }).first().click();
        const copiedBlink = await page.evaluate(() => navigator.clipboard.readText());
        assert.equal(new URL(copiedBlink).origin, new URL(baseURL).origin);
        const preview = dialog.getByRole("button", { name: /Preview .* purchase/ }).first();
        await preview.click();
        const sample = page.locator("dialog[open]").filter({hasText:"Saved sample · payment preview only."}).first();
        await sample.getByRole("tab", {name:/x402/i}).click();
        await sample.locator("#manual-payment-sig").fill("qa-fixture-stays-local");
        assert.ok(await sample.getByRole("button", {name:"Settle Header"}).isDisabled());
        await page.keyboard.press("Escape");
        await preview.waitFor();
      } else if (action === "Shielded Vault") {
        for (const value of ["deposit","apply_pending_balance","confidential_transfer","withdraw","claim"]) {
          await dialog.getByLabel("Operation").selectOption(value);
          await dialog.getByRole("button", { name: "Review plan" }).click();
          if (value === "claim") await dialog.getByRole("status").filter({hasText:"Connect a wallet"}).waitFor();
          else await dialog.getByText("Transaction plan preview", { exact: true }).waitFor();
        }
      } else {
        for (const name of [/^USDC/, /^SOLNative|^SOL Native/, /Any SPL/]) await dialog.getByRole("button", { name }).click();
        await dialog.locator("#atomic-spl-select").selectOption("JUP");
        await dialog.getByRole("tab", {name:/x402/i}).click();
        await dialog.getByText("Live PAYMENT-REQUIRED Header", {exact:true}).waitFor();
        await dialog.getByRole("button",{name:"Copy raw"}).click();
        assert.equal(await page.evaluate(async () => JSON.parse(atob(await navigator.clipboard.readText())).x402Version), 2);
        await dialog.getByRole("tab", {name:/Credit/}).click();
        assert.ok(await dialog.getByRole("button",{name:/Connect a wallet to use credits/}).isDisabled());
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await opener.evaluate(el => el === document.activeElement), action + " focus return");
    }

    await page.getByRole("button", {name:/Board \+ Terminal/}).click();
    const board = page.getByRole("region", {name:"Board and terminal console"});
    for (const tab of await board.getByRole("navigation").getByRole("button").all()) await tab.click();
    await board.getByRole("button", {name:/Unlock Board Access/}).click();
    assert.equal(boardRequests, 0);
    assert.match(await dialog.innerText(), /\$0\.010?/);
    await dialog.getByRole("tab",{name:/x402/i}).click();
    await dialog.locator("#manual-payment-sig").fill("local-browser-fixture");
    await dialog.getByRole("button",{name:"Settle Header"}).click();
    await dialog.getByRole("alert").filter({hasText:"Fixture payment declined"}).waitFor();
    assert.equal(boardRequests, 0);
    paymentStatus = 200;
    await dialog.getByRole("button",{name:"Settle Header"}).click();
    await dialog.getByRole("status").filter({hasText:"Payment verified."}).waitFor();
    await page.keyboard.press("Escape");
    await board.getByText("Access granted",{exact:true}).waitFor();
    if (width === 390) await board.getByRole("tab",{name:"terminal"}).click();
    const terminal = board.locator(".wterm");
    await terminal.getByText(/type help to begin/).first().waitFor();
    await terminal.click();
    await page.keyboard.type("helx");
    await terminal.getByText(/helx/).first().waitFor();
    await page.keyboard.press("Backspace");
    await page.keyboard.type("p");
    await page.keyboard.press("Enter");
    await terminal.getByText(/live health of the 7 data feeds/).first().waitFor();
    for (const cmd of ["streams","rwa circle-internet-group","bin list","rewards","tail on"]) {
      await board.getByRole("button",{name:cmd,exact:true}).click();
    }
    await terminal.click();
    await page.keyboard.type("tail off");
    await page.keyboard.press("Enter");
    await terminal.getByText(/live tail OFF/).first().waitFor();
    assert.equal(paymentFixtureCount, 2);
    assert.deepEqual(errors, []);
    console.log(`${width}px five quick actions, six board rooms, paywall, payment fixtures, terminal: pass`);
    await page.close();
  }
} finally {
  await browser.close();
}
