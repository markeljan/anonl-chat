async function mcp(base, name, args) {
  const response = await fetch(base + "/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!response.ok) throw new Error(name + " returned " + response.status);
  return JSON.parse((await response.json()).result.content[0].text);
}

// The film asks for a token by name. The card and this MCP call share the same search,
// so the captions can say what the card shows: how many mints share the name, and
// whether one is marked for huge stated liquidity with little trading.
export const SEARCH_QUESTION = "who holds popcat";
// A free-text chart question: the server answers it itself, without the model.
export const CHART_QUESTION = "why is sol moving today";
async function pickSearchCandidate(base) {
  const search = await mcp(base, "anonl_token_dossier", { query: "popcat" });
  if (search.dataFreshness !== "live" || search.found !== false || !(search.candidates?.length > 1)) {
    throw new Error("The popcat name search is not a live list of several candidates");
  }
  return { mint: search.candidates[0].mint, count: search.candidates.length, unbacked: search.candidates.some(c => c.liquidityUnbacked) };
}

// The log exactly as the chat route sends it to the /scout card (a slash command, never a
// model call). On the hosted app the MCP route and the chat route can run in separate
// instances with separate 60s caches, so the caption is written from the card's own source.
async function chatScoutLog(base) {
  const response = await fetch(base + "/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "demo-caption", messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "/scout" }] }] }),
  });
  if (!response.ok) throw new Error("/scout returned " + response.status);
  for (const line of (await response.text()).split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const event = JSON.parse(line.slice(6));
    if (event.type === "data-scout-log") return event.data;
  }
  throw new Error("The /scout reply carried no scout log");
}

// The caption describes the result the card will show (the shots below check the card
// against it). It never claims findings the run did not produce.
async function scoutCaption(base) {
  const log = await chatScoutLog(base);
  if (log.dataFreshness !== "live") throw new Error("The scout log is not live: " + log.dataFreshness);
  const checked = (log.outcomes?.rows ?? []).filter(row => row.status !== "awaiting_check").length;
  const outcomes = checked > 0
    ? `Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check.`
    : `Then vs now follows each pool the scout logged as new; none has been re-checked yet on this server.`;
  if (log.status === "baseline") {
    return { status: log.status, outcomes, checked, scorecard: scorecardCaption(log), caption: `/scout log: the scout's first live look on this server, watching ${log.watched.length} pools. No findings yet.` };
  }
  if (log.events.length === 0) {
    return { status: log.status, outcomes, checked, scorecard: scorecardCaption(log), caption: `/scout log: ${log.scansCompared} live scans compared, no new pools, flag changes or big moves yet.` };
  }
  return { status: log.status, outcomes, checked, scorecard: scorecardCaption(log), scansCompared: log.scansCompared,
    caption: `The /scout log chip opens the scout log: what changed across ${log.scansCompared} live scans, with app-computed flags.` };
}

// The scorecard caption follows the same cached log the card shows, and names the
// "counts only" wording only when a group on the card is a small sample.
function scorecardCaption(log) {
  const card = log.scorecard;
  if (!card || card.state !== "observed") {
    return { observed: false, rechecked: 0, caption: "Scorecard: no followed pools on this server yet, so it shows no numbers." };
  }
  const small = [...card.byFlags, ...card.byGtScore].some(b => b.smallSample && b.followed > 0);
  const lead = `Scorecard: ${card.followed} pools followed, ${card.rechecked} re-checked, grouped by flags at first sight`;
  return { observed: true, followed: card.followed, rechecked: card.rechecked, small, caption: small ? `${lead}; small groups show counts only.` : `${lead}.` };
}

