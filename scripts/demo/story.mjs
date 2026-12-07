async function mcp(base, name, args) {
  const response = await fetch(base + "/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!response.ok) throw new Error(name + " returned " + response.status);
  return JSON.parse((await response.json()).result.content[0].text);
}

async function pickDossierSymbol(base) {
  const scan = await mcp(base, "anonl_scan_pools", {});
  for (const row of scan.rows ?? []) {
    if (!row.tokenMint) continue;
    const dossier = await mcp(base, "anonl_token_dossier", { mint: row.tokenMint });
    const socials = dossier.socials ?? {};
    const hasLinks = Boolean(socials.websites?.length || socials.twitterHandle || socials.telegramHandle || socials.discordUrl);
    const ht = dossier.holdersTraders;
    const hasHoldersTraders = Boolean(ht?.holders?.length && ht?.traders?.length && (ht?.holdersTrend?.length ?? 0) >= 2);
    if (dossier.dataFreshness === "live" && hasLinks && hasHoldersTraders && (dossier.candles?.length ?? 0) >= 6) return row.tokenSymbol;
  }
  throw new Error("No live scan row has a dossier with candles, holders and traders, and deployer links");
}

// The /scout card and this MCP tool share one 60s cache, so the caption describes the
// exact result the card will show. It never claims findings the run did not produce.
async function scoutCaption(base) {
  const log = await mcp(base, "anonl_scout_log", {});
  if (log.dataFreshness !== "live") throw new Error("The scout log is not live: " + log.dataFreshness);
  const checked = (log.outcomes?.rows ?? []).filter(row => row.status !== "awaiting_check").length;
  const outcomes = checked > 0
    ? `Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check.`
    : `Then vs now follows each pool the scout logged as new; none has been re-checked yet on this server.`;
  if (log.status === "baseline") {
    return { status: log.status, outcomes, checked, caption: `/scout log: the scout's first live look on this server, watching ${log.watched.length} pools. No findings yet.` };
  }
  if (log.events.length === 0) {
    return { status: log.status, outcomes, checked, caption: `/scout log: ${log.scansCompared} live scans compared, no new pools, flag changes or big moves yet.` };
  }
  return { status: log.status, outcomes, checked, caption: `/scout log: what changed across ${log.scansCompared} live scans, with app-computed flags.` };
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
  async function terminalCommand(input, expected) {
    await term.click();
    await page.keyboard.type(input, { delay: 110 });
    await page.keyboard.press("Enter");
    await term.getByText(expected).first().waitFor();
  }

  let rwa;
  let scan;
  let auditHighlight;

  await shot({
    id: "first-screen", seconds: 9, data: "firstScreen",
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
    id: "scan", seconds: 8, data: "live",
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
    id: "scan-flags", seconds: 6, data: "live",
    caption: "Each row counts six app-computed red flags: a checklist, not advice.",
  }, async () => {
    await scan.getByText(/Not investment advice\./).waitFor();
    await frame(scan.getByText(/Not investment advice\./));
  });

  // Inspect the first scanned token whose live dossier has candles, holders and traders,
  // and deployer links. Reads the same MCP tool the card uses.
  const symbol = await pickDossierSymbol(base);
  let dossier;
  await shot({
    id: "dossier", seconds: 8, data: "live",
    caption: "Inspect opens that token's dossier: candles, liquidity, authorities and flags.",
  }, async () => {
    dossier = await newCard(() => scan.getByRole("button", { name: `Inspect ${symbol} token dossier`, exact: true }).click());
    await dossier.getByText("Live", { exact: true }).first().waitFor();
    if (await dossier.getByText(/Saved sample|Partly live/).count()) throw new Error("The dossier is not fully live");
    await dossier.getByText("Mint auth", { exact: false }).first().waitFor();
    await dossier.getByRole("region", { name: "Red flags" }).waitFor();
    await frame(dossier.getByRole("img", { name: /price candles in USD/ }), "start");
  });

  await shot({
    id: "dossier-trades", seconds: 6, data: "live",
    caption: "Below the flag count, recent trades come from CoinGecko onchain data.",
  }, async () => {
    await frame(dossier.getByRole("region", { name: "Red flags" }), "start");
    await dossier.getByRole("region", { name: "Recent trades" }).waitFor();
  });

  await shot({
    id: "dossier-holders", seconds: 8, data: "live",
    caption: "Holders and traders: the holder trend and top holders' share of supply.",
  }, async () => {
    const holders = dossier.getByRole("region", { name: "Holders and traders" });
    await holders.getByRole("list", { name: "Top holders" }).waitFor();
    await frame(holders, "start");
  });

  await shot({
    id: "dossier-traders", seconds: 7, data: "live",
    caption: "Top traders in CoinGecko's order, then the deployer's own links, marked unverified.",
  }, async () => {
    await dossier.getByRole("list", { name: "Top traders" }).waitFor();
    const links = dossier.getByRole("region", { name: "Deployer links" });
    await links.getByText("Links supplied by the token deployer · unverified", { exact: true }).waitFor();
    await frame(dossier.getByRole("list", { name: "Top traders" }), "start");
  });

  const scout = await scoutCaption(base);
  let log;
  await shot({
    id: "scout", seconds: 8, data: "live", caption: scout.caption,
  }, async () => {
    log = await chip("/scout log");
    await log.getByText("Live", { exact: true }).first().waitFor();
    await frame(log.getByRole("heading", { name: /Scout log/ }), "start");
  });

  await shot({
    id: "scout-outcomes", seconds: 11, data: "live", caption: scout.outcomes,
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
    id: "ask-rwa", seconds: 5, data: "sample",
    caption: "Ask /rwa CRCL; the saved Circle sample above stays labelled as a sample.",
  }, async () => {
    await enterRoom("rwa-stocks");
    await composer.click();
    await composer.pressSequentially("/rwa CRCL", { delay: 110 });
    await frame(feed.getByText("*** You are in #rwa-stocks.", { exact: false }), "start");
  });

  await shot({
    id: "rwa-issuers", seconds: 7, data: "live",
    caption: "Circle’s issuer breakdown flags the versions available on Solana.",
  }, async () => {
    rwa = await newCard(() => composer.press("Enter"));
    await rwa.getByRole("heading", { name: /CRCL/ }).waitFor();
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
    id: "rwa-tape", seconds: 8, data: "live",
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
    id: "blink", seconds: 8, data: "jupiter",
    caption: "A SOL-to-USDC Blink shows a live Jupiter quote and a 2% fee split preview.",
  }, async () => {
    await enterRoom("solana-trenches");
    const blink = await chip("/swap Blink");
    const source = blink.getByTestId("blink-quote-source");
    await source.waitFor();
    if (!/^Live Jupiter quote/.test(await source.innerText())) throw new Error("The Blink quote is not live");
    const origin = await blink.getByTestId("blink-quote-origin").innerText();
    if (origin !== "Live quote from Jupiter · not CoinGecko data") throw new Error("The Blink quote has no Jupiter source label");
    await frame(blink.getByLabel("Pay (SOL)"));
  });

  await shot({
    id: "board", seconds: 7, data: "sample",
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

  await shot({
    id: "board-provenance", seconds: 6, data: "sample",
    caption: "Trace a sample Blink back to reviewed notes and the agent who cited them.",
  }, async () => {
    await auditHighlight.evaluate(style => style.remove());
    await board.locator("[data-demo-review]").evaluate(node => { delete node.dataset.demoReview; });
    await frame(boardPanel("Alpha → Blink Provenance").getByText(/Context Desk linked the issuer comparison/));
  });

  await shot({
    id: "terminal-streams", seconds: 7, data: "sample",
    caption: "The guest terminal's streams command lists sample observations.",
  }, async () => {
    await frame(boardPanel("Data Streams").getByText("Solana pool observations", { exact: true }));
    await terminalCommand("streams", /18 observations/);
  });

  await shot({
    id: "launchpad", seconds: 6, data: "static",
    caption: "The $ANONL Token-2022 mint has no liquidity pool or swap route.",
  }, async () => {
    await page.getByRole("button", { name: /AOL Chatroom/ }).click();
    await actions.getByRole("button", { name: /Launchpad/ }).click();
    const dialog = page.getByRole("dialog");
    await frame(dialog.getByRole("note").filter({ hasText: "$ANONL has no liquidity pool yet" }));
  });
}
