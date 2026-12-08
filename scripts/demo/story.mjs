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
// whether one is marked for huge stated liquidity with little trading. The first
// candidate (the one the film inspects) must have a live dossier with candles, holders
// and traders, and deployer links, because the next three captions describe them.
export const SEARCH_QUESTION = "who holds popcat";
async function pickSearchCandidate(base) {
  const search = await mcp(base, "anonl_token_dossier", { query: "popcat" });
  if (search.dataFreshness !== "live" || search.found !== false || !(search.candidates?.length > 1)) {
    throw new Error("The popcat name search is not a live list of several candidates");
  }
  const first = search.candidates[0];
  const dossier = await mcp(base, "anonl_token_dossier", { mint: first.mint });
  const socials = dossier.socials ?? {};
  const hasLinks = Boolean(socials.websites?.length || socials.twitterHandle || socials.telegramHandle || socials.discordUrl);
  const ht = dossier.holdersTraders;
  const hasHoldersTraders = Boolean(ht?.holders?.length && ht?.traders?.length && (ht?.holdersTrend?.length ?? 0) >= 2);
  if (dossier.dataFreshness !== "live" || !hasLinks || !hasHoldersTraders || (dossier.candles?.length ?? 0) < 6) {
    throw new Error("The first popcat candidate has no live dossier with candles, holders, traders and links");
  }
  return { mint: first.mint, count: search.candidates.length, unbacked: search.candidates.some(c => c.liquidityUnbacked) };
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
    caption: `The /scout link opens the scout log: what changed across ${log.scansCompared} live scans, with app-computed flags.` };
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
    id: "first-screen", seconds: 8, data: "firstScreen",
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

  // Ask for a token by name. Names are not identities, so the reply is a list of
  // candidates by mint, never a guessed dossier; Inspect then opens one mint's dossier.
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

  let dossier;
  await shot({
    id: "dossier", seconds: 8, data: "live",
    caption: "Inspect on the first candidate opens the live dossier for that exact mint, starting with its price candles.",
  }, async () => {
    dossier = await newCard(() => search.getByRole("button", { name: /^Inspect .* token dossier$/ }).first().click());
    await dossier.getByText("Live", { exact: true }).first().waitFor();
    if (await dossier.getByText(/Saved sample|Partly live/).count()) throw new Error("The dossier is not fully live");
    if (!(await dossier.innerText()).includes(candidate.mint.slice(0, 6))) throw new Error("The dossier is not the inspected mint");
    await dossier.getByText("Mint auth", { exact: false }).first().waitFor();
    await dossier.getByRole("region", { name: "Red flags" }).waitFor();
    await dossier.getByRole("region", { name: "Recent trades" }).waitFor();
    // Keep the card's header (symbol, mint, Live) in frame above the candles.
    await frame(dossier, "start");
  });

  await shot({
    id: "dossier-holders", seconds: 6, data: "live",
    caption: "Holders and traders: the holder trend and top holders' share of supply.",
  }, async () => {
    const holders = dossier.getByRole("region", { name: "Holders and traders" });
    await holders.getByRole("list", { name: "Top holders" }).waitFor();
    await frame(holders, "start");
  });

  await shot({
    id: "dossier-traders", seconds: 6, data: "live",
    // The deployer's links sit below the traders and can be out of frame, so the caption
    // names only what the framed list shows.
    caption: "Top traders in CoinGecko's order, with realized (R) and unrealized (U) PnL as CoinGecko gives it.",
  }, async () => {
    await dossier.getByRole("list", { name: "Top traders" }).waitFor();
    const links = dossier.getByRole("region", { name: "Deployer links" });
    await links.getByText("Links supplied by the token deployer · unverified", { exact: true }).waitFor();
    await frame(dossier.getByRole("list", { name: "Top traders" }), "start");
  });

  const scout = await scoutCaption(base);
  let log;
  await shot({
    id: "scout", seconds: 7, data: "live", caption: scout.caption,
  }, async () => {
    // The /scout path lands on the app with /scout in the composer.
    await page.goto(base + "/scout", { waitUntil: "load" });
    await page.waitForFunction(() => [...document.querySelectorAll("textarea, input")].some(input => input.value === "/scout"));
    await page.getByTestId("scout-teaser").waitFor();
    const send = page.getByRole("button", { name: "Send", exact: true });
    await send.waitFor();
    log = await newCard(() => send.click());
    await log.getByText("Live", { exact: true }).first().waitFor();
    // When the caption states a scan count, the card must state the same one.
    if (scout.scansCompared !== undefined && !await log.getByText(`${scout.scansCompared} scan(s) compared`, { exact: false }).count()) {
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
    id: "scout-scorecard", seconds: 10, data: "live", caption: scout.scorecard.caption,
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

  await shot({
    id: "rwa-live", seconds: 7, data: "live",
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
    id: "rwa-issuers", seconds: 6, data: "live",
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

  let swap;
  await shot({
    id: "ask-swap", seconds: 6, data: "jupiter",
    caption: "Plain English works too: “buy 2 sol of bonk” needs no slash command.",
  }, async () => {
    await enterRoom("solana-trenches");
    await composer.click();
    await composer.pressSequentially("buy 2 sol of bonk", { delay: 70 });
    const question = feed.locator("article").nth(await feed.locator("article").count());
    swap = await newCard(() => composer.press("Enter"));
    await question.getByText("buy 2 sol of bonk", { exact: false }).waitFor();
    const source = swap.getByTestId("blink-quote-source");
    await source.waitFor();
    if (!/^Live Jupiter quote/.test(await source.innerText())) throw new Error("The BONK quote is not live");
    const origin = await swap.getByTestId("blink-quote-origin").innerText();
    if (origin !== "Live quote from Jupiter · not CoinGecko data") throw new Error("The BONK quote has no Jupiter source label");
    if (await swap.getByLabel("Pay (SOL)").inputValue() !== "2") throw new Error("The router did not carry the 2 SOL amount");
    await swap.getByText(/BONK/).first().waitFor();
    // The typed question stays in frame above the reply and the card it produced.
    await frame(question, "start");
  });

  await shot({
    id: "ask-swap-quote", seconds: 6, data: "jupiter",
    caption: "It becomes a 2 SOL to BONK Blink with a live Jupiter quote and a 2% fee split. Nothing is signed.",
  }, async () => {
    await frame(swap.getByTestId("blink-quote-origin"));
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
    id: "board-audit", seconds: 6, data: "sample",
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
