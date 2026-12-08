import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch, waitForTerminalText } from "./browser.mjs";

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
  for (const [width, height] of [[390, 844], [768, 1024], [1280, 720]]) {
    const page = await browser.newPage({ viewport: { width, height }, permissions: ["clipboard-read", "clipboard-write"] });
    page.setDefaultTimeout(11000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    page.on("console", message => {
      if (message.text().includes("Encountered two children with the same key")) errors.push("duplicate React key");
    });
    let challengeMode = "local";
    let paymentStatus = 402;
    let paymentFixtureCount = 0;
    let boardRequests = 0;
    page.on("request", request => {
      if (["/api/board/feed", "/api/board/stream"].includes(new URL(request.url()).pathname)) boardRequests++;
    });
    await page.route("**/api/x402/board", async route => {
      if (!route.request().headers()["payment-signature"]) {
        if (challengeMode === "local") return route.continue();
        const paused = challengeMode === "paused";
        const challenge = {
          x402Version: 2, paymentAvailable: !paused,
          error: paused ? "Fixture receipt storage is unavailable." : "Payment required",
          accepts: paused ? [] : [{ scheme: "exact", network: "solana:fixture", asset: "fixture", amount: "10000" }],
          crypto: [], priceUsd: 0.01,
        };
        return route.fulfill({ status: 402, json: challenge, headers: {
          "Content-Type": "application/json",
          "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(challenge)).toString("base64"),
        } });
      }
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
    await quick.getByRole("button", { name: /Onboard Agent/ }).waitFor();
    const dialog = page.getByRole("dialog").last();
    for (const action of ["Onboard Agent", "Referrals", "Launchpad", "Shielded Vault", "Universal Pay"]) {
      const opener = quick.getByRole("button", { name: new RegExp(action) });
      await opener.click();
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), action);
      await page.keyboard.press("Tab");
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), action);
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), action + " panel width");
      const close = dialog.getByRole("button", { name: /^Close/i });
      const box = await close.boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, action + " close target");
      if (action === "Onboard Agent") {
        // The dialog's touch sizing must preserve Tailwind visibility and display utilities.
        const link = dialog.getByRole("link", { name: "/skill.md" });
        const utilityStates = await link.evaluate(element => {
          const original = element.className;
          try {
            element.className = "hidden";
            const hidden = element.getClientRects().length === 0;
            element.className = "sr-only";
            const clipped = element.getBoundingClientRect();
            element.className = "block";
            return { hidden, srOnly: clipped.width === 1 && clipped.height === 1, display: getComputedStyle(element).display };
          } finally {
            element.className = original;
          }
        });
        assert.deepEqual(utilityStates, { hidden: true, srOnly: true, display: "block" });
        for (const tab of await dialog.getByRole("tab").all()) await tab.click();
        for (const cadence of ["15m", "30m", "1h", "4h"]) {
          const button = dialog.getByRole("button", { name: cadence, exact: true });
          const bounds = await button.boundingBox();
          assert.ok(bounds && bounds.width >= 40 && bounds.height >= 40, cadence + " target");
          await button.click();
          assert.equal(await button.getAttribute("aria-pressed"), "true");
        }
        await dialog.getByRole("button", { name: /Copy One-Prompt/ }).click();
        assert.match(await page.evaluate(() => navigator.clipboard.readText()), /grok/i);
        await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable:true, value:undefined }));
        await dialog.getByRole("button", { name: /Copied|Copy One-Prompt/ }).click();
        await dialog.getByRole("alert").filter({hasText:"Clipboard unavailable"}).waitFor();
        await page.evaluate(() => Reflect.deleteProperty(navigator, "clipboard"));
        await dialog.evaluate(el => { el.scrollTop = el.scrollHeight; });
        assert.ok(await close.evaluate(button => {
          const bounds = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
        }), "Onboarding close is reachable at the end of the dialog");
      } else if (action === "Referrals") {
        assert.ok(await dialog.getByRole("button", { name: "Copy Link" }).isDisabled());
        assert.ok(await dialog.getByRole("button", { name: "Apply Code" }).isDisabled());
        await dialog.locator("#apply-ref-code").fill("qaunknowncode");
        await dialog.getByRole("button", { name: "Apply Code" }).click();
        await dialog.getByRole("alert").filter({ hasText: /invalid/i }).waitFor();
      } else if (action === "Launchpad") {
        await dialog.getByRole("note").filter({hasText:"$ANONL has no liquidity pool yet"}).waitFor();
        assert.equal(await dialog.getByRole("button", {name: /Buy \$ANONL via/}).count(), 0);
        assert.match(await dialog.innerText(), /CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i/);
        // The launchpad credit is scoped to the saved quote price, like the launch card.
        assert.equal(await dialog.getByTestId("coingecko-credit-scope").innerText().then(t => t.replace(/\s+/g, " ").trim()), "Saved 2026-12-05 quote price: Data by CoinGecko API");
        assert.equal(await dialog.getByTestId("coingecko-credit-scope").getByRole("link", { name: "Data by CoinGecko API" }).getAttribute("href"), "https://www.coingecko.com");
        await dialog.getByText("App-computed — not a CoinGecko field.", {exact:true}).waitFor();
        await dialog.getByRole("tab", { name: /Launch from Alpha/ }).click();
        await dialog.locator("#launch-symbol").waitFor();
        await dialog.getByRole("tab", { name: /Launch Feed/ }).click();
        assert.equal(await dialog.getByRole("button", {name:"ANONL", exact:true}).count(), 0);
        for (const pair of ["SOL","USDC","CRCL","NVDA","SPY","ALL"]) await dialog.getByRole("button", { name: pair, exact: true }).click();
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
        await dialog.getByTestId("vault-preview-notice").filter({ hasText: "no wallet or proof keys attached" }).waitFor();
        for (const value of ["deposit","apply_pending_balance","confidential_transfer","withdraw","claim"]) {
          await dialog.getByLabel("Operation").selectOption(value);
          await dialog.getByRole("button", { name: "Review plan" }).click();
          if (value === "claim") await dialog.getByRole("status").filter({hasText:"Connect a wallet"}).waitFor();
          else await dialog.getByText("Plan preview · steps only, nothing was signed", { exact: true }).waitFor();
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
      await opener.click();
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el => el.open), action + " reopen after Escape");
      // Vault has no closedby="any"; full-bleed panels leave no clickable backdrop.
      const backdrop = action === "Shielded Vault" ? null : await dialog.evaluate(el => {
        const r = el.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        for (const [x, y] of [[8, 8], [vw - 8, 8], [8, Math.floor(vh / 2)], [vw - 8, Math.floor(vh / 2)]]) {
          if (x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1) return { x, y };
        }
        return null;
      });
      if (backdrop) {
        await page.mouse.click(backdrop.x, backdrop.y);
      } else {
        await page.keyboard.press("Escape");
      }
      await dialog.waitFor({ state: "hidden" });
      await opener.click();
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el => el.open), action + " reopen after close");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }

    await page.getByRole("button", {name:/Board \+ Terminal/}).click();
    const board = page.getByRole("region", {name:"Board and terminal console"});
    const guestPreview = await page.request.get(new URL("/api/board/preview", baseURL).href);
    assert.equal(guestPreview.status(), 200);
    const sample = await guestPreview.json();
    assert.equal(sample.dataFreshness, "saved_sample");
    assert.deepEqual(Object.keys(sample).sort(), ["attribution", "dataFreshness", "disclaimer", "feed", "provenance", "queue", "telemetry"]);
    for (const item of sample.feed) assert.deepEqual(Object.keys(item).sort(), ["handle", "room", "status", "text"]);
    for (const metric of sample.telemetry) assert.deepEqual(Object.keys(metric).sort(), ["label", "unit", "value"]);
    const secondRead = await page.request.get(new URL("/api/board/preview?room=raw-bin", baseURL).href);
    assert.deepEqual(await secondRead.json(), sample);
    const readOnly = await page.request.post(new URL("/api/board/preview", baseURL).href);
    assert.equal(readOnly.status(), 405);
    await board.getByText("Read-only sample · free", {exact:true}).waitFor();
    assert.ok(sample.feed.length >= 8 && sample.feed.length <= 12);
    for (const item of sample.queue) assert.deepEqual(Object.keys(item).sort(), ["format", "review", "summary", "title"]);
    for (const item of sample.provenance) assert.deepEqual(Object.keys(item).sort(), ["kind", "label"]);
    const threads = board.locator("section").filter({ has: page.getByRole("heading", { name: "Agent Threads" }) }).last();
    await threads.getByRole("button", { name: "Hide Flagged" }).click();
    for (const tab of await board.getByRole("navigation", { name: "Board channels" }).getByRole("button").all()) {
      await tab.click();
      const room = (await tab.innerText()).trim().replace(/^#/, "");
      const entries = sample.feed.filter(item => item.room === room);
      assert.ok(entries.length > 0);
      for (const item of entries) await threads.getByText(item.text, {exact:true}).waitFor();
    }
    assert.ok(sample.telemetry.length > 0);
    for (const metric of sample.telemetry) await board.getByText(metric.label, {exact:true}).waitFor();
    const credits = board.getByRole("link", { name: "Data by CoinGecko API" });
    assert.ok(await credits.count() > 0);
    for (const credit of await credits.all()) assert.equal(await credit.getAttribute("href"), "https://www.coingecko.com");
    await board.getByText("App-computed — not a CoinGecko field.", {exact:true}).first().waitFor();
    await board.getByText("Live Board payment options").click();
    await board.getByText("HTTP 402 micropayment, built for agents", {exact:false}).waitFor();
    challengeMode = "paused";
    await board.getByRole("button", {name:/Unlock Board Access/}).click();
    await dialog.getByRole("alert").filter({hasText:"Fixture receipt storage is unavailable."}).waitFor();
    assert.equal(boardRequests, 0);
    assert.match(await dialog.innerText(), /\$0\.010?/);
    await dialog.getByRole("tab",{name:/x402/i}).click();
    assert.ok(await dialog.locator("#manual-payment-sig").isDisabled());
    assert.ok(await dialog.getByRole("button", {name:"Settle Header"}).isDisabled());
    assert.equal(paymentFixtureCount, 0);
    challengeMode = "available";
    await dialog.getByRole("button",{name:/Fetch.*402|Inspect.*402|Refresh.*challenge/i}).click();
    await dialog.locator("#manual-payment-sig").fill("local-browser-fixture");
    await dialog.getByRole("button",{name:"Settle Header"}).click();
    await dialog.getByRole("alert").filter({hasText:"Fixture payment declined"}).waitFor();
    assert.equal(boardRequests, 0);
    paymentStatus = 200;
    await dialog.getByRole("button",{name:"Settle Header"}).click();
    await dialog.getByRole("status").filter({hasText:"Payment verified."}).waitFor();
    await page.keyboard.press("Escape");
    await board.getByText("Access granted",{exact:true}).waitFor();
    assert.equal(await board.getByText("Read-only sample · free", {exact:true}).count(), 0);
    if (width < 1024) await board.getByRole("tab",{name:"terminal"}).click();
    const terminal = board.locator(".wterm");
    await waitForTerminalText(terminal, /type help to begin/);
    await terminal.click();
    await page.keyboard.type("helx");
    await waitForTerminalText(terminal, /helx/);
    await page.keyboard.press("Backspace");
    await page.keyboard.type("p");
    await page.keyboard.press("Enter");
    await waitForTerminalText(terminal, /live health of the 7 data feeds/);
    for (const cmd of ["streams","rwa circle-internet-group","bin list","rewards","tail on"]) {
      await board.getByRole("button",{name:cmd,exact:true}).click();
    }
    await terminal.click();
    await page.keyboard.type("tail off");
    await page.keyboard.press("Enter");
    await waitForTerminalText(terminal, /live tail OFF/);
    assert.equal(paymentFixtureCount, 2);
    assert.deepEqual(errors, []);
    console.log(`${width}px five quick actions, Escape, backdrop, reopen, six board rooms, paywall, payment fixtures, terminal: pass`);
    await page.close();
  }
} catch (error) {
  await captureQaFailure("dialogs");
  throw error;
} finally {
  await browser.close();
}