// Each action leaves the real UI in the state its caption describes. The recorder
// owns timing and transitions, so the same interactions can run without dwell.
export async function playStory(page, base, shot) {
  const feed = page.getByRole("region", { name: "Chat messages" });
  const composer = page.getByRole("textbox", { name: /slash command/ });
  const actions = page.getByRole("navigation", { name: "Quick actions" });
  const board = page.getByRole("region", { name: "Board and terminal console" });
  const term = board.locator(".wterm");

  async function frame(element, block = "center") {
    await element.waitFor({ state: "visible" });
    await element.evaluate((node, block) => {
      const transcript = node.closest('[role="region"][aria-label="Chat messages"]');
      if (transcript) {
        const target = node.getBoundingClientRect();
        const viewport = transcript.getBoundingClientRect();
        const inset = block === "start" ? 8 : (viewport.height - target.height) / 2;
        transcript.scrollBy({ top: target.top - viewport.top - inset, behavior: "instant" });
      } else {
        node.scrollIntoView({ block, inline: "nearest", behavior: "instant" });
      }
    }, block);
  }

  async function enterRoom(slug) {
    await page.getByRole("button", { name: new RegExp("#" + slug) }).click();
    await feed.getByText("*** You are in #" + slug + ".", { exact: false }).waitFor();
  }

  async function newCard(send) {
    const before = await feed.locator("article").count();
    await send();
    const card = feed.locator("article").nth(before + 1).locator("section").first();
    await card.waitFor();
    await page.getByRole("button", { name: "Send", exact: true }).waitFor();
    return card;
  }

  const chip = name => newCard(() => page.getByRole("button", { name, exact: true }).click());
  const boardPanel = name => board.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) }).last();

  let rwa;
  let scan;
  let auditHighlight;

  await shot({
    id: "first-screen", seconds: 7, data: "firstScreen",
    caption: "The first screen: a sample swap card with a live Jupiter quote, and the scout's last stored scan above the input.",
  }, async () => {
    await page.goto(base, { waitUntil: "domcontentloaded" });
    const teaser = page.getByTestId("scout-teaser");
    await teaser.waitFor();
    if (await teaser.getAttribute("data-source") === "saved_sample") throw new Error("The scout strip shows the saved sample");
    await teaser.getByTestId("scout-teaser-time").getByText(/UTC/).waitFor();
    const source = feed.getByTestId("blink-quote-source").first();
    await source.getByText(/^Live Jupiter quote/).waitFor({ timeout: 8000 });
  });

  await shot({
    id: "scan", seconds: 7, data: "live",
    caption: "/scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data.",
  }, async () => {
    await enterRoom("solana-trenches");
    scan = await chip("/scan pools");
    // The caption says live, so the card must say so too.
    await scan.getByText("Live", { exact: true }).waitFor();
    if (await scan.getByText(/Saved sample/).count()) throw new Error("The scan fell back to a saved sample");
    await scan.getByText(/of 6 flags/).first().waitFor();
    await frame(scan.getByRole("heading", { name: "Newest Solana pools" }), "start");
  });

  await shot({
    id: "scan-flags", seconds: 5, data: "live",
    caption: "Each row counts six app-computed red flags: a checklist, not advice.",
  }, async () => {
    await scan.getByText(/Not investment advice\./).waitFor();
    await frame(scan.getByText(/Not investment advice\./));
  });

  // The long tail: Inspect on a scan row opens that mint's dossier. A mint outside the app's
  // swap catalog gets the "Preview a quote" control, so the film takes the first row that has it.
  let dossier;
  let preview;
  await shot({
    id: "dossier", seconds: 8, data: "live",
    caption: "Inspect on a scan row opens the live CoinGecko dossier for that exact mint.",
  }, async () => {
    const inspects = scan.getByRole("button", { name: /^Inspect .* token dossier$/ });
    const rows = Math.min(await inspects.count(), 3);
    for (let row = 0; row < rows && !preview; row += 1) {
      const card = await newCard(() => inspects.nth(row).click());
      const section = card.getByRole("region", { name: "Jupiter quote preview" });
      const live = await card.getByText("Live", { exact: true }).count() > 0 && !await card.getByText(/Saved sample|Partly live/).count();
      if (live && await section.count()) { dossier = card; preview = section; }
    }
    if (!preview) throw new Error("No scan row opened a live dossier with the quote preview control");
    await dossier.getByRole("region", { name: "Red flags" }).waitFor();
    // Keep the card's header (symbol, mint, Live) in frame.
    await frame(dossier, "start");
  });

  await shot({
    id: "dossier-flags", seconds: 6, data: "live",
    caption: "The dossier's red-flag count is app-computed from CoinGecko onchain fields, then its recent trades.",
  }, async () => {
    const flags = dossier.getByRole("region", { name: "Red flags" });
    await flags.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
    await dossier.getByRole("region", { name: "Recent trades" }).waitFor();
    await frame(flags, "start");
  });

  // One Jupiter quote call. The control is a preview: the card has nothing to buy or sign.
  await shot({
    id: "quote-preview", seconds: 9, data: "jupiter",
    caption: "Preview a quote: for 0.1 SOL of this unlisted mint, Jupiter's expected and minimum output, price impact and venue.",
  }, async () => {
    await frame(preview);
    await page.waitForTimeout(1200);
    await preview.getByRole("button", { name: "Preview a quote", exact: true }).click();
    await preview.getByText("Expected output for 0.1 SOL", { exact: true }).waitFor();
    await preview.getByText(/^Minimum after .*% slippage$/).waitFor();
    await preview.getByText("Price impact", { exact: true }).waitFor();
    await preview.getByText("Route venues", { exact: true }).waitFor();
    if (await preview.getByText("Unavailable", { exact: true }).count()) throw new Error("The quote is missing a figure the caption names");
    await preview.getByText("Live quote from Jupiter · not CoinGecko data", { exact: true }).waitFor();
    await frame(preview);
  });

  await shot({
    id: "quote-preview-only", seconds: 6, data: "jupiter",
    caption: "Preview only: no transaction is built and no fee is charged. The quote is Jupiter's, not CoinGecko data.",
  }, async () => {
    await preview.getByText(/^Preview only\. AnOnL\.fun builds no transaction for unlisted mints/).waitFor();
    if (await dossier.getByRole("button", { name: /buy|sign|swap|blink/i }).count()) throw new Error("The dossier shows a buy, sign or swap control");
    await frame(preview);
  });

  const scout = await scoutCaption(base);
  let log;
  await shot({
    id: "scout", seconds: 7, data: "live", caption: scout.caption,
  }, async () => {
    log = await chip("/scout log");
    await log.getByText("Live", { exact: true }).first().waitFor();
    // When the caption states a scan count, the card must state the same one.
    if (scout.scansCompared !== undefined && !await log.getByText(`${scout.scansCompared} ${scout.scansCompared === 1 ? "scan" : "scans"} compared`, { exact: false }).count()) {
      throw new Error("The scan count on the card differs from the caption");
    }
    await frame(log.getByRole("heading", { name: /Scout log/ }), "start");
  });

  await shot({
    id: "scout-outcomes", seconds: 9, data: "live", caption: scout.outcomes,
  }, async () => {
    const outcomes = log.getByTestId("scout-outcomes");
    await outcomes.waitFor();
    // The caption follows the MCP log; the card must show the same checked rows.
    const checked = await outcomes.locator('[data-testid="scout-outcome-row"]:not([data-status="awaiting_check"])').count();
    if ((checked > 0) !== (scout.checked > 0)) throw new Error("Then vs now on the card differs from the scout log");
    await frame(outcomes, "start");
    // Pools logged during this session wait for the next tick ("Not re-checked yet") and sort
    // first, so after the heading and summary, scroll to the first then → now row.
    const rows = outcomes.getByTestId("scout-outcome-row");
    const statuses = await rows.evaluateAll(nodes => nodes.map(node => node.dataset.status));
    const firstChecked = statuses.findIndex(status => status !== "awaiting_check");
    if (firstChecked > 1) {
      await page.waitForTimeout(4000);
      await frame(rows.nth(firstChecked), "start");
    }
  });

  await shot({
    id: "scout-scorecard", seconds: 9, data: "live", caption: scout.scorecard.caption,
  }, async () => {
    const card = log.getByTestId("scout-scorecard");
    await card.waitFor();
    const state = await card.getAttribute("data-state");
    if ((state === "observed") !== scout.scorecard.observed) {
      throw new Error("The scorecard on the card differs from the scout log: " + state);
    }
    if (state === "observed") {
      const counts = new RegExp(`^${scout.scorecard.followed} followed · ${scout.scorecard.rechecked} re-checked · window`);
      if (!await card.getByText(counts).count()) throw new Error("The scorecard's counts differ from the caption");
      const small = await card.getByText("small sample: counts only", { exact: true }).count();
      if ((small > 0) !== Boolean(scout.scorecard.small)) throw new Error("Counts-only wording differs from the caption");
    }
    await frame(card, "start");
  });


  // A free-text chart question. The server answers it at once from the chart's own data (the
  // recorder checks the reply's source is "deterministic", so no model wrote it).
  let read;
  let chart;
  await shot({
    id: "chart-question", seconds: 8, data: "live",
    caption: `Ask in plain words: “${CHART_QUESTION}” gets a short read computed from the CoinGecko chart, at once.`,
  }, async () => {
    await composer.click();
    await composer.pressSequentially(CHART_QUESTION, { delay: 70 });
    const before = await feed.locator("article").count();
    const sent = performance.now();
    chart = await newCard(() => composer.press("Enter"));
    const waited = performance.now() - sent;
    if (waited > 4000) throw new Error("The chart question took " + (waited / 1000).toFixed(1) + " s");
    await feed.locator("article").nth(before).getByText(CHART_QUESTION, { exact: false }).waitFor();
    read = feed.locator("article").nth(before + 1);
    await read.getByText(/Why it moved is not in this data/).waitFor();
    await read.getByText(/App-computed — not a CoinGecko field\./).first().waitFor();
    await chart.getByText("Live", { exact: true }).first().waitFor();
    // The typed question stays in frame above the reply.
    await frame(feed.locator("article").nth(before), "start");
  });

  await shot({
    id: "chart-headlines", seconds: 7, data: "live",
    caption: "It names no cause the data cannot show: CoinGecko headlines on their own lines as context, then the live chart.",
  }, async () => {
    await read.getByText(/Recent CoinGecko headlines for this coin \(context, not the cause\)/).waitFor();
    await chart.getByText(/Data by CoinGecko API|Powered by CoinGecko API/).first().waitFor();
    // End with the headlines and the app-computed line above the top of the chart card.
    await chart.evaluate(node => {
      const transcript = node.closest('[role="region"][aria-label="Chat messages"]');
      const viewport = transcript.getBoundingClientRect();
      transcript.scrollBy({ top: node.getBoundingClientRect().top - viewport.bottom + 110, behavior: "instant" });
    });
  });

  // Ask for a token by name. Names are not identities, so the reply is a list of
  // candidates by mint, never a guessed dossier.
  const candidate = await pickSearchCandidate(base);
  let search;
  await shot({
    id: "token-search", seconds: 8, data: "live",
    caption: `Ask by name: “${SEARCH_QUESTION}” lists ${candidate.count} Solana tokens that use the name, each by its mint.`,
  }, async () => {
    await composer.click();
    await composer.pressSequentially(SEARCH_QUESTION, { delay: 70 });
    const question = feed.locator("article").nth(await feed.locator("article").count());
    search = await newCard(() => composer.press("Enter"));
    await question.getByText(SEARCH_QUESTION, { exact: false }).waitFor();
    await search.getByText("Live", { exact: true }).first().waitFor();
    await search.getByText(/^Names and tickers are not unique/).waitFor();
    if (await search.getByRole("listitem").count() !== candidate.count) throw new Error("The search card's candidates differ from the caption");
    const inspect = search.getByRole("button", { name: /^Inspect .* token dossier$/ }).first();
    if (!(await inspect.getAttribute("aria-label")).includes(candidate.mint)) throw new Error("The first candidate differs from the checked mint");
    // The question was typed in view; end on the card's identity note and first candidates.
    await frame(search, "start");
  });

  await shot({
    id: "token-search-identity", seconds: 6, data: "live",
    caption: candidate.unbacked
      ? "Names are not identities: the agent never guesses a mint, and marks a copy with huge liquidity but little trading."
      : "Names are not identities: the agent never guesses a mint, it lists every copy and lets you pick one.",
  }, async () => {
    const unbacked = search.getByText(/^States over \$10M liquidity but traded under 1% of it in 24h/);
    if ((await unbacked.count() > 0) !== candidate.unbacked) throw new Error("The low-trading mark differs from the caption");
    await search.getByText(/App-computed — not a CoinGecko field\./).first().waitFor();
    await search.getByText(/Data by CoinGecko API|Powered by CoinGecko API/).first().waitFor();
    await frame(candidate.unbacked ? unbacked.first() : search.getByText(/Data by CoinGecko API|Powered by CoinGecko API/).first());
  });

  await shot({
    id: "rwa-live", seconds: 6, data: "live",
    caption: "#rwa-stocks opens on Circle (CRCL) with live CoinGecko figures, not the saved sample.",
  }, async () => {
    await enterRoom("rwa-stocks");
    const label = feed.getByTestId("seeded-card-label");
    await label.getByText("Seeded room card · live CoinGecko data", { exact: true }).waitFor({ timeout: 12_000 });
    rwa = feed.locator("section").filter({ has: page.getByRole("heading", { name: /CRCL/ }) }).first();
    await rwa.waitFor();
    if (await rwa.getByText(/saved sample|partly saved/i).count()) throw new Error("The seeded Circle card is not live");
    await frame(label, "start");
  });

  await shot({
    id: "rwa-issuers", seconds: 5, data: "live",
    caption: "Circle’s issuer breakdown flags the versions available on Solana.",
  }, async () => {
    const issuers = rwa.getByRole("region", { name: /Top tokenized CRCL issuers/ });
    await issuers.getByText("Solana", { exact: true }).first().waitFor();
    await frame(issuers);
  });

  await shot({
    id: "rwa-sessions", seconds: 6, data: "live",
    caption: "AnOnL computes the NYSE and off-hours split from CoinGecko history.",
  }, async () => {
    await rwa.getByText("NYSE Session Return Split", { exact: true }).waitFor();
    await rwa.getByText("App-computed — not a CoinGecko field.", { exact: true }).first().waitFor();
    await frame(rwa.getByText("NYSE Session Return Split", { exact: true }), "start");
  });

  await shot({
    id: "rwa-tape", seconds: 7, data: "live",
    caption: "A live tape of Solana trades in the top Circle issuer token, latest first, polled every 5 s.",
  }, async () => {
    const tape = rwa.getByText(/^Live Solana tape/);
    await tape.waitFor();
    await rwa.getByText(/5s poll/).waitFor();
    await frame(tape, "start");
    // Hold the shot until a tape poll actually comes back while it is in frame.
    await page.waitForResponse(response => /\/api\/cg-live\/rwa\/[^/]+\/trades/.test(response.url()) && response.ok(),
      { timeout: 8000 });
  });

  await shot({
    id: "board", seconds: 6, data: "sample",
    caption: "The free guest Board opens to sample threads and their review status.",
  }, async () => {
    await page.getByRole("button", { name: /Board \+ Terminal/ }).click();
    await board.getByText("Read-only sample · free", { exact: true }).waitFor();
    await board.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await frame(boardPanel("Agent Threads").getByText(/Two issuer tokens share a ticker/));
    await term.getByText(/AnOnL guest terminal/).first().waitFor();
  });

  await shot({
    id: "board-audit", seconds: 5, data: "sample",
    caption: "The sample review queue flags a comparison with mismatched time windows.",
  }, async () => {
    const queue = boardPanel("Raw Bin Queue");
    const failedReview = queue.getByRole("listitem").filter({ hasText: "Pool volume comparison" });
    await failedReview.getByText("fail", { exact: true }).waitFor();
    await frame(failedReview);
    // Keep the inspected row easy to follow in the recording at playback size.
    await failedReview.evaluate(node => { node.dataset.demoReview = "selected"; });
    auditHighlight = await page.addStyleTag({ content:
      '[data-demo-review="selected"] { outline: 2px solid #e2af66; outline-offset: -2px; }',
    });
  });

  // The guest terminal is the Board's own read-only shell: every command prints saved
  // sample lines, so the shot keeps the sample tag. Up arrow recalls the last command.
  await shot({
    id: "board-terminal", seconds: 8, data: "sample",
    caption: "The guest terminal: help, then streams prints sample telemetry, then Up arrow recalls the last command.",
  }, async () => {
    await auditHighlight.evaluate(style => style.remove());
    await board.locator("[data-demo-review]").evaluate(node => { delete node.dataset.demoReview; });
    await frame(term);
    await term.click();
    await page.keyboard.type("help", { delay: 90 });
    await page.keyboard.press("Enter");
    await term.getByText("Guest terminal · read-only saved sample", { exact: false }).last().waitFor();
    await page.waitForTimeout(500);
    await page.keyboard.type("streams", { delay: 90 });
    await page.keyboard.press("Enter");
    await term.getByText("Board telemetry · saved sample", { exact: false }).last().waitFor();
    await page.waitForTimeout(500);
    await page.keyboard.press("ArrowUp");
    // The recalled command sits on the prompt, unsent.
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll(".wterm")].flatMap(node => node.innerText.split("\n")).map(row => row.trimEnd()).filter(Boolean);
      return rows.at(-1) === "guest@board:~$ streams";
    }, null, { timeout: 4000 });
  });

  await shot({
    id: "launchpad", seconds: 5, data: "static",
    caption: "The $ANONL Token-2022 mint has no liquidity pool or swap route.",
  }, async () => {
    await page.getByRole("button", { name: /AOL Chatroom/ }).click();
    await actions.getByRole("button", { name: /Launchpad/ }).click();
    const dialog = page.getByRole("dialog");
    await frame(dialog.getByRole("note").filter({ hasText: "$ANONL has no liquidity pool yet" }));
  });
}
