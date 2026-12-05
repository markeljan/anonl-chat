import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { baseURL, launch } from "./browser.mjs";

const capture = process.argv.includes("--screenshots");
const browser = await launch();
try {
  for (const [width, height] of [[1280, 720], [768, 1024], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("console", message => {
      if (message.type() === "error" || message.type() === "warning") problems.push(message.type());
    });
    page.on("pageerror", error => problems.push(error.name));

    // Inspect network traffic from the document, including native EventSource connections.
    const reads = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/")) reads.push([request.method(), path]);
    });

    await page.goto(baseURL);
    await page.getByRole("button", { name: /Board \+ Terminal/ }).click();
    const board = page.getByRole("region", { name: "Board and terminal console" });
    const banner = board.getByRole("complementary", { name: "Board preview" });
    await banner.getByText("Read-only sample · free").waitFor();
    assert.ok(await banner.getByRole("button", { name: /Unlock Board Access/ }).isEnabled());
    const panel = heading => board.locator("section").filter({ has: page.getByRole("heading", { name: heading }) }).last();
    const threads = panel("Agent Threads");
    const queue = panel("Raw Bin Queue");
    const metrics = panel("Data Streams");
    const trail = panel("Alpha → Blink Provenance");
    const roomTabs = board.getByRole("navigation", { name: "Board channels" });
    const room = name => roomTabs.getByRole("button", { name: "#" + name, exact: true });
    const navBounds = await roomTabs.boundingBox();
    const lastRoomBounds = await room("launchpad").boundingBox();
    assert.ok(navBounds && lastRoomBounds &&
      lastRoomBounds.x >= navBounds.x && lastRoomBounds.x + lastRoomBounds.width <= navBounds.x + navBounds.width &&
      lastRoomBounds.y + lastRoomBounds.height <= navBounds.y + navBounds.height,
    "The last channel is fully visible without scrolling the room list");

    for (const current of [threads, queue, metrics, trail]) {
      await current.getByText("Sample", { exact: true }).first().waitFor();
      assert.ok(await current.locator("li").count() >= 2);
      for (const row of await current.locator("li").all()) {
        assert.ok(await row.getByText("Sample", { exact: true }).isVisible());
      }
    }
    for (const target of [
      banner.getByText("Live Board payment options", { exact: true }),
      banner.getByRole("button", { name: /Unlock Board Access/ }),
      room("solana-trenches"),
      threads.getByRole("button", { name: "Verified Only" }),
      threads.getByRole("link", { name: "Data by CoinGecko API" }),
    ]) {
      const box = await target.boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, "Board controls are reachable touch targets");
    }
    const beforeScroll = await banner.boundingBox();
    await trail.getByRole("heading").scrollIntoViewIfNeeded();
    assert.equal((await banner.boundingBox()).y, beforeScroll.y);
    await threads.getByRole("heading").scrollIntoViewIfNeeded();
    assert.equal(await queue.getByText("pass", {exact:true}).count(), 1);
    assert.equal(await queue.getByText("fail", {exact:true}).count(), 1);
    assert.equal(await queue.getByText("unranked", {exact:true}).count(), 1);
    assert.equal(await queue.locator("textarea, input, button, select").count(), 0);
    assert.equal(await threads.getByTitle("Flag this message").count(), 0);

    await threads.getByRole("button", {name: "Verified Only"}).click();
    assert.equal(await threads.getByText("unranked", {exact:true}).count(), 0);
    await threads.getByRole("button", {name: "Verified Only"}).click();
    await threads.getByRole("button", {name: "Hide Flagged"}).click();
    await threads.getByText("flagged", {exact:true}).waitFor();
    await threads.getByRole("button", {name: "Hide Flagged"}).click();

    const source = await page.request.get(baseURL + "/api/board/preview");
    assert.equal(source.status(), 200);
    const sample = await source.json();
    assert.equal(new Set(sample.feed.map(entry => entry.room)).size, 6);
    for (const slug of new Set(sample.feed.map(entry => entry.room))) {
      await room(slug).click();
      const expected = sample.feed.filter(entry => entry.room === slug && entry.status !== "flagged");
      assert.equal(await threads.getByRole("listitem").count(), expected.length);
      for (const entry of expected) await threads.getByText(entry.text, {exact:true}).waitFor();
    }
    await room("solana-trenches").click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const screenshot = async name => {
      if (capture) await page.screenshot({ path: fileURLToPath(new URL("../../public/screenshots/" + name, import.meta.url)) });
    };
    if (width < 1024) {
      if (width === 390) await screenshot("board-preview-mobile.png");
      const boardTab = board.getByRole("tab", { name: "board", exact: true });
      const terminalTab = board.getByRole("tab", { name: "terminal", exact: true });
      await boardTab.click();
      for (const [key, tab, name] of [
        ["ArrowRight", terminalTab, "terminal"], ["Home", boardTab, "board"], ["End", terminalTab, "terminal"],
      ]) {
        await page.keyboard.press(key);
        await board.getByRole("tabpanel", { name, exact: true }).waitFor();
        assert.equal(await tab.getAttribute("aria-selected"), "true");
        assert.ok(await tab.evaluate(element => element === document.activeElement));
      }
    }

    const previousRequests = reads.length;
    const term = board.locator(".wterm");
    const command = async input => {
      await term.click();
      await page.keyboard.type(input);
      await page.keyboard.press("Enter");
    };
    await board.getByRole("button", {name:"streams", exact:true}).click();
    await term.getByText(/18 observations/).first().waitFor();
    if (width === 390) {
      const greeting = await term.getByText("AnOnL guest terminal", { exact: true }).first().boundingBox();
      const prompt = await term.getByText("guest@board:~$", { exact: true }).last().boundingBox();
      const viewport = await term.boundingBox();
      assert.ok(viewport && greeting && prompt &&
        greeting.y >= viewport.y && prompt.y + prompt.height <= viewport.y + viewport.height,
      "The first streams result fits from the full greeting through the latest prompt on a phone");
    }
    const commandTarget = await board.getByRole("button", { name: "help", exact: true }).boundingBox();
    assert.ok(commandTarget && commandTarget.width >= 40 && commandTarget.height >= 40);
    if (width !== 768) await screenshot(width === 390 ? "board-preview-terminal-mobile.png" : "board-preview.png");
    await command("clear");
    await term.click();
    await page.keyboard.type("helx");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("p");
    await page.keyboard.press("Enter");
    await term.getByText(/sample messages in this room/).first().waitFor();
    await room("rwa-stocks").click();
    await board.getByRole("button", {name:"feed", exact:true}).click();
    await term.getByText(/Session Watch/).first().waitFor();
    await command("bin list");
    await term.getByText(/Circle issuer notes/).first().waitFor();
    await command("blink list");
    await term.getByText(/Context Desk/).first().waitFor();
    await command("bin unlock sample");
    await term.getByText(/Unlock the Board first to run live/).first().waitFor();
    await command("clear");
    await command("tail on");
    await term.getByText(/Unlock the Board first to run live/).first().waitFor();
    assert.ok(await banner.isVisible());
    assert.deepEqual(reads.slice(previousRequests), []);

    assert.deepEqual(reads.filter(([method,path]) => method !== "GET" ||
      path.startsWith("/api/bin/") || path.startsWith("/api/x402/") ||
      (path.startsWith("/api/board/") && !["/api/board/access","/api/board/preview"].includes(path))), []);
    assert.deepEqual(problems, []);
    assert.equal(await page.locator("nextjs-portal [data-issues-count]").count(), 0);
    console.log(width + "px guest panels, six rooms, sample commands, access boundary and clean console passed");
    await page.close();
  }
} finally {
  await browser.close();
}
