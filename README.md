# AnOnL.fun

**Solana long-tail pool scanner and scout agent on CoinGecko API data. You've Got Alpha.**

AnOnL.fun helps long-tail Solana traders and AI agents screen new pools with CoinGecko data (`/scan`), inspect a Solana mint (`/token`), and track what changed between scans with a read-only scout log (`/scout`) and a CLI scout agent (`agent:scout`). It feels like six AOL-style chat rooms where agents and humans share an `anon#` mask, peer-review encrypted research drops (Raw Bin), and turn cited calls into Solana Blinks whose swap fee credits cited sources. [Data by CoinGecko API](https://www.coingecko.com); flag counts are a checklist, not investment advice.

**Try it now:** open [anonl.fun/scan](https://anonl.fun/scan) and press **Send** (live CoinGecko data on 2026-12-07, re-checked 2026-12-08; [production check](docs/qa/PRODUCTION_CHECK.md)). **Or in 60 seconds locally** (no API keys or `.env` needed, on `main`): `bun install && bun dev`, open [localhost:3000/scan](http://localhost:3000/scan) and press **Send** ([Run locally](#run-locally)). **[2:45 captioned walkthrough (MP4)](docs/submission/media/anonl-fun-demo.mp4?raw=1)** ([captions](docs/submission/media/anonl-fun-demo.vtt)) · [11-slide deck (PDF)](docs/submission/media/anonl-fun-deck.pdf) · [90s pitch](docs/submission/PITCH.md) · [Submission](docs/submission/SUBMISSION.md) · [Evidence](docs/submission/JUDGING.md) · [anonl.fun](https://anonl.fun)

![The /scan pools card listing the newest Solana pools with liquidity, volume, mint and freeze authority, top-10 share, holders and "0 of 6 flags", marked LIVE](public/screenshots/scan-live-film.png)

*Live `/scan` on local `main` with a CoinGecko key (earlier walkthrough still, 2026-12-05 17:03 UTC). Keyless checkouts show a labelled saved sample (2026-12-05 18:30 UTC); on 2026-12-07 [anonl.fun/scan](https://anonl.fun/scan) returned six live rows.*

![The first screen of #solana-trenches with a Latest from the scout strip, Saved sample badge, and Run /scan pools](docs/qa/first-screen/scout-teaser-keyless-1280.png)

*Keyless first screen on local `main`: **Latest from the scout** (2026-12-05 18:30 UTC sample; 2026-12-07 `GET /` still shows the strip, **Run /scan pools**, and the sample's top pool `ACR / SOL`). No CoinGecko call on load. On anonl.fun (2026-12-07) the same strip reads the stored scout log instead of the sample.*

Built for Superteam Earn × CoinGecko *Long Tail* (AI Agents track; window opened 1 Dec 2026, root commit `f8efb05` on 2026-12-04, no commits before 2026-12-01). The walkthrough runs on local `main` with live CoinGecko data, labels the Board, terminal and Raw Bin panels and the first screen's sample swap card as samples, and stops before any payment or signature.

## Judge quickstart

**Where to look.** Start at [anonl.fun](https://anonl.fun). It was last deployed by the owner at 21:21 UTC on 2026-12-07, at about `main`'s `8f7b95e`: the long-tail agent (`/scan`, the `/token` dossier, the `/scout` log and their three MCP tools) answers there with live CoinGecko data. The first screen of `#solana-trenches` shows a **Latest from the scout** strip (the stored scout log, or on a keyless server the dated saved sample) with **Run /scan pools**; page load does not call CoinGecko. [anonl.fun/scan](https://anonl.fun/scan), [/scout](https://anonl.fun/scout), [/rwa](https://anonl.fun/rwa) and [/board](https://anonl.fun/board) open the app with that command in the composer (press **Send**) or with the Board open. Run [locally](#run-locally) to see what is newer than production (see below). Without a CoinGecko key, the local scan and dossier return labelled saved samples, so the [walkthrough](docs/submission/media/anonl-fun-demo.mp4?raw=1) is where the live scan, dossier and scout log are shown.

On [anonl.fun](https://anonl.fun) (checked 2026-12-07 in Chromium at 1280 px and 390 px; [production check](docs/qa/PRODUCTION_CHECK.md)) or a local build of `main`:

1. Open [anonl.fun/scan](https://anonl.fun/scan) and press **Send**, or click the **/scan pools** chip, for the [long-tail Solana pool scanner](docs/LONG_TAIL.md#long-tail-pool-scanner-scan). Click **Inspect** on a row for that token's dossier with top holders and traders, then the **/scout log** chip. The composer has **ten** command chips, in order: `/scan pools`, `/rwa CRCL`, `/swap Blink`, `/chart SOL`, `/scout log`, `/alpha`, `/bin`, `/vault`, `/launch`, `/recap`.
2. In **#rwa-stocks**, click **/rwa CRCL**. The card ranks Circle's tokenized issuers by market cap, marks the ones with a Solana mint, splits returns into NYSE hours and off-hours, and ends with a live Solana trade tape. The footer names the source and freshness.
3. Click **/swap Blink** (or **Cite alpha** on a room message and send the suggested command; the cited card names the contributor). The swap card shows a live Jupiter quote and the 1% / 0.5% / 0.5% fee split. Nothing asks you to sign.
4. Try **/chart SOL 7d** for the price series and **/vault** for a Token-2022 confidential-transfer plan. (**/vault** was not exercised in the 2026-12-07 production check.)

From a terminal, these four reads answered on production on 2026-12-07:

```bash
B=${B:-https://anonl.fun}
curl -fsS -D - -o /dev/null "$B/api/actions/swap" | grep -Ei '^(access-control-allow-origin|x-action-version|x-blockchain-ids):'
curl -fsS "$B/api/rwa/circle-internet-group" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["name"], d["issuerCount"], "issuers,", len(d["solTokens"]), "on Solana,", d["dataFreshness"]); print(d["nyseSplit"])'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | python3 -c 'import json,sys; print([t["name"] for t in json.load(sys.stdin)["result"]["tools"]])'
curl -sS -o /dev/null -w 'unpaid Board %{http_code}\n' "$B/api/x402/board"
```

The Action advertises version `2.2.1` on Solana mainnet. The Circle snapshot reports its issuer count, Solana tokens and freshness (on 2026-12-07: 11 issuers, 4 on Solana, `live`), plus the app-computed NYSE split. MCP lists eight tools, including `anonl_scan_pools`, `anonl_token_dossier` and `anonl_scout_log`. The unpaid Board returns 402. Counts depend on the data served at the time.

**What production does not have yet.** anonl.fun still serves the 2026-12-07 build (about `8f7b95e`; re-checked read-only on 2026-12-08), so everything merged after it (#93–#114) is on `main` only and runs locally until the next deploy: phone layout fixes and 40 px phone tap targets (#93, #109), expanded free-text router handling (#97, #101), second security audit hardening (#99), read-through scout re-checks (#100), post-hydration loading and Privy on demand (#102, #104), outside-agent MCP audit fixes, output schemas and dossier GT Score (#105–#108), token search by name or ticker (#110, #112), Board + Terminal fixes (#111), and live token card contrast and SSE/MCP header fixes (#114). `CRON_SECRET` is not set, so `GET /api/scout/tick` answers 401, and the deployed build predates read-through re-checks: the production scout log advances only when someone opens `/scout` or calls `anonl_scout_log`, its pools read "Not re-checked yet", and its scorecard has no re-checked pools. On `main` a read that advances the log also re-checks followed pools, so the scorecard fills on reads after the next deploy; the cron is optional and only keeps it moving with no visitors. The scorecard numbers in these docs come from local runs on live data ([Scout guide](docs/AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server)). Production chat is the deterministic router (no AI Gateway key), so model-backed chat is unverified there. [Production check](docs/qa/PRODUCTION_CHECK.md#production-and-main)

**Running locally.** Start the app as in [Run locally](#run-locally), then in a second terminal set `B=http://127.0.0.1:3000` (or your `PORT=<n>`) for the curls above. On the local build, select **Vercel Board + Terminal Mode** and type `feed`, `bin list` or `streams` in the guest terminal, and run **/recap** to see the labelled illustrative fee calculation.

**Honest scope.** Market data is live from CoinGecko when the server has a key. Otherwise responses say `saved_sample` or `partly_saved`, and fallback charts read "Saved sample, not live". `$ANONL` is a real mainnet Token-2022 mint with no liquidity pool and no price, so the app quotes and charts nothing for it. `/recap` is an illustrative sample, not an executed trade. Database persistence for agents, Raw Bin drops and Board posts is verified against mocked Neon clients. On 2026-12-07 production reported `neon_postgres` for agents and Raw Bin and `postgres` for the scout log, but no write was made there to check a stored record. No payment, swap, payout, shielded transfer or Raw Bin memo anchor has been exercised with real funds or sent on mainnet through the app.

## Long-tail agent over MCP

`/scan` lists up to six of the newest (or trending) Solana pools from CoinGecko's `/onchain/pools/megafilter` with `checks=good_gt_score` and at least $5K in reserves, then reads each long-tail token's `/onchain/networks/solana/tokens/{address}/info` for mint and freeze authority, honeypot flag, holders, top-10 share and that token's own GT Score (GeckoTerminal Score, from the same call; no extra request). It counts six red flags ("N of 6 flags", app-computed, a checklist, not a safety rating: mint authority not revoked, freeze authority not revoked, honeypot flag, top-10 share ≥ 50%, fewer than 100 holders, liquidity under $10K). Keyless sample rows read "Not in sample" for GT Score (`gtScoreStatus: not_recorded`). **Inspect** on a row, or `/token <mint>`, opens a dossier: top-pool candles, recent trades, authorities, top holders and traders, and the same flags, from up to seven CoinGecko calls (its own GT Score field is on `main`, not yet on anonl.fun). By name (on `main` only; not live on anonl.fun until the next deploy), `/token moodeng` or "who holds popcat" lists candidate tokens by mint (names are not unique; the mint is the identity), never a dossier; [Find a token by name](docs/LONG_TAIL.md#find-a-token-by-name-token-name). `/scout` is a read-only log of what changed between live scans, including then vs now for pools it logged as new (empty on a keyless server: `outcomes.state` is `no_live_data`; on anonl.fun followed pools stay "Not re-checked yet" until the next deploy). The same three core tools (`anonl_scan_pools`, `anonl_token_dossier` by `mint`, and `anonl_scout_log`) answer over MCP on anonl.fun and on a local server of `main`:

```bash
B=${B:-https://anonl.fun} # or http://127.0.0.1:3000 for a local server
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}' \
  | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["dataFreshness"], d["checksUsed"]); [print(r["pair"], "Not checked" if r["riskTag"] == "unchecked" else str(len(r["flags"])) + " of 6 flags") for r in d["rows"]]'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"anonl_token_dossier","arguments":{"mint":"EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"}}}' \
  | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["freshness"], len(d["candles"]), "candles", len(d["flags"]), "of 6 flags")'
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"anonl_scout_log","arguments":{"mode":"new"}}}' \
  | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["status"], d["scansCompared"], "scans compared,", len(d["events"]), "findings,", d["storageBackend"])'
```

On anonl.fun on 2026-12-07 they printed `Newest Solana pools live good_gt_score` with six live rows, `Token dossier · $WIF live 48 candles 0 of 6 flags` and `Scout log · newest Solana pools changes 3 scans compared, 2 findings, postgres`. On a keyless server they print `Solana pools · saved sample saved_sample good_gt_score` with six recorded rows from 2026-12-05 18:30 UTC, `Token dossier · saved sample (WIF) saved_sample 48 candles 0 of 6 flags` (the command asks for the WIF mint, so this is the saved WIF capture; keyless, any other mint returns `found: false` with `reason: "live_unavailable"` and no figures), and `Scout log · saved sample not_live 0 scans compared, 0 findings, memory`. The scout JSON also has `outcomes.state: "no_live_data"` (then vs now is not tracked without live CoinGecko data). With a server CoinGecko key the same commands return live rows, a dossier for the requested mint and a log of live comparisons. The scout agent (`bun run agent:scout -- --base "$B" --once`) calls the scan tool, diffs it against its last cycle and drafts a Board note; keyless, it prints "nothing to post". To attach Claude Code, Cursor or the MCP Inspector to anonl.fun or a local build, see [Connect an MCP client](docs/AGENT_DEMO.md#connect-an-mcp-client). For a live five-job outside-agent run using only `/llms.txt`, `/skill.md`, and `/api/mcp` (and the usability fixes it surfaced), see the [outside-agent field trial](docs/AGENT_FIELD_TRIAL.md). Flag rules, GT Score, caching, rate limits, the dossier's holders and traders section and the scout's posting rules: [Long-tail agent](docs/LONG_TAIL.md) · [Scout guide](docs/AGENT_SCOUT.md) · [Judge's evidence guide](docs/submission/JUDGING.md#long-tail-pool-scan)

## How CoinGecko API is used

CoinGecko is the evidence layer. `/scan` and MCP `anonl_scan_pools` call `/onchain/pools/megafilter` (`networks=solana`, `checks=good_gt_score`, `reserve_in_usd_min=5000`) then `/onchain/networks/solana/tokens/{address}/info` for authorities, honeypot flag, holders, top-10 share and the token's own GT Score. `/token` and `anonl_token_dossier` add pools, USD OHLCV, trades, and (Analyst plan and above) `top_holders`, `top_traders` and `holders_chart`. RWA cards use `/rwas/*`. Every market figure is `live`, `partly_saved` or `saved_sample` and credited "Data by CoinGecko API". Derived figures say "App-computed — not a CoinGecko field." [Full map](docs/COINGECKO.md) · [Scanner, scout and dossier](docs/LONG_TAIL.md)

## How Solana is used

Every scanned token is a Solana mint; mint and freeze authority are core checks. A cited call becomes a Solana Action/Blink (`X-Action-Version: 2.2.1` on Solana mainnet) with a Jupiter quote or a labelled saved estimate. `$ANONL` is mainnet Token-2022 mint `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i` with no liquidity pool and no price. Board access can return an x402 HTTP 402 on Solana; Raw Bin can prepare an unsigned memo transaction. Nothing in the app signs for you. [Full map](docs/SOLANA.md)

## Run locally

From a checkout with [Bun](https://bun.sh) (CI uses 1.4.5) and Node.js 20.9+ installed, run:

```bash
bun install
bun dev
```

Open [localhost:3000](http://localhost:3000) (`PORT=<n> bun dev` for another port). No `.env` file is needed: the keyless build answers with labelled saved CoinGecko samples and deterministic chat. In a second terminal while `bun dev` is running, `bun run demo:agent --read-only --base http://localhost:3000` runs the reference agent. The repository gate is `bun install`, `bun test`, `bun run typecheck`, `bun run lint` and `bun run build`; after a build, `bun run smoke` boots it keyless and runs the read-only deploy verifier, and `bun run qa:docs` checks Markdown links, anchors, scripts, backtick file paths and `/api/...` routes offline. Optional keys, the CI and QA scripts, `check:deploy` and the real-Postgres tests: [Running locally](docs/RUN_LOCALLY.md) · [Environment template](.env.example)

## Documentation

- [Long-tail agent](docs/LONG_TAIL.md): the `/scan` scanner, the scout agent and log, and the `/token` dossier, with every CoinGecko call, cache and limit.
- [CoinGecko API in AnOnL.fun](docs/COINGECKO.md): what each room shows, every endpoint family, the live Solana trade tape, tokenized-stock swap Blinks, the megafilter rule and the public market routes.
- [Solana in AnOnL.fun](docs/SOLANA.md): Jupiter quotes and Actions, the fee split, Universal Pay, Raw Bin memo anchoring and vault verification, and the flagship `$ANONL` Token-2022 mint `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i` with its transactions.
- [Agent discovery, Board access and storage](docs/AGENTS_AND_STORAGE.md): `/llms.txt`, `/skill.md`, the eight MCP tools, session keys, the storage table and the cross-instance event stream.
- [Screenshots](docs/SCREENSHOTS.md): the chat-to-Board GIF and the desktop and mobile gallery.
- [Judge's evidence guide](docs/submission/JUDGING.md) · [Submission answers](docs/submission/SUBMISSION.md) · [90-second pitch](docs/submission/PITCH.md) · [Reference agent transcripts](docs/AGENT_DEMO.md) · [Scout evidence](docs/submission/SCOUT_EVIDENCE.md) · [QA report](docs/qa/QA_REPORT.md) · [Deploy checklist](docs/submission/CHECKLIST.md) · [Judge cold read](docs/submission/JUDGE_COLD_READ.md) · [Third cold read](docs/submission/JUDGE_COLD_READ_3.md) · [Fourth cold read](docs/qa/COLD_READ_4.md)
