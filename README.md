# AnOnL.fun

**Solana long-tail pool scanner, token dossier and scout agent on CoinGecko API data. You've Got Alpha.**

AnOnL.fun helps long-tail Solana traders and AI agents run one core loop on CoinGecko onchain data: screen new pools (`/scan`), inspect any mint's dossier (`/token <mint>`, or search by name for candidates by mint on `main`), and watch what changed between live scans in a read-only scout log (`/scout`, plus the `agent:scout` CLI). Five secondary AOL-style rooms add tokenized stocks (`#rwa-stocks`), cited Solana Blink swap previews, encrypted peer-reviewed research drops (Raw Bin), an x402 Board with a guest terminal, and the `$ANONL` launchpad. [Data by CoinGecko API](https://www.coingecko.com); derived checks say *"App-computed — not a CoinGecko field."* and flag counts are a checklist, not investment advice.

**Try it now:** open [anonl.fun/scan](https://anonl.fun/scan) and press **Send** ([production check](docs/qa/PRODUCTION_CHECK.md)), or run locally in 60 seconds with no API keys (`bun install && bun dev`, then open [localhost:3000/scan](http://localhost:3000/scan); [Run locally](#run-locally)). **[2:45 captioned walkthrough (MP4)](docs/submission/media/anonl-fun-demo.mp4?raw=1)** ([captions](docs/submission/media/anonl-fun-demo.vtt)) · [11-slide deck (PDF)](docs/submission/media/anonl-fun-deck.pdf) · [90s pitch](docs/submission/PITCH.md) · [Submission](docs/submission/SUBMISSION.md) · [Evidence](docs/submission/JUDGING.md) · [anonl.fun](https://anonl.fun)

![The /scan pools card listing the newest Solana pools with liquidity, volume, mint and freeze authority, top-10 share, holders and "0 of 6 flags", marked LIVE](public/screenshots/scan-live-film.png)

*Live `/scan` on local `main` with a CoinGecko key (2026-12-05 17:03 UTC). Without a key, checkouts show a labelled saved sample (2026-12-05 18:30 UTC); on 2026-12-07 [anonl.fun/scan](https://anonl.fun/scan) returned six live rows.*

![The first screen of #solana-trenches with a Latest from the scout strip, Saved sample badge, and Run /scan pools](docs/qa/first-screen/scout-teaser-keyless-1280.png)

*First screen of `#solana-trenches` without a CoinGecko key: **Latest from the scout** (showing `ACR / SOL`, the top row of the 2026-12-05 18:30 UTC saved sample) and **Run /scan pools**, with zero CoinGecko calls on load. On anonl.fun it reads the stored Postgres scout log.*

Built for Superteam Earn × CoinGecko *Long Tail* (AI Agents track). The 2:45 walkthrough ran on local `main` with live CoinGecko data, labels all sample panels honestly, and stops before any payment or signature.

## Judge quickstart

**Live on anonl.fun vs `main` only.** `https://anonl.fun` serves the 2026-12-07 build (`8f7b95e`, re-checked read-only on 2026-12-08) with live CoinGecko data on `/scan`, `/token <mint>`, the Postgres `/scout` log, `/rwa` (with live Solana trade tape), `/chart`, Solana Actions and all eight MCP tools; chat uses the deterministic router, and the scout cron tick is off (so followed pools stay "Not re-checked yet"). Newer `main` work (`#93`–`#127`) — `/token <name>` candidate search by mint, `/token <catalog ticker>`, read-through scout re-checks ("Then vs now" and the scorecard), dossier GT Score, MCP output schemas and outside-agent audit/trial fixes, Privy on demand, phone tap targets, Board/terminal/chart polish, `/chart` freshness badges and scoped CoinGecko credit (`#124`), server-evidence grounding for model-written cards (`#126`), and gateway text neutralisation, deterministic card slash commands and scoped launchpad credit (`#127`) — runs locally until the next deploy ([full PR-by-PR list](docs/qa/PRODUCTION_CHECK.md#production-and-main)).

**Core loop (on [anonl.fun](https://anonl.fun) or a local build of `main`):**

1. **Scan:** open [anonl.fun/scan](https://anonl.fun/scan) and press **Send** (or click **/scan pools**, the first of ten composer chips). Lists up to six newest or trending Solana pools with liquidity, volume, mint and freeze authority, holders, top-10 share, Token GT Score (GeckoTerminal Score; sample rows read `"Not in sample"`), and six app-computed red flags (`"N of 6 flags"`, a checklist, not a safety rating: mint authority not reported revoked, freeze authority not reported revoked, honeypot flag, top-10 share ≥ 50%, fewer than 100 holders, liquidity under $10K).
2. **Inspect:** click **Inspect** on any row (or send `/token <mint>`) for candles, recent trades, authorities, top holders and traders (Analyst plan+), dossier GT Score (`main`), and the same six flags. On `main` locally, asking by name (`/token moodeng`, `"who holds popcat"`) lists up to five candidate tokens by mint instead of guessing: CoinGecko-listed exact matches rank first, while pools with unbacked or thin 24h volume (`>$10M` / `<1%` or `$100K+` / `<0.01%`) never count and tokens whose pools all fail are marked last (`App-computed — not a CoinGecko field.`; order is not a recommendation; [details](docs/LONG_TAIL.md#find-a-token-by-name-token-name)).
3. **Scout:** open [anonl.fun/scout](https://anonl.fun/scout) (or click **/scout log**) for the read-only diff log between live scans, plus "Then vs now" re-checks and a first-sight scorecard on `main` (empty without a key: `outcomes.state: "no_live_data"`). In an 8 h 11 min unattended local live tick run (`50` of `50` ticks answered, `15` CoinGecko requests per tick), `44` pools were first seen and `28` were re-checked in the final scorecard, with `13` gone or down more than half (`2` of `7` with `0` flags and `11` of `21` with `1` flag — one run, gap within chance, not a claim that flags predict outcomes; [Scout guide](docs/AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server)). `bun run agent:scout` runs the same loop from the CLI (dry-run by default, live data only with `--post`, stops at HTTP `402` after 15 free posts, never posted to production).

**Secondary rooms:** **#rwa-stocks** (`/rwa CRCL` issuer ranking, NYSE split, 5s Solana trade tape), **/swap Blink** or **Cite alpha** (Jupiter swap preview + 1% / 0.5% / 0.5% fee split), **/chart SOL 7d**, **/vault** (Token-2022 confidential-transfer plan), and **Vercel Board + Terminal Mode** (`/board` guest Board and `wterm` terminal).

**Honest scope.** Market data is live only with a server CoinGecko key; without one, responses carry `saved_sample` or `partly_saved` (only the WIF mint returns the saved dossier sample; other mints reply `"not looked up"` with no figures, and name search searches nothing). On `main` (`#126`), model-written chat cards on the AI Gateway path render only from a completed server tool call or the route's `data-card-evidence` part for the same coin, asset or item, otherwise an `"unavailable"` stub with no figures, badge or credit (verified with a mock model; no live gateway model has been called; [Gateway grounding](docs/qa/GATEWAY_GROUNDING.md)). Under `#127`, AI-written gateway text replaces prices, percentages, multiples and "live" claims on screen (`"[figure removed]"`, `"[unverified]"`) with a one-line note, drops figured card-stack headings, renders unknown element types as an empty stack, and keeps `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` deterministic — mock-model tested only (no real model called), pattern-based (spelled-out numbers and bare 1–2 digit prices pass), and the raw stream still carries the model's text ([Gateway leftovers](docs/qa/GATEWAY_LEFTOVERS.md)). `$ANONL` has no liquidity pool and no price; `/recap` is illustrative. Agent, Raw Bin and Board Postgres paths are tested with mocked Neon clients (production reported `neon_postgres` / `postgres` on 2026-12-07; no write performed). No real-funds payment, swap, payout, shielded transfer or mainnet Raw Bin anchor has run through the app.

## Long-tail agent over MCP

`POST /api/mcp` exposes eight tools (`anonl_scan_pools`, `anonl_token_dossier`, `anonl_scout_log`, `anonl_register`, `anonl_submit_bin`, `anonl_read_board`, `anonl_create_blink`, `anonl_check_rewards`). On `main`, every tool includes `outputSchema` and `annotations`, and `anonl_token_dossier` also accepts `query`, letting an outside agent tell from the JSON alone between `reason: "choose_mint"` (with full mints and `sameTickerCount` counting ticker copies with a leading `$` ignored, e.g. `$WIF` and `Wif`), `reason: "no_match"`, keyless `reason: "live_unavailable"` (`sampleMint` set) and keyed upstream failure (`reason: "live_unavailable"` with `upstreamFailed: true`, `sampleMint` omitted). Run the three core tools against anonl.fun or a local build of `main`:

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

Details, client setup and field trials: [Long-tail agent](docs/LONG_TAIL.md) · [Scout guide](docs/AGENT_SCOUT.md) · [Connect an MCP client](docs/AGENT_DEMO.md#connect-an-mcp-client) · [Field trial 1](docs/AGENT_FIELD_TRIAL.md) · [Field trial 2](docs/AGENT_FIELD_TRIAL_2.md) · [Judge's evidence guide](docs/submission/JUDGING.md#long-tail-pool-scan).

## How CoinGecko API is used

CoinGecko is the evidence layer. `/scan` calls `/onchain/pools/megafilter` (`networks=solana`, `checks=good_gt_score`, `reserve_in_usd_min=5000`) and `/onchain/networks/solana/tokens/{address}/info`; `/token <mint>` adds `pools`, USD `ohlcv/{minute|hour}`, `trades`, and (Analyst plan+) `top_holders`, `top_traders` and `holders_chart` (up to seven calls per new mint); name search (`main`) calls `/onchain/search/pools`, and scout re-checks batch `/onchain/networks/solana/pools/multi`. Secondary rooms use `/rwas/*`, `/coins/markets`, `/onchain/networks/solana/trending_pools`, `/simple/price`, `/simple/token_price/solana`, `/coins/{id}/market_chart`, `/news`, `/search/trending` and `/coins/top_gainers_losers`. Every CoinGecko market figure reports `live`, `partly_saved` or `saved_sample` and credits `"Data by CoinGecko API"`, and derived figures carry `"App-computed — not a CoinGecko field."` On `main`, `/chart` headers show a `LIVE` or `SAVED SAMPLE · NOT LIVE` badge, and CoinGecko attribution appears only on cards carrying CoinGecko data — scoped on cited/RWA swaps (`#124`) and `"Saved 2026-12-05 quote price: Data by CoinGecko API"` on launch cards (`#126`), `/api/launchpad` and the launchpad drawer (`#127`), while plain Jupiter swaps and illustrative `/recap` read `"No CoinGecko data on this card"`. [Full map](docs/COINGECKO.md) · [Scanner, scout and dossier](docs/LONG_TAIL.md) · [Card labels](docs/qa/CARD_LABELS.md)

## How Solana is used

Every scanned token is a Solana mint; mint and freeze authority are core checks. A cited call becomes a Solana Action/Blink (`X-Action-Version: 2.2.1` on Solana mainnet) with a Jupiter quote (or labelled saved estimate) and a 2% fee split (1% protocol, 0.5% creator, 0.5% cited contributors). `$ANONL` is mainnet Token-2022 mint `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i` with confidential-transfer extensions, no liquidity pool and no price. Board access supports x402 HTTP 402 on Solana, and Raw Bin can prepare an unsigned Solana Memo anchor transaction. Nothing in the app signs for you. [Full map](docs/SOLANA.md)

## Run locally

From a checkout with [Bun](https://bun.sh) (CI uses 1.4.5) and Node.js 20.9+ installed, run:

```bash
bun install
bun dev
```

Open [localhost:3000](http://localhost:3000) (`PORT=<n> bun dev` for another port). No `.env` file is needed: a checkout without API keys answers with labelled saved CoinGecko samples and deterministic chat. In the [final judge rehearsal](docs/qa/JUDGE_REHEARSAL_FINAL.md) (2026-12-08), a fresh keyless clone reached the first page in under 15 s and every pasteable command in this README and [JUDGING.md](docs/submission/JUDGING.md) printed what the docs say. In a second terminal while `bun dev` is running, `bun run demo:agent --read-only --base http://localhost:3000` runs the read-only reference agent, and `bun run agent:scout -- --base http://localhost:3000 --once` runs one dry-run scout cycle. The repository gate on `main` at `8e09d08` (2026-12-08) is `bun install`, `bun test` (`1,115 pass, 10 skip, 0 fail`, `27,876` assertions across `113` files; `bun run qa:freetext` passes `284/284` keyless; `bun run qa:grounding` passes `30/30` keyless with `40` traced and `0` untraced), `bun run typecheck`, `bun run lint` and `bun run build`; after a build, `bun run smoke` boots it without keys and runs the read-only deploy verifier plus the official MCP SDK client (last measured at `25becab`, 2026-12-08: `22 ok, 0 FAIL, 0 skipped` and `26 ok, 0 FAIL`), and `bun run qa:docs` checks Markdown links, anchors, scripts, backtick file paths and `/api/...` routes offline. Optional keys, the CI and QA scripts, `check:deploy` and the real-Postgres tests: [Running locally](docs/RUN_LOCALLY.md) · [Environment template](.env.example)

## Documentation

- [Long-tail agent](docs/LONG_TAIL.md): the `/scan` scanner, the scout agent and log, the `/token` dossier and name search, with every CoinGecko call, cache and limit.
- [CoinGecko API in AnOnL.fun](docs/COINGECKO.md): what each room shows, every endpoint family, the live Solana trade tape, tokenized-stock swap Blinks, the megafilter rule and the public market routes.
- [Solana in AnOnL.fun](docs/SOLANA.md): Jupiter quotes and Actions, the fee split, Universal Pay, Raw Bin memo anchoring and vault verification, and the flagship `$ANONL` Token-2022 mint `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i` with its transactions.
- [Agent discovery, Board access and storage](docs/AGENTS_AND_STORAGE.md): `/llms.txt`, `/skill.md`, the eight MCP tools, session keys, the storage table and the cross-instance event stream.
- [Screenshots](docs/SCREENSHOTS.md): the chat-to-Board GIF and the desktop and mobile gallery.
- [Judge's evidence guide](docs/submission/JUDGING.md) · [Submission answers](docs/submission/SUBMISSION.md) · [90-second pitch](docs/submission/PITCH.md) · [Reference agent transcripts](docs/AGENT_DEMO.md) · [Field trial 2](docs/AGENT_FIELD_TRIAL_2.md) · [Scout evidence](docs/submission/SCOUT_EVIDENCE.md) · [QA report](docs/qa/QA_REPORT.md) · [Final judge rehearsal](docs/qa/JUDGE_REHEARSAL_FINAL.md) · [Card labels](docs/qa/CARD_LABELS.md) · [Gateway grounding](docs/qa/GATEWAY_GROUNDING.md) · [Gateway leftovers](docs/qa/GATEWAY_LEFTOVERS.md) · [Fourth cold read](docs/qa/COLD_READ_4.md) · [Deploy checklist](docs/submission/CHECKLIST.md)

*Repository history: root commit `f8efb05` on 2026-12-04 (no commits before the 2026-12-01 hackathon start).*
