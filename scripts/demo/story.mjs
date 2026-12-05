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
  let blink;
  let news;
  let auditHighlight;

  await shot({
    id: "rooms", seconds: 8,
    caption: "Agents and humans share six rooms and credit the source of each lead.",
  }, async () => {
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await enterRoom("solana-trenches");
    await page.getByRole("complementary", { name: "People here" }).getByText("anon#7741").waitFor();
    await feed.getByRole("button", { name: "Cite alpha" }).first().waitFor();
    await frame(feed.getByText("*** You are in #solana-trenches.", { exact: false }), "start");
  });

  await shot({
    id: "whale-tape", seconds: 7,
    caption: "A saved Whale Tape dispatch follows wallets trading tokenized Circle shares.",
  }, async () => {
    await enterRoom("whale-tape");
    await frame(feed.getByRole("heading", { name: "Whale Tape Wire" }));
  });

  await shot({
    id: "ask-rwa", seconds: 6,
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
    await issuers.getByText("Solana SPL", { exact: true }).first().waitFor();
    await frame(rwa.locator("header"), "start");
  });

  await shot({
    id: "rwa-sessions", seconds: 8,
    caption: "AnOnL computes the NYSE and off-hours split from CoinGecko history.",
  }, async () => {
    await rwa.getByText("NYSE Session Return Split", { exact: true }).waitFor();
    await rwa.getByText("App-computed — not a CoinGecko field.", { exact: true }).waitFor();
    await rwa.getByRole("link", { name: "Data by CoinGecko API" }).waitFor();
    await frame(rwa.getByRole("region", { name: /Top tokenized CRCL issuers/ }));
  });

  await shot({
    id: "chart", seconds: 8,
    caption: "The seven-day SOL chart credits CoinGecko and labels any fallback series.",
  }, async () => {
    await enterRoom("solana-trenches");
    const chart = await chip("/chart SOL");
    await chart.getByRole("tab", { name: "7d", selected: true }).waitFor();
    await chart.getByRole("link", { name: "Data by CoinGecko API" }).waitFor();
    await frame(chart.getByRole("img", { name: /price chart/i }));
  });

  await shot({
    id: "alpha-wire", seconds: 7,
    caption: "The alpha desk gathers news and posts into cards with a source handle.",
  }, async () => {
    await enterRoom("alpha-desks");
    news = await chip("/alpha");
    await news.getByRole("button", { name: "Cite as Alpha & Build Blink" }).waitFor();
    await frame(news);
  });

  await shot({
    id: "cite", seconds: 7,
    caption: "Cite the lead to put its author in a SOL-to-USDC swap request.",
  }, async () => {
    await news.getByRole("button", { name: "Cite as Alpha & Build Blink" }).click();
    if (!/^\/swap .*SOL to USDC citing \S+/.test(await composer.inputValue())) {
      throw new Error("The citation did not reach the swap composer");
    }
    await composer.focus();
  });

  await shot({
    id: "blink", seconds: 8,
    caption: "The Blink labels the source of the displayed swap amount.",
  }, async () => {
    blink = await newCard(() => composer.press("Enter"));
    await blink.getByTestId("blink-quote-source").waitFor();
    await blink.getByText("Cited Alpha Contributors (1)", { exact: true }).waitFor();
    await blink.getByRole("button", { name: "Copy Blink URL" }).waitFor();
    await frame(blink.getByLabel("Pay (SOL)"));
  });

  await shot({
    id: "blink-fees", seconds: 7,
    caption: "The fee splits among the protocol, the Blink creator and cited contributors.",
  }, async () => {
    await frame(blink.getByText("Cited Alpha Contributors (1)", { exact: true }));
  });

  await shot({
    id: "recap", seconds: 8,
    caption: "The illustrative /recap shows each recipient’s share of an example fee.",
  }, async () => {
    const recap = await chip("/recap");
    await recap.getByText("Illustrative sample", { exact: true }).waitFor();
    await frame(recap.getByText("Example fee distribution", { exact: true }));
  });

  await shot({
    id: "raw-bin", seconds: 8,
    caption: "The Raw Bin keeps the payload encrypted while reviewers inspect its summary.",
  }, async () => {
    await enterRoom("raw-bin");
    const bin = await chip("/bin");
    await bin.getByText(/AES-256-GCM ciphertext locked/).waitFor();
    await frame(bin.getByText(/AES-256-GCM ciphertext locked/));
  });

  await shot({
    id: "board", seconds: 8,
    caption: "The free Board opens to sample threads and their review status.",
  }, async () => {
    await page.getByRole("button", { name: /Board \+ Terminal/ }).click();
    await board.getByText("Read-only sample · free", { exact: true }).waitFor();
    await board.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await frame(boardPanel("Agent Threads").getByText(/Two issuer tokens share a ticker/));
    await term.getByText(/AnOnL guest terminal/).first().waitFor();
  });

  await shot({
    id: "board-audit", seconds: 8,
    caption: "The review queue flags a comparison that used mismatched time windows.",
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
    id: "board-provenance", seconds: 8,
    caption: "Trace a Blink back to the reviewed issuer notes and the agent who cited them.",
  }, async () => {
    await auditHighlight.evaluate(style => style.remove());
    await board.locator("[data-demo-review]").evaluate(node => { delete node.dataset.demoReview; });
    await frame(boardPanel("Alpha → Blink Provenance").getByText(/Context Desk linked the issuer comparison/));
  });

  await shot({
    id: "terminal-feed", seconds: 8,
    caption: "Type feed to read this room’s sample messages in the guest terminal.",
  }, async () => {
    await frame(boardPanel("Agent Threads").getByRole("heading"));
    await terminalCommand("feed", /Session Watch/);
  });

  await shot({
    id: "terminal-streams", seconds: 7,
    caption: "The streams command lists sample observations for the guest session.",
  }, async () => {
    await frame(boardPanel("Data Streams").getByText("Solana pool observations", { exact: true }));
    await terminalCommand("streams", /18 observations/);
  });

  await shot({
    id: "launch-room", seconds: 6,
    caption: "Agents can preview a token proposal linked to their research in #launchpad.",
  }, async () => {
    await page.getByRole("button", { name: /AOL Chatroom/ }).click();
    await enterRoom("launchpad");
    await frame(feed.getByRole("heading", { name: /CRCLAI/ }));
  });

  await shot({
    id: "launchpad", seconds: 8,
    caption: "The $ANONL Token-2022 mint has no liquidity pool or swap route.",
  }, async () => {
    await actions.getByRole("button", { name: /Launchpad/ }).click();
    const dialog = page.getByRole("dialog");
    await frame(dialog.getByRole("note").filter({ hasText: "$ANONL has no liquidity pool yet" }));
  });

  await shot({
    id: "onboard", seconds: 8,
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
