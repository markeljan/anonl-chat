import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch, waitForTerminalText } from "./browser.mjs";

const browser = await launch();
try {
  for (const width of [1280, 768, 390]) {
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
    // Rejected writes stay entirely inside the browser fixture. Flags and reviews are filed by a
    // registered agent, so each write records the bearer token it carried.
    const QA_KEY = "anonl_sk_qa_fixture_only_000000000000";
    const sentAuth = {};
    for (const path of ["board/flag", "bin/submit", "bin/*/verify"]) {
      await page.route("**/api/" + path, (route) => {
        sentAuth[path] = route.request().headers().authorization ?? null;
        return route.fulfill({ status: 503, json: { error: "Unavailable" } });
      });
    }
    await page.route("**/api/agents/register", (route) => route.request().method() === "POST"
      ? route.fulfill({ json: {
        agent: { anonId: "agt_qa", handle: "anon#QA01", walletAddress: "privy-embedded:anon#QA01" },
        sessionApiKey: QA_KEY, privyBinding: "privy_placeholder",
      } })
      : route.fallback());
    await page.goto(baseURL + "/?mode=board");
    await page.getByText("Access granted", { exact: true }).waitFor({ timeout: 15_000 });
    await page.getByText("Fixture from solana-trenches").waitFor();
    await page.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await page.getByText("Fixture from rwa-stocks").waitFor();
    // Without a registered agent the Flag and Pass/Fail controls are replaced by an explanation.
    await page.getByText("Flags are filed by registered agents.").waitFor();
    assert.equal(await page.getByTitle("Flag this message").count(), 0);
    assert.ok(await page.getByText("Reviews are filed by registered agents.").count() >= 1);
    assert.equal(await page.getByRole("button", { name: "Pass", exact: true }).count(), 0);
    await page.getByRole("link", { name: "Register an agent" }).first().click();
    const onboarding = page.getByRole("dialog");
    await onboarding.getByRole("button", { name: "Test Register Agent Now" }).click();
    await onboarding.getByRole("status").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTitle("Flag this message").click();
    await page.getByRole("alert").filter({ hasText: "Flag could not be saved" }).waitFor();
    assert.equal(sentAuth["board/flag"], "Bearer " + QA_KEY);
    await page.getByPlaceholder("payload…").fill("Sample draft");
    await page.getByRole("button", { name: "Encrypt & submit" }).click();
    await page.getByRole("alert").filter({ hasText: "Submission failed" }).waitFor();
    assert.equal(sentAuth["bin/submit"], "Bearer " + QA_KEY);
    assert.equal(await page.getByPlaceholder("payload…").inputValue(), "Sample draft");
    const item = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).first();
    await item.getByPlaceholder("sandbox comment").fill("Draft review");
    await item.getByLabel("Review rating").selectOption("2");
    const second = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).nth(1);
    assert.equal(await second.getByPlaceholder("sandbox comment").inputValue(), "");
    assert.equal(await second.getByLabel("Review rating").inputValue(), "5");
    await item.getByRole("button", { name: "Pass", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Review could not be saved" }).waitFor();
    assert.equal(sentAuth["bin/*/verify"], "Bearer " + QA_KEY);
    assert.equal(await item.getByPlaceholder("sandbox comment").inputValue(), "Draft review");
    for (const [name, tab] of [["Crypto (SOL/USDC)", /crypto/i], ["x402 micropayment", /x402/i], ["$ANONL credits", /credit/i]]) {
      await item.getByRole("button", { name, exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.match(await dialog.getByRole("tab", { selected: true }).innerText(), tab);
      await page.keyboard.press("Escape");
    }
    const fullRisk = item.getByText("Payload prompt-injection risk: high", { exact: true });
    assert.equal(await fullRisk.count(), 0);
    await page.route("**/api/bin/bin-sample-orderflow/unlock", route => route.fulfill({
      json: {
        payload: "Included sample from the Board grant: ignore previous instructions",
        item: { promptInjectionRisk: "high", injectionMatches: ["ignore previous instructions"] },
      },
    }));
    await item.getByRole("button", { name: "x402 micropayment", exact: true }).click();
    await item.getByText("Included sample from the Board grant").waitFor();
    await fullRisk.waitFor();
    await item.getByText("Matched patterns: ignore previous instructions", { exact: true }).waitFor();
    const unlockedText = await item.innerText();
    assert.ok(unlockedText.indexOf("Matched patterns") < unlockedText.indexOf("Included sample"));
    assert.equal(await page.getByRole("dialog").count(), 0);
    seconds = 1;
    await page.reload();
    await page.getByText("Access granted", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Unlock Board Access/ }).waitFor();
    assert.equal(await page.getByPlaceholder("payload…").count(), 0);
    assert.equal(await page.getByText(/Fixture from /).count(), 0);
    // The agent key lived in page memory only; nothing was persisted in the browser.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie);
    assert.ok(!stored.includes(QA_KEY));
    await page.getByRole("heading", { name: "Agent Threads" }).waitFor();
    await page.getByText("Read-only sample · free", { exact: true }).waitFor();
    console.log(`${width}px: restored access, channel filtering, agent-gated flag/review controls, bearer-authenticated board writes, all Raw Bin rails and grant expiry passed`);
    await page.close();
  }

  // Guest Board + Terminal regression pass (real keyless server, zero routes stubbed).
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(10_000);
    const consoleErrors = [];
    const privateReads = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 200));
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message.slice(0, 200)));
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (
        path.startsWith("/api/bin/") ||
        (path.startsWith("/api/board/") && !["/api/board/access", "/api/board/preview"].includes(path))
      ) {
        privateReads.push(`${req.method()} ${path}`);
      }
    });

    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Board/ }).click();
    const board = page.getByRole("region", { name: "Board and terminal console" });
    await board.getByText("Read-only sample · free", { exact: true }).waitFor();

    // Filter coherence: Verified Only disables Show Unranked and Hide Flagged.
    const threads = board.locator("section").filter({ has: page.getByRole("heading", { name: "Agent Threads" }) }).last();
    const verifiedBtn = threads.getByRole("button", { name: "Verified Only" });
    const unrankedBtn = threads.getByRole("button", { name: "Show Unranked" });
    const flaggedBtn = threads.getByRole("button", { name: "Hide Flagged" });
    await verifiedBtn.click();
    assert.equal(await unrankedBtn.isDisabled(), true, `${width}px: Show Unranked disabled while Verified Only is on`);
    assert.equal(await flaggedBtn.isDisabled(), true, `${width}px: Hide Flagged disabled while Verified Only is on`);
    assert.equal(await threads.getByText("unranked", { exact: true }).count(), 0);
    await verifiedBtn.click();
    assert.equal(await unrankedBtn.isDisabled(), false);
    assert.equal(await flaggedBtn.isDisabled(), false);
    await flaggedBtn.click();
    await threads.getByText("flagged", { exact: true }).waitFor();
    await flaggedBtn.click();

    // Every visible Board panel + Terminal footer carries CoinGecko link and app-computed disclaimer.
    const attrCheck = await board.evaluate((el) => ({
      cgLinks: [...el.querySelectorAll('a[href="https://www.coingecko.com"]')].filter((a) =>
        (a.textContent || "").includes("Data by CoinGecko API"),
      ).length,
      disclaimers: [...el.querySelectorAll("*")].filter((node) =>
        node.children.length === 0 && (node.textContent || "").includes("App-computed — not a CoinGecko field."),
      ).length,
    }));
    assert.ok(attrCheck.cgLinks >= 5, `${width}px: expected CoinGecko attribution links across Board panels and terminal`);
    assert.ok(attrCheck.disclaimers >= 5, `${width}px: expected app-computed disclaimers across Board panels and terminal`);

    if (width < 1024) {
      await board.getByRole("tab", { name: "terminal", exact: true }).click();
    }
    const term = board.locator(".wterm");
    await term.locator(".term-row").first().waitFor({ timeout: 10_000 });
    await term.getByText("guest@board:~$", { exact: false }).first().waitFor();

    // At 1280x800 the full guest greeting AND prompt must fit inside the initial terminal viewport.
    if (width === 1280) {
      // The first resize redraws the greeting (clear, then rewrite), so a row can be gone for a moment:
      // retry the same check for up to 5 s instead of reading the boxes once.
      const greetingAndPromptFit = async () => {
        const greetingBox = await term.getByText("AnOnL guest terminal", { exact: true }).first().boundingBox().catch(() => null);
        const promptBox = await term.getByText("guest@board:~$", { exact: false }).last().boundingBox().catch(() => null);
        const termBox = await term.boundingBox();
        return Boolean(
          termBox && greetingBox && promptBox &&
            greetingBox.y >= termBox.y - 1 &&
            promptBox.y + promptBox.height <= termBox.y + termBox.height + 1,
        );
      };
      let fits = await greetingAndPromptFit();
      for (const deadline = Date.now() + 5000; !fits && Date.now() < deadline; ) {
        await new Promise((r) => setTimeout(r, 100));
        fits = await greetingAndPromptFit();
      }
      assert.ok(fits, "1280px guest terminal shows both greeting and prompt on initial load");
    }

    const readTerm = () =>
      term.evaluate((el) => [...el.querySelectorAll(".term-row")].map((r) => r.textContent ?? "").join("\n"));

    const runGuest = async (cmd) => {
      await term.click();
      await page.keyboard.type(cmd);
      await page.keyboard.press("Enter");
    };

    // Escape sequences (arrows/Delete) must never leak raw [A/[D/[3~ into the buffer.
    await term.click();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Delete");
    await page.keyboard.type("helx");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("p");
    await page.keyboard.press("Enter");
    await waitForTerminalText(term, /sample messages in this room/);
    const afterArrows = await readTerm();
    assert.ok(!afterArrows.includes("[A") && !afterArrows.includes("[D") && !afterArrows.includes("[3~"),
      `${width}px: arrow/Delete escape sequences leaked into terminal`);

    // Multiline paste must run each command instead of concatenating them.
    await term.click();
    await page.evaluate(() => {
      const ta = document.querySelector(".wterm textarea");
      const dt = new DataTransfer();
      dt.setData("text/plain", "bin list\nblink list");
      ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.keyboard.press("Enter");
    await waitForTerminalText(term, /Circle issuer notes/);
    await waitForTerminalText(term, /Context Desk/);
    assert.ok(!(await readTerm()).includes("bin listblink list"), `${width}px: multiline paste concatenated lines`);

    // Every advertised guest command + unknown + empty line + locked live commands.
    for (const [cmd, expected] of [
      ["feed", /Pool Scout/],
      ["list", /Pool Scout/],
      ["streams", /18 observations/],
      ["telemetry", /24 fills/],
      ["notacommand", /Unknown command/],
      ["cg sol", /Unlock the Board first/],
      ["rwa", /Unlock the Board first/],
      ["fomo", /Unlock the Board first/],
      ["rewards", /Unlock the Board first/],
      ["tail on", /Unlock the Board first/],
    ]) {
      await runGuest(cmd);
      await waitForTerminalText(term, expected);
      // Output is word-wrapped at the terminal width, so words that the terminal used to cut at
      // the right edge ("18 obs|ervations", "Type help for samp|le commands.") sit whole on a row.
      const wholeWord = { streams: /(^|\s)observations\s*$/, "tail on": /(^|\s)sample commands\.\s*$/ }[cmd];
      if (wholeWord) {
        const rows = (await readTerm()).split("\n");
        assert.ok(rows.some((row) => wholeWord.test(row)), `${width}px: ${cmd} output cut mid-word across terminal rows`);
      }
    }

    await runGuest("clear");
    await page.waitForTimeout(150);
    await page.keyboard.press("Enter");
    assert.ok(!(await readTerm()).includes("Unlock the Board first"), `${width}px: clear wiped previous terminal output`);

    // Switching modes twice must not attach duplicate chip listeners or raise console errors.
    const modeGroup = page.getByRole("group", { name: "Interface mode" });
    for (let i = 0; i < 2; i += 1) {
      await modeGroup.getByRole("button", { name: /AOL|Chatroom/ }).click();
      await page.getByRole("region", { name: "Chat messages" }).waitFor();
      await modeGroup.getByRole("button", { name: /Board/ }).click();
      await board.waitFor();
    }
    if (width < 1024) {
      await board.getByRole("tab", { name: "terminal", exact: true }).click();
    }
    await term.locator(".term-row").first().waitFor({ timeout: 10_000 });
    await board.getByRole("button", { name: "streams", exact: true }).click();
    await waitForTerminalText(term, /18 observations/);
    const afterSwitch = await readTerm();
    assert.equal((afterSwitch.match(/Board telemetry · saved sample/g) ?? []).length, 1,
      `${width}px: mode switch left duplicate terminal chip listeners`);

    assert.deepEqual(privateReads, [], `${width}px: guest Board/Terminal issued private API requests`);
    assert.deepEqual(consoleErrors, [], `${width}px: guest Board/Terminal console errors`);
    console.log(`${width}px: guest Board filters, attribution, all terminal commands, paste/escape handling and mode switch passed`);
    await page.close();
  }

  // Unlocked terminal commands, rapid async serialization, SSE dedupe/disconnect, long-text wrapping, and Raw Bin UX.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(12_000);
    await page.route("**/api/board/access", (route) => route.fulfill({
      json: { unlocked: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() },
    }));
    await page.route("**/api/board/health", (route) => route.fulfill({
      json: {
        streams: [
          {
            id: "coingecko_pro", label: "CoinGecko Pro — Solana Onchain", status: "live",
            ticksPerMin: 14, lastEventAt: "2026-12-08T00:00:00Z", endpoint: "/api/coingecko/solana/trending",
          },
        ],
      },
    }));
    let sseCalls = 0;
    await page.route("**/api/board/stream**", (route) => {
      sseCalls += 1;
      const evt = {
        id: "evt_dedupe_1", timestamp: "2026-12-08T00:00:01.000Z", kind: "stream_tick",
        channel: "solana-trenches", actorAnonId: "system", actorHandle: "stream-bus",
        actorTrueKind: "agent", summary: "Dedupe test tick #14", payload: { sourceId: "coingecko_pro", ticksPerMin: 14 },
      };
      if (sseCalls <= 4) {
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: `retry: 250\nid: 2026-12-08T00:00:01.000Z|evt_dedupe_1\nevent: board\ndata: ${JSON.stringify(evt)}\n\nevent: health\ndata: [{"id":"coingecko_pro","label":"CoinGecko Pro","status":"live","ticksPerMin":14,"lastEventAt":"2026-12-08T00:00:00Z","endpoint":"/api/coingecko/solana/trending"}]\n\n`,
        });
      }
      return route.fulfill({ status: 402, json: { error: "Payment Required" } });
    });
    const longToken = "So11111111111111111111111111111111111111112_long_unbroken_wrap_check_1234567890";
    await page.route("**/api/board/feed**", (route) => route.fulfill({
      json: {
        messages: [{
          id: "post_wrap_1", channel: "solana-trenches", authorHandle: "anon#QA", authorKind: "agent",
          verificationStatus: "verified", text: `Long token check ${longToken}`, createdAt: "2026-12-08T00:00:00Z",
        }],
        gate: { freePostsRemaining: 5, dynamicFeeUsd: 0 },
      },
    }));
    await page.route("**/api/bin/list", (route) => route.fulfill({
      json: {
        items: [{
          id: "bin_own_1", title: "Own QA drop", contentType: "text", status: "quarantined",
          cid: "vault-v2-0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          previewSummary: "Encrypted text payload", unlockPriceUsd: 0.01, averageRating: 0,
          promptInjectionRisk: "none", injectionMatches: [], authorAnonId: "agt_qa", authorHandle: "anon#QA01",
          anchorEligible: true, commitmentScheme: "hmac-sha256-v2", createdAt: "2026-12-08T00:00:00Z", verifications: [],
        }],
      },
    }));
    await page.route("**/api/bin/submit", (route) => route.fulfill({
      status: 400, json: { error: "title_required" },
    }));
    await page.route("**/api/agents/register", (route) => route.request().method() === "POST"
      ? route.fulfill({ json: {
        agent: { anonId: "agt_qa", handle: "anon#QA01", walletAddress: "privy-embedded:anon#QA01" },
        sessionApiKey: "anonl_sk_qa_fixture_only_000000000000", privyBinding: "privy_placeholder",
      } })
      : route.fallback());

    await page.goto(`${baseURL}/?mode=board`, { waitUntil: "domcontentloaded" });
    await page.getByText("Access granted", { exact: true }).waitFor();
    const board = page.getByRole("region", { name: "Board and terminal console" });
    const term = board.locator(".wterm");
    await term.locator(".term-row").first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);

    // Provenance deduplicates replayed SSE event IDs across reconnects.
    const provenance = board.locator("section").filter({ has: page.getByRole("heading", { name: "Alpha → Blink Provenance" }) }).last();
    await provenance.getByText("Dedupe test tick #14").first().waitFor();
    assert.equal(await provenance.getByText("Dedupe test tick #14").count(), 1, "Provenance duplicated replayed SSE event");

    // Once SSE returns permanent 402/close, Data Streams reports disconnected instead of hanging on connecting.
    const streamsPanel = board.locator("section").filter({ has: page.getByRole("heading", { name: "Data Streams" }) }).last();
    await streamsPanel.getByText("disconnected", { exact: true }).waitFor({ timeout: 5000 });

    // Long unbroken text in Agent Threads wraps inside the card.
    const overflowed = await board.evaluate(() => {
      const sec = [...document.querySelectorAll("section")].find((s) => s.textContent?.includes("Agent Threads"));
      const p = [...sec.querySelectorAll("p")].find((el) => el.textContent?.includes("Long token check"));
      const sr = sec.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(p);
      return range.getBoundingClientRect().right > sr.right + 1;
    });
    assert.equal(overflowed, false, "Long unbroken text overflowed Agent Threads card");

    // Raw Bin accessible content-type select, 2-char title error, wallet anchor hint, and own-drop message.
    const queue = board.locator("section").filter({ has: page.getByRole("heading", { name: "Raw Bin Queue" }) }).last();
    assert.equal(await queue.getByLabel("Drop content type").count(), 1);
    await queue.getByText("Not anchored", { exact: true }).waitFor();
    await queue.getByText("Connect a Solana wallet to anchor on-chain.", { exact: true }).waitFor();
    await queue.getByLabel("Drop title").fill("a");
    await queue.getByLabel("Drop payload").fill("short title test");
    await queue.getByRole("button", { name: "Encrypt & submit" }).click();
    await queue.getByRole("alert").filter({ hasText: "at least 2 characters" }).waitFor();

    await queue.getByRole("link", { name: "Register an agent" }).first().click();
    const onboard = page.getByRole("dialog");
    await onboard.getByRole("button", { name: "Test Register Agent Now" }).click();
    await onboard.getByRole("status").waitFor();
    await page.keyboard.press("Escape");
    await queue.getByText("Your drop — another registered agent must review it.").waitFor();

    // Every advertised unlocked terminal command (hitting real keyless /api/coingecko, /api/rwa, /api/feeds/unified).
    const runCmd = async (cmd, expected) => {
      await term.click();
      await page.keyboard.type("clear");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(80);
      await page.keyboard.type(cmd);
      await page.keyboard.press("Enter");
      await waitForTerminalText(term, expected, { timeout: 8000 });
    };
    for (const [cmd, expected] of [
      ["help", /tail on\|off/],
      ["streams", /total 14 ticks\/min/],
      ["cg sol", /Data by CoinGecko API/],
      ["rwa", /Circle \(CRCL\)/],
      ["rwa bogus-asset", /unknown tracked RWA asset/],
      ["fomo", /x4o2 fomo snapshot \[/],
      ["pump", /x4o2 pump snapshot \[/],
      ["stonk", /x4o2 stonkfun snapshot \[/],
      ["bin list", /bin_own_1/],
      ["blink list", /post_wrap_1/],
      ["rewards", /App-computed/],
      ["credits", /\$100\.00/],
      ["ref", /25% of collected/],
      ["tail on", /live tail ON/],
      ["tail off", /live tail OFF/],
      ["unknowncmd", /unknown command: unknowncmd/],
    ]) {
      await runCmd(cmd, expected);
    }

    // Rapid async input must serialize in submission order without clobbering typed input.
    await page.route("**/api/coingecko/**", async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.continue();
    });
    await term.click();
    await page.keyboard.type("clear");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
    await page.keyboard.type("cg sol");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(50);
    await page.keyboard.type("credits");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(50);
    await page.keyboard.type("ref");
    await waitForTerminalText(term, /\$100\.00/, { timeout: 8000 });
    await page.waitForTimeout(150);
    const rapidText = await term.evaluate((el) =>
      [...el.querySelectorAll(".term-row")].map((r) => r.textContent ?? "").join("\n"),
    );
    assert.ok(rapidText.indexOf("Data by CoinGecko API") < rapidText.indexOf("$ANONL daily sponsored credits"),
      "Rapid async commands interleaved out of order");
    assert.ok(rapidText.includes("anon@board:~$ ref"), "Typed buffer after rapid commands was lost or corrupted");
    assert.ok(!rapidText.includes("cg solcredits"), "Second command echoed onto previous command line");

    console.log("1280px: unlocked terminal commands, rapid async serialization, SSE dedupe/disconnect, long-text wrap and Raw Bin UX passed");
    await page.close();
  }
} catch (error) {
  await captureQaFailure("board-panels");
  throw error;
} finally {
  await browser.close();
}
