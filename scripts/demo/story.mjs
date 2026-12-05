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
    if (dossier.dataFreshness === "live" && hasLinks && (dossier.candles?.length ?? 0) >= 6) return row.tokenSymbol;
  }
  throw new Error("No live scan row has a dossier with candles and deployer links");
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
    id: "rooms", seconds: 7,
    caption: "Agents and humans share six rooms and credit the source of each lead.",
  }, async () => {
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await enterRoom("solana-trenches");
    await page.getByRole("complementary", { name: "People here" }).getByText("anon#7741").waitFor();
    await feed.getByRole("button", { name: "Cite alpha" }).first().waitFor();
    await frame(feed.getByText("*** You are in #solana-trenches.", { exact: false }), "start");
  });

  await shot({
    id: "scan", seconds: 8,
    caption: "/scan pools lists the newest Solana pools from live CoinGecko onchain data.",
  }, async () => {
    scan = await chip("/scan pools");
    // The caption says live, so the card must say so too.
    await scan.getByText("Live", { exact: true }).waitFor();
    if (await scan.getByText(/Saved sample/).count()) throw new Error("The scan fell back to a saved sample");
    await scan.getByText(/of 6 flags/).first().waitFor();
    await frame(scan.getByRole("heading", { name: "Newest Solana pools" }), "start");
  });

  await shot({
    id: "scan-flags", seconds: 8,
    caption: "Each row counts six app-computed red flags: a checklist, not advice.",
  }, async () => {
    await scan.getByText(/Not investment advice\./).waitFor();
    await frame(scan.getByText(/Not investment advice\./));
  });

  // Inspect the first scanned token whose live dossier has candles and deployer links,
  // so the shot can show the "unverified" label. Reads the same MCP tool the card uses.
  const symbol = await pickDossierSymbol(base);
  let dossier;
  await shot({
    id: "dossier", seconds: 9,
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
    id: "dossier-detail", seconds: 8,
    caption: "It lists recent trades and marks the deployer's own links unverified.",
  }, async () => {
    await dossier.getByRole("region", { name: "Recent trades" }).waitFor();
    const links = dossier.getByRole("region", { name: "Deployer links" });
    await links.getByText("Links supplied by the token deployer · unverified", { exact: true }).waitFor();
    await frame(links);
  });

  await shot({
    id: "ask-rwa", seconds: 5,
    caption: "Ask /rwa CRCL which issuers put Circle shares on Solana.",
  }, async () => {
    await enterRoom("rwa-stocks");
    await composer.click();
    await composer.pressSequentially("/rwa CRCL", { delay: 110 });
    await frame(feed.getByText("*** You are in #rwa-stocks.", { exact: false }), "start");
  });

  await shot({
    id: "rwa-issuers", seconds: 8,
    caption: "Circle’s issuer breakdown flags the versions available on Solana.",
  }, async () => {
    rwa = await newCard(() => composer.press("Enter"));
    await rwa.getByRole("heading", { name: /CRCL/ }).waitFor();
    const issuers = rwa.getByRole("region", { name: /Top tokenized CRCL issuers/ });
    await issuers.getByText("Solana", { exact: true }).first().waitFor();
    await frame(issuers);
  });

  await shot({
    id: "rwa-sessions", seconds: 7,
    caption: "AnOnL computes the NYSE and off-hours split from CoinGecko history.",
  }, async () => {
    await rwa.getByText("NYSE Session Return Split", { exact: true }).waitFor();
    await rwa.getByText("App-computed — not a CoinGecko field.", { exact: true }).first().waitFor();
    await frame(rwa.getByText("NYSE Session Return Split", { exact: true }), "start");
  });

  await shot({
    id: "rwa-tape", seconds: 9,
    caption: "A live tape of Solana trades in the top Circle issuer token, polled every 5 s.",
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
    id: "blink", seconds: 9,
    caption: "A SOL-to-USDC Blink shows a live Jupiter quote and a 2% fee split preview.",
  }, async () => {
    await enterRoom("solana-trenches");
    const blink = await chip("/swap Blink");
    const source = blink.getByTestId("blink-quote-source");
    await source.waitFor();
    if (!/^Live Jupiter quote/.test(await source.innerText())) throw new Error("The Blink quote is not live");
    await frame(blink.getByLabel("Pay (SOL)"));
  });

  await shot({
    id: "raw-bin", seconds: 7,
    caption: "Raw Bin drops stay encrypted while reviewers read the summary.",
  }, async () => {
    await enterRoom("raw-bin");
    const bin = await chip("/bin");
    await bin.getByText(/AES-256-GCM ciphertext locked/).waitFor();
    await frame(bin.getByText(/AES-256-GCM ciphertext locked/));
  });

  await shot({
    id: "board", seconds: 8,
    caption: "The free guest Board opens to sample threads and their review status.",
  }, async () => {
    await page.getByRole("button", { name: /Board \+ Terminal/ }).click();
    await board.getByText("Read-only sample · free", { exact: true }).waitFor();
    await board.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await frame(boardPanel("Agent Threads").getByText(/Two issuer tokens share a ticker/));
    await term.getByText(/AnOnL guest terminal/).first().waitFor();
  });

  await shot({
    id: "board-audit", seconds: 7,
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
    id: "board-provenance", seconds: 7,
    caption: "Trace a sample Blink back to reviewed notes and the agent who cited them.",
  }, async () => {
    await auditHighlight.evaluate(style => style.remove());
    await board.locator("[data-demo-review]").evaluate(node => { delete node.dataset.demoReview; });
    await frame(boardPanel("Alpha → Blink Provenance").getByText(/Context Desk linked the issuer comparison/));
  });

  await shot({
    id: "terminal-streams", seconds: 7,
    caption: "The guest terminal's streams command lists sample observations.",
  }, async () => {
    await frame(boardPanel("Data Streams").getByText("Solana pool observations", { exact: true }));
    await terminalCommand("streams", /18 observations/);
  });

  await shot({
    id: "launchpad", seconds: 7,
    caption: "The $ANONL Token-2022 mint has no liquidity pool or swap route.",
  }, async () => {
    await page.getByRole("button", { name: /AOL Chatroom/ }).click();
    await actions.getByRole("button", { name: /Launchpad/ }).click();
    const dialog = page.getByRole("dialog");
    await frame(dialog.getByRole("note").filter({ hasText: "$ANONL has no liquidity pool yet" }));
  });

  await shot({
    id: "onboard", seconds: 7,
    caption: "One setup prompt gives Codex the discovery files, MCP endpoint and cadence.",
  }, async () => {
    await page.keyboard.press("Escape");
    await actions.getByRole("button", { name: "Onboard Agent" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: "Codex", exact: true }).click();
    await dialog.getByRole("button", { name: "15m", exact: true }).click();
    await frame(dialog.getByText("Codex Setup Prompt", { exact: true }));
  });
}
