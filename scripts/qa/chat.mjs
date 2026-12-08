import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

// Moderation below writes only to the built-in local sample.
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname));
const browser = await launch();
try {
  for (const width of [1280, 768, 390]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // The seeded swap card (first screen) asks for a live Jupiter quote once mounted.
    const seedQuote = page.waitForResponse(r => r.url().includes("/api/quote/seed"), { timeout: 15_000 })
      .then(r => r.json()).catch(() => null);
    await page.goto(baseURL);
    const feed = page.getByRole("region", { name: "Chat messages" });
    const composer = page.getByRole("textbox", { name: /slash command/ });
    await composer.waitFor();
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    async function room(slug) {
      if (width < 1024) await page.getByRole("tab", { name: /Rooms/ }).click();
      await page.getByRole("button", { name: new RegExp("#" + slug) }).click();
      await feed.getByText("*** You are in #" + slug + ".", { exact: false }).waitFor();
    }
    async function command(text, action) {
      const n = await feed.locator("article").count();
      if (action) await action();
      else await button(page, text).click();
      const result = feed.locator("article").nth(n + 1).locator("section").first();
      await result.waitFor();
      await button(page, "Send").waitFor();
      return result;
    }
    async function copy(card, name) {
      await button(card, name).click();
      await card.getByRole("button", { name: /Copied/ }).waitFor();
      return page.evaluate(() => navigator.clipboard.readText());
    }
    async function escape() {
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    async function attribution(card) {
      // A card can carry more than one attribution (the RWA card's live tape has its own); check every one.
      const links = card.getByRole("link", { name: "Data by CoinGecko API" });
      await links.first().waitFor();
      for (const link of await links.all()) assert.equal(await link.getAttribute("href"), "https://www.coingecko.com");
      await card.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
    }
    // The quote's own source pill must agree with its source line: Jupiter only when the
    // amount comes from a Jupiter quote, a sample label otherwise. Never CoinGecko.
    async function quoteOrigin(card) {
      const source = await card.getByTestId("blink-quote-source").innerText();
      const origin = await card.getByTestId("blink-quote-origin").innerText();
      if (/^Live Jupiter quote/.test(source)) assert.equal(origin, "Live quote from Jupiter · not CoinGecko data");
      else if (/^Scaled estimate/.test(source)) assert.equal(origin, "Scaled from a Jupiter quote · not CoinGecko data");
      else if (/^Saved-sample estimate/.test(source)) assert.equal(origin, "Saved sample · not a live quote");
      else assert.equal(origin, "Source unknown · not a live quote");
      const box = await card.getByTestId("blink-quote-origin").evaluate(el => [el.scrollWidth, el.clientWidth]);
      assert.ok(box[0] <= box[1] + 1, "quote source pill overflows");
    }
    // The swap quote is Jupiter's. A CoinGecko credit appears only for CoinGecko data on the card
    // (a cited "coingecko" source or an RWA mint) and says which; otherwise the card says it has none.
    async function swapCredit(card, scope) {
      if (scope) {
        await attribution(card);
        assert.equal(await card.getByTestId("coingecko-credit-scope").innerText().then(t => t.replace(/\s+/g, " ").trim()), scope + ": Data by CoinGecko API");
      } else {
        assert.equal(await card.getByRole("link", { name: /CoinGecko API/ }).count(), 0, "swap card without CoinGecko data carries a CoinGecko credit");
        await card.getByTestId("card-source-note").filter({ hasText: "No CoinGecko data on this card" }).waitFor();
        await card.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
      }
    }
    async function swap(card, scope) {
      await quoteOrigin(card);
      await card.getByRole("spinbutton").fill("");
      assert.equal(await button(card, "Review swap options").isEnabled(), false);
      for (const amount of ["0.1","0.5","1","2.5"]) {
        await button(card, amount).click();
        assert.equal(await card.getByRole("spinbutton").inputValue(), amount);
        await quoteOrigin(card);
      }
      const href = await copy(card, "Copy Blink URL");
      const shared = await page.request.get(href);
      assert.equal(shared.status(), 200);
      assert.match((await shared.json()).title, /Swap SOL for USDC/);
      for (const [label, rail] of [["Crypto (SOL/USDC)","crypto"],["x402 SVM","x402"],["$ANONL Credits","anonl_credits"]]) {
        await button(card, label).click();
        assert.equal(await button(card, label).getAttribute("aria-pressed"), "true");
        await button(card, "Review swap options").click();
        await page.locator(`dialog[open] #pay-tab-${rail}[aria-selected="true"]`).waitFor();
        await escape();
        assert.doesNotMatch(await card.innerText(), /Dispatched/);
      }
      // The close button returns focus to the opener too (the modal is re-keyed on close, so no
      // native "close" event fires), and the title repeats the card's amount and tickers.
      const review = button(card, "Review swap options");
      await review.click();
      const options = page.locator("dialog[open]");
      await options.getByRole("heading", { name: "Prepare 2.5 SOL → USDC swap", exact: true }).waitFor();
      await options.getByRole("button", { name: "Close payment modal" }).click();
      await options.waitFor({ state: "hidden" });
      assert.ok(await review.evaluate(el => el === document.activeElement), "focus returns after the close button");
      await swapCredit(card, scope);
    }
    async function verifyRecap(card) {
      await card.getByText("Illustrative sample", {exact:true}).waitFor();
      for (const label of ["Example swap", "Example fee", "Example fee distribution"]) {
        await card.getByText(label, {exact:true}).waitFor();
      }
      for (const label of ["Swapped", "Total Fee Paid", "Fee Distribution Receipt"]) {
        assert.equal(await card.getByText(label, {exact:true}).count(), 0);
      }
      await card.getByText("139.00 USDC", {exact:true}).waitFor();
      const amounts = await card.locator("dl dd").allTextContents();
      assert.deepEqual(amounts, ["$1.39", "$0.70", "$0.69", "$0.00"]);
      // The illustrative example holds no CoinGecko figure: no credit, says so, keeps App-computed.
      assert.equal(await card.getByRole("link", { name: /CoinGecko API/ }).count(), 0, "illustrative recap carries a CoinGecko credit");
      await card.getByTestId("card-source-note").filter({ hasText: "No CoinGecko data on this card" }).waitFor();
      await card.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
      // The receipt controls depend on whether the card has a shareable signature.
      const signature = button(card, "Copy Signature");
      if (await signature.count()) {
        const copied = await copy(card, "Copy Signature");
        assert.ok(copied.length > 0);
        const explorer = await card.getByRole("link", {name:/Explorer/}).getAttribute("href");
        assert.equal(new URL(explorer).pathname, "/tx/" + copied);
      }
    }
    // First screen: the seeded swap card shows the live Jupiter quote when the server got one,
    // and the labelled saved sample otherwise; its source line and pill always agree.
    async function seededCard(p) {
      return p.getByRole("region", { name: "Chat messages" }).locator("section")
        .filter({ has: p.getByTestId("blink-quote-source") }).last();
    }
    async function expectSeed(card, body) {
      if (body?.live) {
        await card.getByTestId("blink-quote-source").getByText("Live Jupiter quote at card creation", { exact: false }).waitFor();
        await card.getByText(body.estimatedOutUi.split(" · ")[0], { exact: true }).waitFor();
        assert.equal(await card.getByTestId("blink-quote-origin").innerText(), "Live quote from Jupiter · not CoinGecko data");
      } else {
        assert.equal(await card.getByTestId("blink-quote-source").innerText(), "Saved-sample estimate · not a quote");
        await card.getByText("27.24 USDC", { exact: true }).waitFor();
        assert.equal(await card.getByTestId("blink-quote-origin").innerText(), "Saved sample · not a live quote");
      }
      await quoteOrigin(card);
    }
    await expectSeed(await seededCard(page), await seedQuote);
    // First screen also shows the scout's latest (stored log or the recorded sample), honestly
    // labelled, without pushing the composer or the swap card off screen.
    async function expectScoutTeaser(p) {
      const strip = p.getByTestId("scout-teaser");
      await strip.waitFor();
      const source = await strip.getAttribute("data-source");
      assert.ok(["saved_sample", "stored_log"].includes(source), "scout teaser source");
      assert.equal(await strip.getByTestId("scout-teaser-freshness").innerText(), source === "saved_sample" ? "Saved sample" : "Stored scout log");
      assert.match(await strip.getByTestId("scout-teaser-time").innerText(), /\d\d:\d\d UTC/);
      assert.equal(await strip.getByRole("link", { name: "Data by CoinGecko API" }).getAttribute("href"), "https://www.coingecko.com");
      await strip.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
      await button(strip, "Run /scan pools").waitFor();
      await button(strip, "Open /scout log").waitFor();
      const vh = p.viewportSize().height;
      const within = async (locator, what) => {
        const b = await locator.boundingBox();
        assert.ok(b && b.y >= 0 && b.y + b.height <= vh + 1, `${what} is off the first screen at ${width}px`);
        return b;
      };
      await within(strip, "scout teaser");
      await within(p.getByRole("textbox", { name: /slash command/ }), "composer");
      // The seeded swap card still shows its controls inside the visible feed.
      const feedBox = await within(p.getByRole("region", { name: "Chat messages" }), "chat feed");
      // The feed opens on the top of the seeded card (scripts/qa/first-screen.mjs), so its title row
      // must be inside the visible feed; its controls sit at the card's foot, below the fold.
      const card = await seededCard(p);
      const inFeed = (b) => b && b.y >= feedBox.y - 1 && b.y + b.height <= feedBox.y + feedBox.height + 1;
      const titleRow = await card.locator("header h2").first().boundingBox();
      assert.ok(inFeed(titleRow), `swap card pushed out of view at ${width}px`);
      // The controls are still there: "Review swap options" comes into the visible feed once the feed is scrolled to the bottom.
      const reviewButton = button(card, "Review swap options");
      await reviewButton.waitFor();
      await p.getByRole("region", { name: "Chat messages" }).evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await p.waitForTimeout(250);
      assert.ok(inFeed(await reviewButton.boundingBox()), `swap card controls out of view after scrolling the feed to the bottom at ${width}px`);
    }
    await expectScoutTeaser(page);
    if (width === 1280) {
      // Its action runs /scan pools, and the strip steps aside once the conversation starts.
      const other = await ctx.newPage();
      await other.goto(baseURL);
      const strip = other.getByTestId("scout-teaser");
      await button(strip, "Run /scan pools").click();
      await other.getByRole("region", { name: "Chat messages" }).locator("article").getByText(/Solana pools/).first().waitFor();
      await strip.waitFor({ state: "detached" });
      await other.close();
    }
    if (width === 1280) {
      // Both branches, independent of whether this server can reach Jupiter.
      const live = { live: true, estimatedOutUi: "27.31 USDC · Live Jupiter quote at card creation", priceImpactPct: 0.0001 };
      for (const body of [{ live: false }, live]) {
        const other = await ctx.newPage();
        await other.route("**/api/quote/seed**", route => route.fulfill({ json: body }));
        const answered = other.waitForResponse(r => r.url().includes("/api/quote/seed"));
        await other.goto(baseURL);
        await answered;
        await expectSeed(await seededCard(other), body);
        await other.close();
      }
    }
    await room("solana-trenches");
    // The seeded card cites a CoinGecko-tagged pulse.
    await swap(feed.locator("section").first(), "Cited context");
    const pulse = button(feed, "Cite alpha").first();
    await pulse.click();
    assert.match(await composer.inputValue(), /citing anon#/);
    await button(page,"Clear").click();
    await room("rwa-stocks");
    await room("whale-tape");
    await room("alpha-desks");
    const recap = feed.locator("section").first();
    await verifyRecap(recap);
    await room("launchpad");
    await room("raw-bin");
    const bin = feed.locator("section").first();
    assert.match(await copy(bin, "Copy CID"), /^bafk/);
    // Reviews are filed by registered agents: no Pass/Fail until this page registers one.
    await bin.getByText("Reviews are filed by registered agents.").waitFor();
    assert.equal(await button(bin, "Fail").count(), 0);
    async function registerAgent(open) {
      await open();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Test Register Agent Now" }).click();
      await dialog.getByRole("status").waitFor();
      await escape();
    }
    await registerAgent(() => bin.getByRole("link", { name: "Register an agent" }).click());
    const moderation = bin.getByLabel("Moderator review comment");
    await moderation.fill("Local QA sample");
    for (let star = 1; star <= 5; star++) {
      await button(bin, String(star)).click();
      assert.equal(await button(bin, String(star)).getAttribute("aria-pressed"), "true");
    }
    // One verdict per agent per drop: the Pass comes from a second registered agent.
    await button(bin, "Fail").click();
    await bin.getByText("RAW BIN · FAILED", { exact: true }).waitFor();
    await button(bin, "Pass").click();
    await bin.getByText("Your agent already reviewed this drop, or it is your own.", { exact: true }).waitFor();
    await registerAgent(() => page.getByRole("button", { name: "Onboard Agent" }).click());
    await button(bin, "Pass").click();
    await bin.getByText("RAW BIN · PASSED", { exact: true }).waitFor();
    await page.route("**/api/bin/*/verify", route => route.fulfill({status:503,json:{error:"Moderation unavailable"}}));
    await button(bin, "Fail").click();
    await bin.getByText("Moderation unavailable", {exact:true}).waitFor();
    await bin.getByText("RAW BIN · PASSED", {exact:true}).waitFor();
    await page.unroute("**/api/bin/*/verify");
    for (const [label,rail] of [["x402","x402"],["$ANONL Credits","anonl_credits"],["SOL/USDC","crypto"]]) {
      await button(bin,label).click();
      await bin.getByRole("button", { name: /^Unlock( sample)? \(3-Way Pay\)$/ }).click();
      await page.locator(`dialog[open] #pay-tab-${rail}[aria-selected="true"]`).waitFor();
      await escape();
      assert.equal(await bin.locator("pre").count(),0);
    }
    await room("solana-trenches");
    const rwa = await command("/rwa CRCL");
    for (const ticker of ["NVDA","TSLA","SPY","QQQ","XAU","CRCL"]) {
      const tab = rwa.getByRole("tab",{name:ticker,exact:true});
      await tab.click();
      await rwa.locator('[role="tab"][aria-selected="true"]').filter({hasText:ticker}).waitFor();
      await rwa.getByRole("heading",{name:new RegExp(ticker)}).waitFor();
    }
    await page.route("**/api/rwa/nvidia", route => route.fulfill({status:503,json:{error:"temporarily unavailable"}}));
    await rwa.getByRole("tab",{name:"NVDA"}).click();
    await rwa.getByText("Could not load this asset. Try again.").waitFor();
    await rwa.getByRole("tab",{name:"CRCL",selected:true}).waitFor();
    await page.unroute("**/api/rwa/nvidia");
    await attribution(rwa);
    const tape = rwa.getByTestId("rwa-live-tape");
    await tape.getByTestId("rwa-live-tape-empty").waitFor();
    const tapeText = await tape.innerText();
    assert.match(tapeText, /Live trade tape needs a server CoinGecko key/);
    assert.match(tapeText, /This sample has no saved trades/);
    assert.match(tapeText, /Saved sample, not live/);
    assert.match(tapeText, /Data by CoinGecko API/);
    assert.doesNotMatch(tapeText, /Data by CoinGecko APIno /);
    assert.doesNotMatch(tapeText, /no Solana mint to poll/);
    assert.doesNotMatch(tapeText, /No live CoinGecko Solana token list/);
    const blink = await command("/swap Blink");
    // No citation (cleared above): nothing on this card is CoinGecko data, so no CoinGecko credit.
    await swap(blink, null);
    const chart = await command("/chart SOL");
    for (const timeframe of ["24h","30d","90d","7d"]) {
      await chart.getByRole("tab",{name:timeframe,exact:true}).click();
      await chart.locator('[role="tab"][aria-selected="true"]').filter({hasText:timeframe}).waitFor();
      if (timeframe === "90d") {
        await feed.locator("article").last().getByText(/initial chart for Solana/i).waitFor();
      }
    }
    await page.route("**/api/chart?**", route => route.fulfill({status:503,json:{error:"temporarily unavailable"}}));
    await chart.getByRole("tab",{name:"24h"}).click();
    await chart.getByText("Could not load 24h data. Still showing 7d.").waitFor();
    await chart.getByRole("tab",{name:"7d",selected:true}).waitFor();
    await page.unroute("**/api/chart?**");
    await attribution(chart);
    const fromChart = await command("", () => button(chart, "Swap Blink").click());
    await fromChart.getByLabel("Pay (USDC)").waitFor();
    const news = await command("/alpha");
    await attribution(news);
    await button(news,"Cite as Alpha & Build Blink").click();
    assert.match(await composer.inputValue(), /^\/swap 0\.5 SOL to USDC citing /);
    const citedBlink = await command("", () => composer.press("Enter"));
    await citedBlink.getByText("Cited Alpha Contributors (1)", {exact:true}).waitFor();
    // A cited news item ("tweet") is not CoinGecko data either.
    await swapCredit(citedBlink, null);
    assert.equal(await button(citedBlink, "Review swap options").isEnabled(),true);
    assert.equal((await page.request.get(await copy(citedBlink, "Copy Blink URL"))).status(),200);
    await button(page,"Clear").click();
    await command("/bin");
    const vault = await command("/vault");
    await vault.getByLabel("Amount (base units)").fill("1250000");
    const sampleRecipient = "11111111111111111111111111111111";
    await vault.getByLabel("Recipient wallet").fill(sampleRecipient);
    for (const [label, operation] of [["Deposit","deposit"],["Apply Pending","apply_pending_balance"],["Claim Shielded","claim"],["Anon Tip","confidential_transfer"]]) {
      await button(vault,label).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.equal(await dialog.getByLabel("Operation").inputValue(), operation);
      if (label === "Deposit") assert.equal(await dialog.getByLabel("Amount in base units").inputValue(),"1250000");
      if (label === "Anon Tip") assert.ok(await dialog.locator(`input[value="${sampleRecipient}"]`).count());
      await escape();
      assert.doesNotMatch(await vault.innerText(), /Claimed |Shielded 1250000|Queued confidential/);
    }
    const launch = await command("/launch");
    await launch.getByRole("heading",{name:/CRCLGAP/}).waitFor();
    const shared = await copy(launch, "Copy Blink");
    assert.equal(new URL(shared).searchParams.get("launchId"), "launch-crcl-gap");
    for (const amount of ["0.1","0.5","1"]) {
      await button(launch, amount + " CRCL").click();
      assert.equal(await button(launch,amount + " CRCL").getAttribute("aria-pressed"),"true");
      await button(launch,"Preview buy flow · " + amount + " CRCL").click();
      await page.getByRole("dialog").getByRole("heading", {name:/CRCLGAP/}).waitFor();
      await escape();
    }
    // The curve figure is app math over a quote price saved from CoinGecko: the credit says so
    // (docs/qa/GATEWAY_GROUNDING.md).
    await attribution(launch);
    assert.equal(await launch.getByTestId("coingecko-credit-scope").innerText().then(t => t.replace(/\s+/g, " ").trim()), "Saved 2026-12-05 quote price: Data by CoinGecko API");
    await composer.fill("/swap 1 SOL to UNLISTED");
    const preview = await command("", () => composer.press("Enter"));
    await preview.getByRole("heading",{name:/SOL -> UNLISTED/}).waitFor();
    assert.equal(await button(preview,"Copy Blink URL").count(),0);
    await preview.getByText("Preview only · No route available for SOL to UNLISTED.").waitFor();
    assert.equal(await button(preview,"Review swap options").count(),0);
    const sample = await command("/recap");
    await verifyRecap(sample);
    // The entered amount survives rendering later messages in the same room.
    assert.equal(await blink.getByRole("spinbutton").inputValue(), "2.5");
    await composer.fill("Chart and swap SOL");
    await command("", () => composer.press("Enter"));
    const bundle = feed.locator("article").last();
    await bundle.getByRole("heading", {name:"SOL Signal + Blink"}).waitFor();
    assert.equal(await bundle.locator("section").count(), 2);
    const message = "Show me the SOL price chart for 30d";
    await composer.fill(message);
    const free = await command("", () => composer.press("Enter"));
    await free.getByRole("tab",{name:"30d",selected:true}).waitFor();
    // A fact ask naming an unknown token is a name search. Keyless, nothing is searched: a stub with
    // no candidates and no invented token, plus the labelled saved-sample button.
    await composer.fill("who holds popcat");
    await composer.press("Enter");
    // The stub has no card section, so wait for its text, then for the composer to be free again.
    await feed.getByText("Not searched: live CoinGecko data is unavailable", { exact: false }).last().waitFor();
    await button(page, "Send").waitFor();
    const searched = feed.locator("article").last();
    await searched.getByText("Not searched: live CoinGecko data is unavailable", { exact: false }).waitFor();
    await searched.getByText("Live token search is unavailable", { exact: false }).waitFor();
    await button(searched, "Open the saved WIF sample instead").waitFor();
    assert.equal(await searched.getByText("Name search", { exact: true }).count(), 0);
    assert.equal(await searched.getByRole("button", { name: /^Inspect / }).count(), 0);
    assert.doesNotMatch(await searched.innerText(), /POPCAT \/ SOL|Liquidity|Mint [1-9A-HJ-NP-Za-km-z]{6}…/);
    await room("whale-tape");
    assert.equal(await feed.locator("article").count(),0);
    await room("solana-trenches");
    await feed.getByText(message,{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
    await ctx.clearPermissions();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {configurable: true, value: {
        writeText: () => Promise.reject(new Error("Permission denied")),
      }});
    });
    const featured = feed.locator("section").first();
    await button(featured, "Copy Blink URL").click();
    const manual = await featured.getByLabel("Copy manually").inputValue();
    assert.equal(new URL(manual).origin, new URL(baseURL).origin);
    assert.deepEqual(errors,[]);
    await ctx.close();
    console.log(`PASS chat, six rooms and card controls at ${width}px`);
  }
} catch (error) {
  await captureQaFailure("chat");
  throw error;
} finally {
  await browser.close();
}
