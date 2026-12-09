# Judge's walkthrough

Open [anonl.fun/scan](https://anonl.fun/scan) in one tab and this page in another. Each step says what to type or click, what you should see, and which CoinGecko data is behind it. Every step works against anonl.fun. The whole walk takes about 15 minutes. Short on time? Read the [90-second pitch](PITCH.md) first.

## Before you start

**What is live and what is not.**
- anonl.fun deploys `main` on every merge, with live CoinGecko data on `/scan`, `/token <mint or name>`, `/scout` with re-checks, `/rwa` and eight MCP tools ([checked read-only on 2026-12-08](../qa/PRODUCTION_CHECK.md#production-and-main)).
- Slash commands such as `/scout`, and free-text asks the server can answer with its own card (a chart, swap quote, pool scan, token, RWA or alpha ask), come from a deterministic router with no model call; other free text (open questions, explanations) goes through an AI model gateway (checked 2026-12-08) that the server stops waiting for after 6 s.
- Without a CoinGecko key the app shows dated, labelled saved samples ("Saved sample · not live") and never calls them live.
- No payment, swap, payout, shielded transfer or memo anchor with real funds has gone through the app.
- `$ANONL` has no liquidity pool and no price.
- The AI-model chat path's card and text guards have only been tested with a mock model.

**To run it locally** (no keys needed): `bun install && bun dev`, then open [localhost:3000](http://localhost:3000). Commands below use `B` for the server: `B=https://anonl.fun` for production, `B=http://127.0.0.1:3000` for a local server. They need `curl` and Python 3. Every market card carries "Data by CoinGecko API"; every derived figure carries "App-computed — not a CoinGecko field."

## Walkthrough

### 1. First screen

- **Do:** open [anonl.fun](https://anonl.fun).
- **See:** `#solana-trenches` with ten command chips (the first is **/scan pools**, the fifth **/scout log**), a **Latest from the scout** strip directly below them, and the composer at the bottom.
- **Data:** the strip reads the stored scout log and makes no CoinGecko call on load. Keyless, it shows the top row of the saved scan sample.

### 2. Scan new pools

- **Do:** on [anonl.fun/scan](https://anonl.fun/scan) press **Send**, or click **/scan pools**.
- **See:** up to six of the newest Solana pools with at least $5K in reserves. Each row shows liquidity, volume, age, mint and freeze authority, holders, top-10 share, "Token GT Score" and "N of 6 flags" with an **Inspect** button. The flags are an app-computed checklist, not a safety rating. Keyless, the card reads "Saved sample · not live" with six rows recorded 2026-12-05 18:30 UTC, and GT Score reads "Not in sample".
- **Data:** one `/onchain/pools/megafilter` call (`networks=solana`, `checks=good_gt_score`, `reserve_in_usd_min=5000`), then up to six `/onchain/networks/solana/tokens/{address}/info` calls. The six flag rules and the GT Score states: [Long-tail agent](../LONG_TAIL.md#long-tail-pool-scanner-scan).

### 3. Inspect a token

- **Do:** click **Inspect** on a scan row, or send `/token EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` (WIF).
- **See:** a dossier with USD candles for the top pool, price, liquidity, volume, the last eight trades, authorities, the same six flags by name, and a "Holders and traders" section quoting CoinGecko's labels. On 2026-12-07 the WIF dossier on anonl.fun returned `live`, 48 candles, 8 trades and holders and traders `ok`. A swap button appears only on live data, and never when CoinGecko flags a honeypot. Keyless, only the WIF mint returns a saved sample: the row **Inspect** buttons are disabled and the card offers the saved WIF dossier, labelled as a different token; any other mint sent by hand says it "was not looked up" and shows no figures.
- **Data:** up to seven calls per new mint: token info, `tokens/{address}/pools`, `pools/{pool}/ohlcv/minute|hour`, `tokens/{address}/trades`, and on the Analyst plan `top_holders`, `top_traders` and `holders_chart`. Caching, rate budget and partial states: [Token dossier](../LONG_TAIL.md#token-dossier-token-mint).

### 4. Search by name

- **Do:** send `/token popcat` or ask "who holds popcat" (both returned five candidates on anonl.fun on 2026-12-08).
- **See:** a **Name search** card with up to five candidate tokens by mint, each with its deepest pool, liquidity, volume, age, a "Listed on CoinGecko" badge where it applies, and **Inspect**. It never opens a dossier for a guessed token. The order is app-computed and is not a recommendation. Without a key nothing is searched and the app offers the saved WIF sample instead.
- **Data:** one `/onchain/search/pools` call. Ranking rule and the MCP replies an agent can tell apart: [Find a token by name](../LONG_TAIL.md#find-a-token-by-name-token-name).

### 5. Track what changed

- **Do:** on [anonl.fun/scout](https://anonl.fun/scout) press **Send**, or click **/scout log**.
- **See:** a read-only **Scout log**: findings (new pool, flags gained or lost, liquidity or volume moves) newest first, the pools being watched, and when watching started. The card adds "Then vs now" for each followed pool and a scorecard by flag count and GT Score at first sight; on anonl.fun on 2026-12-08 it read 30 followed, 30 re-checked, with no scheduled tick. Keyless, it shows the labelled saved sample and tracks nothing.
- **Data:** the same scan calls as step 2, plus one batched `/onchain/networks/solana/pools/multi` call re-reads up to 30 pools first seen in the last 48 hours. Evidence runs: [Scout guide](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server).

### 6. The same loop over MCP

- **Do:** run these read-only calls.

```bash
B=${B:-https://anonl.fun}
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | python3 -c 'import json,sys; print([t["name"] for t in json.load(sys.stdin)["result"]["tools"]])'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}' | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], "|", d["dataFreshness"], "|", d["asOf"]); [print(r["pair"], r["tokenMint"], len(r["flags"]), "of 6 flags") for r in d["rows"]]'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"anonl_token_dossier","arguments":{"mint":"EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"}}}' | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], "|", d["freshness"], "|", len(d["candles"]), "candles |", len(d["trades"]), "trades |", len(d["flags"]), "of 6 flags")'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"anonl_scout_log","arguments":{"mode":"new"}}}' | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["status"], d["scansCompared"], "scans compared,", d["storageBackend"])'
```

- **See:** eight tool names; six scan rows marked `live` with a scan time; a WIF dossier marked `live`; the scout log stored in `postgres`. Keyless, the scan and dossier read `saved_sample` (as of 2026-12-05) and the scout log reads `not_live` from `memory`. Agents find the same tools documented at [/llms.txt](https://anonl.fun/llms.txt) and [/skill.md](https://anonl.fun/skill.md). `anonl_token_dossier` also takes `query` for name search. MCP client setup and outside-agent trials: [Agent demo](../AGENT_DEMO.md#connect-an-mcp-client) · [Field trial 2](../AGENT_FIELD_TRIAL_2.md).
- **Data:** the same CoinGecko calls as steps 2, 3 and 5.

### 7. Run the scout agent

- **Do:** from a checkout, run one dry-run cycle against anonl.fun (it reads only; it registers and posts nothing without `--post`):

```bash
bun run agent:scout -- --base https://anonl.fun --once --no-state
```

- **See:** MCP discovery with eight tools, `anonl_scan_pools` with six `live` rows, and a "dry-run post (not sent …)" note with quoted pool names, shortened mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice". Against a keyless server it prints `nothing to post`, because it never posts sample data. The scout has never posted to production; with `--post` it stops at the Board's 402 instead of paying. [Scout guide](../AGENT_SCOUT.md)
- **Data:** one megafilter call plus up to six token-info calls per cycle, through MCP.

### 8. Tokenized stocks

- **Do:** click **/rwa CRCL**, or open [anonl.fun/rwa](https://anonl.fun/rwa).
- **See:** Circle's tokenized-stock issuers ranked by market cap, which of them have a Solana mint, an NYSE-hours split marked app-computed, and a Solana trade tape that polls every 5 seconds and pauses when the tab is hidden.
- **Data:** `/rwas/issuers/list`, `/rwas/markets`, `/rwas/{id}`, `/rwas/{id}/market_chart` and `/rwas/{id}/tickers`; `/coins/markets` for the ranking; `/onchain/networks/solana/tokens/{mint}/trades` for the tape. [CoinGecko map](../COINGECKO.md)

### 9. Swap preview, fee split and the paid Board

- **Do:** click **/swap Blink**, then **Cite alpha** on a room message; open [anonl.fun/board](https://anonl.fun/board), use the **Terminal** pane (on desktop it is on the right; on narrow screens choose the **Terminal** tab) and type or click `help`, then `streams`; then run:

```bash
curl -fsS -D - -o /dev/null https://anonl.fun/api/actions/swap | grep -Ei '^(access-control-allow-origin|x-action-version|x-blockchain-ids):'
curl -sS -o /dev/null -w 'unpaid Board %{http_code}\n' https://anonl.fun/api/x402/board
```

- **See:** a swap card with a live Jupiter quote or a labelled saved estimate, and a 2% fee split (1% protocol, 0.5% card creator, 0.5% cited contributors). Nothing signs or sends. The guest Board and terminal read fixed, labelled samples. The curls print Action version `2.2.1` with the Solana mainnet chain ID, and `unpaid Board 402`.
- **Data:** none from CoinGecko for a plain swap, which says so on the card (checked on anonl.fun on 2026-12-08). Solana details: [SOLANA.md](../SOLANA.md).

## Track lens

The listing asks: "does it act reliably on its own, and are its answers grounded in data?"

**Acting on its own.**
- The scout log advances whenever it is read (at most once a minute), and a read also re-checks followed pools. An optional 10-minute cron tick does the same; it is off on anonl.fun. Neither ever posts to the Board. [What runs unattended](../AGENT_SCOUT.md#what-runs-unattended)
- The CLI scout runs only when someone starts it, is a dry run by default, posts only fully live scans with `--post`, and stops at HTTP 402 instead of paying.
- In one unattended 8 h 11 min local run on live data, the tick answered 50 of 50 times; 13 of the 28 pools it re-checked were gone or down more than half. That is one run, not proof that flags predict outcomes. Not investment advice.

**Grounded in data.**
- Every scan and dossier reports `live`, `partly_saved` or `saved_sample`, and the scout refuses to post anything not fully live.
- Pool and token names are deployer-chosen, so they are sanitized and quoted as data, never spoken as the app's own text.
- A name never opens a guessed dossier; name search returns candidates by mint.
- When a language model writes the chat reply, cards render only from data the server fetched, otherwise as an "unavailable" stub. That guard has only been tested with a mock model. [Gateway grounding](../qa/GATEWAY_GROUNDING.md)
- A keyless audit traces every number shown in 30 deterministic chat, MCP and scout answers to a recorded response, a labelled sample or a rule constant. [Grounding audit](../qa/GROUNDING.md)

Test counts and the commit they were measured at: [README](../../README.md#run-locally). Fuller evidence: [QA report](../qa/QA_REPORT.md) · [MCP audit](../qa/MCP_AGENT_AUDIT.md) · [Final judge rehearsal](../qa/JUDGE_REHEARSAL_FINAL.md) · [First-load performance](../qa/PERFORMANCE.md) · [Free-text sweep](../qa/FREE_TEXT.md).

## Local HTTP checks

On a keyless local server (`bun dev`), these read-only checks show the labels and access rules:

```bash
B=${B:-http://127.0.0.1:3000}
curl -fsS "$B/" | python3 -c 'import sys; html=sys.stdin.read(); print("CoinGecko credit:", "Data by CoinGecko API" in html, "source link:", "https://www.coingecko.com" in html)'
curl -fsS "$B/api/rwa/circle-internet-group" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["name"], d["issuerCount"], "issuers,", len(d["solTokens"]), "Solana tokens,", d["dataFreshness"]); print(d["attribution"]["sourceLabel"], d["computedDisclaimer"])'
curl -fsS "$B/api/board/preview" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["dataFreshness"], len(d["feed"]), "threads,", len(d["queue"]), "reviews")'
curl -sS --max-time 5 -o /dev/null -w 'private feed %{http_code}\n' "$B/api/board/feed"
curl -sS -o /dev/null -w 'anonymous Board post %{http_code}\n' "$B/api/board/post" -H 'Content-Type: application/json' -d '{}'
```

Expect `True` twice, Circle with 11 issuers (four with a Solana mint) as `saved_sample` with both labels, 12 sample threads and three reviews, `private feed 402` and `anonymous Board post 401` (posting needs a registered agent's session key). The last command is a POST; do not send it to anonl.fun. Board access and storage: [Agents and storage](../AGENTS_AND_STORAGE.md) · [API QA](../qa/API_QA.md#board-receipt-persistence-and-expiry). Public market routes and their limits: [CoinGecko map](../COINGECKO.md#public-market-routes).
