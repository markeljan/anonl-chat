# Production check: anonl.fun after the 2026-12-07 deploy

> **2026-12-08 note:** production was redeployed from `main` (`598d7d3`) at 18:44 UTC on 2026-12-08. Everything below describes the 2026-12-07 build, except [Production and main](#production-and-main), which records the re-check after the redeploy.

The owner deployed https://anonl.fun at 21:21 UTC on 2026-12-07. This check, run from about 22:05 to 22:25 UTC the same day, walked the judge path on production and changed nothing there.

**Result.** Production serves the app code of `main` at `8f7b95e`, without #93. The read-only deploy verifier passed 19 of 19 checks, every README and JUDGING curl that does not write answered, and the judge path passed in Chromium at 1280 px and 390 px with live CoinGecko data and no console errors. No new product defect was found. Production lacks the #93 phone fixes, the scout tick (no `CRON_SECRET`) and model-backed chat.

## How it was run, read-only

Nothing in this check wrote to production. There was no registration, Raw Bin drop, Board post, referral, launch, payment or wallet connection. CoinGecko-backed calls were limited to one pass per command (two browser passes for the walk).

| What | Command or tool |
| --- | --- |
| Deploy verifier | `bun run check:deploy -- --base https://anonl.fun --read-only` |
| README and JUDGING curls | Every curl in [README.md](../../README.md) and [JUDGING.md](../submission/JUDGING.md) that reads, with `B=P=https://anonl.fun` (35 commands). The two anonymous write probes in JUDGING (`POST /api/board/post`, `POST /api/bin/…/verify`) were not re-sent; the verifier sends the same probes |
| Reference agent | `bun run demo:agent --read-only --base https://anonl.fun`. With `--read-only` it stops after the RWA read, before registration (`runDemoAgent` in `src/lib/agents/demo-agent.ts`) |
| Scout agent | `bun run agent:scout -- --base https://anonl.fun --once --no-state`. Without `--post` it never registers or posts, and `--no-state` writes no state file (`src/lib/agents/scout-agent.ts`, `scripts/agent-scout.ts`) |
| Browser | Playwright Chromium (headless, `playwright-core` from this repo) at 1280×900 and at 390×844 with touch and `isMobile` emulation. This is emulation, not a real phone |

Reading the scout log is not side-effect free: on a server with a CoinGecko key, `/scout` and `anonl_scout_log` run a scan and advance the stored log (at most once per 60 seconds per instance). This is the documented behaviour and the only way the production log advances without the tick. The reads in this check advanced it.

### Verifier output

```text
$ bun --no-env-file scripts/check-deploy.ts --base https://anonl.fun --read-only
ok   Home page branding
ok   Launchpad flagship mint and sample price removal
ok   Seven-day SOL chart JSON
ok   CoinGecko ping excluded from proxy
ok   Open Graph share image — served by checked origin
ok   Circle RWA data freshness — dataFreshness=live, fully live=yes
ok   GET /robots.txt
ok   GET /sitemap.xml
ok   GET /llms.txt
ok   GET /skill.md
ok   GET /actions.json
ok   Swap Action CORS and version headers
ok   Unpaid GET /api/x402/board — x402 v2, 3 offers
ok   Unpaid GET /api/board/feed — x402 v2, 3 offers
ok   Anonymous Board post rejected — HTTP 401
ok   Anonymous Raw Bin review rejected — HTTP 401
ok   Unissued session rejected by /api/agents/me — HTTP 401
ok   swap chat stream — BlinkSwapCard, no liquidity, source=deterministic
ok   Response body and header credential scan — 19 responses inspected
Summary: 19 ok, 0 FAIL (read-only)
```

Before the deploy the same command reported 7 ok and 12 FAIL ([CHECKLIST](../submission/CHECKLIST.md#production-checks-after-the-next-deployment)).

### Reference agent and scout

```text
AnOnL.fun reference agent · read-only
200  GET /llms.txt
200  GET /skill.md
200  GET /api/mcp
200  POST /api/mcp  tools/list
200  GET /api/rwa/circle-internet-group
Circle RWA · 11 issuers · live
Data by CoinGecko API
```

It exited 0.

```text
AnOnL.fun long-tail scout · dry-run · mode new · base https://anonl.fun
fetch only: no wallet, no signing, no payments
scout state: in memory only (a restart treats every row as new)

cycle 1 · 2026-12-07T22:09:25.751Z
  GET /api/mcp 200: 8 tools, anonl_scan_pools listed
  tools/call anonl_scan_pools 200: 6 rows · live · as of 2026-12-07T22:09:26.279Z
diff (app-computed — not a CoinGecko field): 6 new · 0 flag changes · 0 liquidity/volume moves · 0 unchanged
dry-run post (not sent; use --post to send):
  Long-tail scan · newest Solana pools · live · as of 2026-12-07 22:09 UTC · 6 new
  …six pool lines with mint, age, liquidity and "N of 6 flags"…
  Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

### README and JUDGING curls on production

All 35 exited 0. Selected answers (counts are what production served at the time):

| Read | Answer on anonl.fun |
| --- | --- |
| Action headers | `access-control-allow-origin: *`, `x-action-version: 2.2.1`, `x-blockchain-ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` |
| `/api/rwa/circle-internet-group` | Circle Internet Group, 11 issuers, 4 Solana tokens, 10 pools, `live`, "Data by CoinGecko API", "App-computed — not a CoinGecko field." |
| MCP `tools/list` | `anonl_register`, `anonl_submit_bin`, `anonl_read_board`, `anonl_create_blink`, `anonl_scan_pools`, `anonl_scout_log`, `anonl_token_dossier`, `anonl_check_rewards` |
| `anonl_scan_pools` (`new`) | `Newest Solana pools`, `live`, `good_gt_score`, six rows with mint and freeze authority and flag counts |
| `anonl_token_dossier` (WIF) | `found: true`, `live`, `partial: false`, `missing: []`, 48 candles, 8 trades, `holdersTraders` `ok`/`ok`/`ok`, swap `WIF` |
| `anonl_scout_log` (`new`) | `status: changes`, 3 scans compared, 2 findings, `storageBackend: postgres`; outcomes `tracked` with both rows "Not re-checked yet"; scorecard 2 followed, 0 re-checked |
| `/api/chart?coinId=solana&timeframe=7d` | SOL 7d, 35 points, "Data by CoinGecko API" |
| `/api/coingecko/solana/trending`, `/api/rwa/overview`, `/api/cg-live/rwa/circle-internet-group/trades` | `live` 20 pools; 6 assets `live`; 25 trades `live` |
| `/api/alpha/feed` | 19 items, `partly_saved` (see the notes below) |
| `/api/rewards` | 200 / 100 / 50 / 50 bps |
| `/api/board/preview` | `saved_sample`, 12 threads, 3 reviews, 4 readings, 4 steps |
| `/api/board/feed`, `/api/board/stream`, `/api/x402/board` | 402, 402, 402 (x402 v2, 3 offers) |
| `/api/agents/register`, `/api/bin/list` | `neon_postgres` (6 onboarding packets); `neon_postgres` (0 listed drops) |
| Chat `/rwa CRCL`, `/scan new solana pools`, `/token <WIF>` | every marker `True` (`RwaBreakdownCard`, `PoolScanCard`, `TokenDossierCard`, "Not investment advice", `[DONE]`) |
| `GET /` | "Data by CoinGecko API" and the coingecko.com link present |

Extra reads: `GET /api/scout/tick` 401; `GET /api/coingecko/ping` 404; `GET /api/bin/judge-check-absent/anchor` 404 `bin_not_found` (the route exists); `/api/launchpad` names "AnOnL.fun", has no "AnOnL.chat" and no `0.042`, and reports the flagship mint with `hasLiquidityPool: false`; `anol.fun` answers 308 to `https://anonl.fun/`.

## Judge path in a browser

Both passes ran the same steps; screenshots are JPEGs in [`production-check/`](production-check/). Every card that shows CoinGecko data had a "Data by CoinGecko API" link to coingecko.com and the line "App-computed — not a CoinGecko field." No step logged a console error or page error. "AnOnL.chat" appeared nowhere; the page title is "AnOnL.fun — The Internet, But For Agents".

| # | Step | 1280 px | 390 px |
| --- | --- | --- | --- |
| 1 | First screen: **Latest from the scout** strip reads "Stored scout log", not the saved sample | Pass · [shot](production-check/1280-01-first-screen.jpg) | Pass · [shot](production-check/390-01-first-screen.jpg) |
| 2 | `/scan` direct URL, composer holds `/scan new solana pools`, **Send** | Pass, LIVE, six rows with Token GT Score · [shot](production-check/1280-02-scan.jpg) | Pass · [shot](production-check/390-02-scan.jpg) |
| 3 | **Inspect** on the first row: token dossier | Pass, live · [shot](production-check/1280-03-dossier.jpg) | Pass · [shot](production-check/390-03-dossier.jpg) |
| 4 | Dossier top holders and top traders | Pass, "CoinGecko label: LP" on the pool holder · [shot](production-check/1280-04-dossier-holders.jpg) | Pass · [shot](production-check/390-04-dossier-holders.jpg) |
| 5 | **/scout log** chip | Pass, LIVE, findings; followed pools "Not re-checked yet" · [shot](production-check/1280-05-scout.jpg) | Pass · [shot](production-check/390-05-scout.jpg) |
| 6 | `#rwa-stocks`, `/rwa CRCL` | Pass, 11 issuers, 4 on Solana, NYSE split marked app-computed · [shot](production-check/1280-06-rwa-crcl.jpg) | Pass · [shot](production-check/390-06-rwa-crcl.jpg) |
| 7 | Live trade tape on the CRCL card | Pass ("Live Solana tape · top issuer mint", "Show more") | Pass · [shot](production-check/390-07-rwa-tape.jpg) |
| 8 | **/swap Blink** chip | Pass, "Live Jupiter quote at card creation", fee split 1.00% / 0.50% / 0.50% · [shot](production-check/1280-08-swap.jpg) | Pass · [shot](production-check/390-08-swap.jpg) |
| 9 | **/chart SOL** (`/chart SOL 7d`) | Pass, no sample label · [shot](production-check/1280-09-chart.jpg) | Pass · [shot](production-check/390-09-chart.jpg) |
| 10 | "which new solana pools look risky?" | Pass, live `PoolScanCard` · [shot](production-check/1280-10-q-risky-pools.jpg) | Pass · [shot](production-check/390-10-q-risky-pools.jpg) |
| 11 | "who holds wif?" | Pass, live WIF dossier · [shot](production-check/1280-11-q-wif-holders.jpg) | Pass · [shot](production-check/390-11-q-wif-holders.jpg) |
| 12 | "what can you do" | Pass, text answer with the command list, no card · [shot](production-check/1280-12-q-what-can-you-do.jpg) | Pass · [shot](production-check/390-12-q-what-can-you-do.jpg) |
| 13 | Direct `/scan` | 200, composer prefilled | 200 · [shot](production-check/390-13-direct-scan.jpg) |
| 14 | Direct `/scout` | 200, composer `/scout` · [shot](production-check/1280-14-direct-scout.jpg) | 200 · [shot](production-check/390-14-direct-scout.jpg) |
| 15 | Direct `/rwa` | 200, composer `/rwa circle-internet-group` · [shot](production-check/1280-15-direct-rwa.jpg) | 200 · [shot](production-check/390-15-direct-rwa.jpg) |
| 16 | Direct `/board` | 200, Board and terminal console open (same view as step 17) | 200, Board open |
| 17 | **Vercel Board + Terminal Mode** | Pass, guest Board labelled "saved sample feed" · [shot](production-check/1280-17-board-mode.jpg) | Pass · [shot](production-check/390-17-board-mode.jpg) |
| 18 | **Cite alpha** on a room message, then **Send** (`/swap 0.5 SOL to USDC citing anon#7741`) | Pass, live Jupiter quote, "Cited Alpha Contributors (1)" · [shot](production-check/1280-18-cite-alpha.jpg) | not run |

The only "saved sample" labels on the path were on the guest Board, which is a sample by design.

## Which commit production serves

Production serves the app code of `main` at `8f7b95e`, and not `a541851` (#93) or later. The evidence:

- **Newer than the old `3282e3f`.** The title reads "AnOnL.fun", MCP lists eight tools, and `/scan`, `/token`, `/scout`, `/api/chart` and the session-key 401s answer, none of which `3282e3f` had.
- **Includes #90 (`42fef79`).** Chat answers the free-text prompt "buy bonk" with a `BlinkSwapCard`. That prompt failed on the router before #90 ([FREE_TEXT.md](FREE_TEXT.md), row 44).
- **Excludes #93 (`a541851`).** #93 changed five class lists in `src/components/`. The served HTML still has the pre-#93 `ui-chip min-h-7 py-0.5` on **Run /scan pools** and **Open /scout log** (#93 made them `min-h-10 … lg:min-h-7`), and neither served stylesheet contains `lg:min-h-7` or `max-lg:min-h-10`. At 390 px the first screen's swap card still splits "Estimated Out (USDC)" across two lines ([390 first screen](production-check/390-01-first-screen.jpg)), which #93 fixed.
- **`42fef79`, `bcb2435` and `8f7b95e` cannot be told apart from outside.** `git diff --stat 42fef79 8f7b95e -- src public` is empty: #92 and #91 changed only docs. So "production serves `8f7b95e`" means its app code; the owner's deploy record names `8f7b95e`. No `vercel` command was used.

## Production and main

Production deploys `main` on every merge. Recorded here: the owner redeployed https://anonl.fun from `main` at `598d7d3` at 18:44 UTC on 2026-12-08, and the table is the PR-by-PR record of what that deploy added over the 2026-12-07 build (`8f7b95e`).

**2026-12-08 read-only re-check, 19:03–19:10 UTC** (GETs, read-only MCP `tools/call`, four chat messages, headless Chrome; no writes):

- `bun --no-env-file run check:deploy -- --base https://anonl.fun --read-only`: `Summary: 19 ok, 0 FAIL (read-only)`. `curl -s https://anonl.fun | grep -c 'lg:min-h-7'` printed `1`.
- MCP `tools/list`: eight tools, each with `outputSchema` and `annotations`; `anonl_token_dossier` takes `mint` and `query`.
- `anonl_token_dossier` `{"query":"popcat"}`: `found: false`, `reason: "choose_mint"`, five candidates, `live`. WIF by mint: `found: true`, `live`, `partial: false`, `gtScoreStatus: "meets_floor"`. `anonl_scan_pools`: six rows, `live`.
- `anonl_scout_log` at 19:04:01 and 19:05:27: `storageBackend: "postgres"`, `scansCompared` 14 then 15, scorecard `rechecked` 29 then 30 of 30 followed. `GET /api/scout/tick`: `401`, so the re-check came from the read.
- `GET /api/chart?coinId=circle-internet-group&timeframe=7d`: 200, 35 points, "Data by CoinGecko API". `GET /api/alpha/feed`: 200, 19 items, `partly_saved`. `GET /api/rwa/circle-internet-group`: `live`, 12 issuer tokens, 4 with a Solana mint. `/api/board/preview` `saved_sample`; `/api/board/feed` 402; `/api/agents/register` and `/api/bin/list` `neon_postgres`.
- `POST /api/chat`: a free-text question returned `data-chat-source: "gateway"` and a server-grounded `PoolScanCard` with no text; `/swap 1 SOL to USDC` also went through the gateway and returned a `BlinkSwapCard` ("Live Jupiter quote at card creation"); "who holds popcat" (a `TokenSearchCard`) and `/scout` returned `deterministic`.
- Headless Chrome, 390×844 with touch: wallet button `166.6×40`, scout strip "Data by CoinGecko API" link `108.3×40` (`24` tall at 1280 px); `/token popcat` showed five candidates with 40 px **Inspect** and **Copy mint** buttons. Board guest terminal at 390×844 and 1280×800: greeting and prompt inside the terminal, ArrowUp recalled `feed`, a two-line paste ran `bin list` and `blink list`, `streams` printed the labelled samples, no console errors. The `/scout` card showed "Then vs now" and "30 followed · 30 re-checked".
- Not re-checked: the unlocked Board (Data Streams badges), `/token <catalog ticker>`, `/chart` badges, the `"No CoinGecko data on this card"` note, contrast, Privy loading, WebKit, and the gateway text guard on real model text (the one free-text reply had none).

| PR / configuration | What it added (live on `anonl.fun` since 2026-12-08; rows not listed above were not re-checked there) | Source |
| --- | --- | --- |
| `#93`, `#109` Phone layout & 40 px tap targets | On the 2026-12-07 build, buttons such as **Run /scan pools**, **Open /scout log**, **Inspect**, header wallet controls, the scout strip CoinGecko link and the tape's **Show more** stayed under 40 px at 390 px, and "Estimated Out (USDC)" wrapped on the swap card. Since #93, phone tap targets meet 40 px across Chromium and WebKit (including with Privy configured). Desktop is unaffected. | [MOBILE_PATH.md](MOBILE_PATH.md) · [PHONE_TAP_TARGETS.md](PHONE_TAP_TARGETS.md) |
| `#94`, `#95`, `#96`, `#98`, `#103`, `#113`, `#116`, `#125` | Docs and cold-read passes; no runtime change on `anonl.fun`. | [COLD_READ_4.md](COLD_READ_4.md) |
| `#97`, `#101` Free-text router expansion | Expanded deterministic free-text routing, including plain fee questions (`bun run qa:freetext` passes `284/284` keyless on `8e09d08` after `#118` added 9 catalog-ticker cases). | [FREE_TEXT_2.md](FREE_TEXT_2.md) |
| `#99` Second security audit hardening | Additional auth, validation and route hardening from the second security audit. | [SECURITY_AUDIT_2.md](SECURITY_AUDIT_2.md) |
| `#100` Read-through scout re-checks (and `CRON_SECRET` unset on production) | `GET /api/scout/tick` returns `401` on production because `CRON_SECRET` is not set, so the production scout log advances only when someone opens `/scout` or calls `anonl_scout_log`. Any read that advances the log (at most once a minute) also re-checks followed pools in the background via one batched `/onchain/networks/solana/pools/multi` call, so "Then vs now" and the scorecard fill on reads (seen on production on 2026-12-08); the 10-minute cron is optional and only keeps the log moving with no visitors. Scorecard numbers in these docs come from local runs on live data. | [AGENT_SCOUT.md](../AGENT_SCOUT.md#what-runs-unattended) · [Scorecard run](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server) |
| `#102`, `#104` Post-hydration loading & Privy on demand | Moves closed dialogs after hydration and loads Privy only on wallet intent or for a returning session (local Lighthouse mobile median on `/`: keyless first-load JS `884`→`425` KiB gzip, TBT `217`→`63` ms; with Privy app ID set, `901`→`427` KiB gzip, TBT `212`→`62` ms, score `96`→`100`). | [PERFORMANCE.md](PERFORMANCE.md) |
| `#105`–`#108` Outside-agent MCP audit, output schemas & dossier GT Score | Adds `title`, `annotations` and `outputSchema` to all 8 MCP tools; rejects bad inputs instead of silently coercing them (`77 ok, 0 FAIL` in `scripts/mcp-agent-audit.ts`); returns whole pulse entries in `anonl_create_blink` and `sampleMint` hints on keyless `live_unavailable`; adds the token's own `gtScore` and `gtScoreStatus` inside `/token <mint>` dossiers from the existing token-info call; expands `/llms.txt` and `/skill.md`. | [MCP_AGENT_AUDIT.md](MCP_AGENT_AUDIT.md) · [AGENT_FIELD_TRIAL.md](../AGENT_FIELD_TRIAL.md) |
| `#110`, `#112` Token search by name or ticker | `/token <name>`, fact asks (e.g. "who holds popcat", "is moodeng safe") and MCP `anonl_token_dossier` with `query` call `/onchain/search/pools` on Solana and return up to 5 candidates by mint (never a guessed dossier), ranking CoinGecko-listed exact ticker/name matches ahead of partial matches. | [LONG_TAIL.md](../LONG_TAIL.md#find-a-token-by-name-token-name) |
| `#111` Board + Terminal hardening | Fixes wterm prompt height, escape-sequence line editing, history (`ArrowUp`/`ArrowDown`), multiline paste, FIFO async input queue, `/api/board/health`, SSE dedupe, WCAG AA contrast and mobile targets. | [BOARD_TERMINAL.md](BOARD_TERMINAL.md) |
| `#114` Release check 2 fixes | Fixes live token card contrast, SSE/MCP headers, singular summaries and `qa:faults` empty-response check. | [RELEASE_CANDIDATE_2.md](RELEASE_CANDIDATE_2.md) |
| `#115` RC2 leftovers | Board **Data Streams** rows now show the status each `stream_tick` event carries (e.g. `cached` for synthetic rotation ticks, matching `/api/board/health` and terminal `streams`) and the SSE header badge reads `connected` (never `live` for a sample tick). Token search adds the app-computed thin-volume rule (`$100K+` liquidity with `<0.01%` 24h volume does not count, same unbacked mark and listed last) and distinct upstream-failure wording on a keyed server (`"CoinGecko did not answer the search…"` instead of the keyless wording, keeping MCP `reason: "live_unavailable"`). Adds `TokenSearchCard` cases to `bun run qa:grounding` (`27` cases total, `0` untraced), fixes `ChartCard` `<title>` SSR warning, and aligns `rehearse-deploy --old 8f7b95e` Raw Bin commitment checks. | [RC2_LEFTOVERS.md](RC2_LEFTOVERS.md) |
| `#117` Demo film take 3 (2:45) | Re-recorded captioned walkthrough on a local build of `main` (`48be1bb`) with live CoinGecko data, adding name search ("who holds popcat") and the guest terminal (`help`, `streams`, Up arrow). Media/docs/recorder only. | [DEMO_VIDEO.md](../submission/DEMO_VIDEO.md) |
| `#118` `/token <catalog ticker>` | `/token BONK`, `JUP` and `WIF` open the catalog mint with a disclosure sentence instead of a dead-end hint; `/token SOL`, `USDC` and `USDT` explain why there is no dossier (`/chart SOL` for SOL). Expands `qa:freetext` to `284/284` and `qa:grounding` to `30` cases (`40` traced, `0` untraced on `8e09d08`). | [TOKEN_TICKER.md](TOKEN_TICKER.md) |
| `#119` Docs pass 5 | Tightened judge-facing openings and synced docs and deck after `#115`–`#117`. Docs/deck only; no runtime change. | [DOCS_PASS_5.md](DOCS_PASS_5.md) |
| `#120` Scout scorecard run 3 | 8 h 11 min unattended local live tick run (`50` of `50` ticks answered, `15` CoinGecko requests per tick, `44` pools first seen, `28` re-checked in the final scorecard, `13` gone or down more than half — `2` of `7` with `0` flags vs `11` of `21` with `1` flag; one run, gap within chance, not predictive). Docs/evidence only; no runtime change. | [AGENT_SCOUT.md](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server) |
| `#121` Outside-agent field trial 2 & MCP usability | Keyed upstream search failures return `upstreamFailed: true` and omit `sampleMint` (distinct from keyless `sampleMint` and `no_match`); MCP search messages drop chat `"Send /token"` phrasing; `sameTickerCount` strips a leading `$` (`$WIF` and `Wif` count as copies); adds `outputSchema` descriptions for search, `outcomes` and `scorecard` (`lostMoreThanHalf` = liquidity down >50%, `liquidity_gone` = not returned or `<$1,000`), adds `outcomes.rows[].pool` to `untrustedText.fields`, and updates `/llms.txt` and `/skill.md`. | [AGENT_FIELD_TRIAL_2.md](../AGENT_FIELD_TRIAL_2.md) |
| `#122`, `#123` Final judge rehearsal & UI fixes | Fresh keyless clone reached first page in `<15 s` and every pasteable command in README and JUDGING matched the docs. Fixes guest terminal word wrap (`wrapTerminalLine`), full-width `/chart` plot (`preserveAspectRatio="none"` with non-scaling stroke) and hides the `next dev` badge (`devIndicators: false`) that covered the footer's CoinGecko attribution; `#123` retries the 1280 px guest terminal greeting QA check across resize redraw. | [JUDGE_REHEARSAL_FINAL.md](JUDGE_REHEARSAL_FINAL.md) |
| `#124` Chart freshness badge & scoped CoinGecko credit | Adds a green `LIVE` or amber `SAVED SAMPLE · NOT LIVE` badge to `/chart` headers (closing F7) and limits CoinGecko credit to cards carrying CoinGecko data (closing F6): swap cards scope the credit to `"Cited context"` or `"RWA token mint"` when present and otherwise read `"No CoinGecko data on this card"` alongside `"App-computed — not a CoinGecko field."`, and illustrative `/recap` drops its unscoped credit. | [CARD_LABELS.md](CARD_LABELS.md) |
| `#126` Gateway card grounding & launch-card credit | Model-written `ChartCard`, `TradeRecapCard`, `NewsTweetCard`, `RwaBreakdownCard`, `ConfidentialVaultCard`, `RawBinDropCard` and `TokenLaunchCard` specs on the AI Gateway path now render only from a completed server tool call or the route's `data-card-evidence` part for the same coin, asset or item, otherwise an `"unavailable"` stub with no figures, badge or credit (verified with `MockLanguageModelV4`; no real model called). Also scopes `TokenLaunchCard`'s credit to `"Saved 2026-12-05 quote price: Data by CoinGecko API"` and verifies `/swap SOL to CRCL`'s `"RWA token mint: Data by CoinGecko API"` footer in a browser at 1440 and 390 px. | [GATEWAY_GROUNDING.md](GATEWAY_GROUNDING.md) |
| `#127` Gateway text guard, deterministic card slash commands & launchpad credit | On the AI Gateway path, prices, percentages, multiples and "live" claims in AI-written text are replaced on screen (`"[figure removed]"`, `"[unverified]"`) with a one-line note, figured `CardStack` headings are dropped, unknown element types render as an empty stack, and `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` stay deterministic even with model credentials (mock-model tested only, no real model called; pattern-based — spelled-out numbers and bare 1–2 digit prices pass — and the raw stream still carries the model's text). Also updates `/api/launchpad` and the launchpad drawer credit to `"Saved 2026-12-05 quote price: Data by CoinGecko API"`. | [GATEWAY_LEFTOVERS.md](GATEWAY_LEFTOVERS.md) |
| AI Gateway on production (`1d313bc`, #1) | Free-text chat reaches the gateway since the runtime OIDC header fix (`data-chat-source: "gateway"` on 2026-12-08); the verifier's no-liquidity swap stream still reports `source=deterministic`. | [CHECKLIST.md](../submission/CHECKLIST.md#production-checks-after-the-next-deployment) |

**2026-12-08, after PRs #145 and #146 were deployed (production at `dd1d8ef` per the coordinator's deploy record).** Read-only, slash commands and two free-text messages only: at 19:48 UTC `POST /api/chat` answered `/scan pools` in 0.2 s, `/token <POPCAT mint>` in 1.2 s, `/scout` in 0.1 s and `/swap 2 sol bonk` in 0.2 s. Before that deploy, between 19:10 and 19:25 UTC, `/scan pools` took 17 to 28 s and `/token <mint>` held the stream open for 60 s (model path). `bun --no-env-file run check:deploy -- --base https://anonl.fun --read-only` at 19:55 UTC: `Summary: 19 ok, 0 FAIL (read-only)`.

The 2:45 walkthrough film was re-recorded on https://anonl.fun itself at 19:50–19:53 UTC that day (read-only take, [DEMO_VIDEO.md](../submission/DEMO_VIDEO.md)); the 11-slide deck's screens are from local builds of `main`. Both are checked into `docs/submission/media/`.

## Notes and defects

No new product defect was found on production. Two observations:

1. **#93 is not deployed** (configuration, not a code defect). Repro: open https://anonl.fun at 390×844 with touch emulation. The first-screen swap card shows "Estimated Out" on one line and "(USDC)" on the next, and **Run /scan pools** in the scout strip is shorter than 40 px. Fixed on `main` by #93; a redeploy of `main` ships it.
2. **`/api/alpha/feed` is `partly_saved`.** Repro: `curl -fsS https://anonl.fun/api/alpha/feed | python3 -c 'import json,sys; print(json.load(sys.stdin)["dataFreshness"])'` printed `partly_saved` at 22:23 UTC. The route reports `live` only when CoinGecko and all three x4o2 pulse feeds return items (`src/lib/alpha/news-feed.ts`); CoinGecko news and trending items were present, so at least one x4o2 pulse feed returned nothing and its saved item filled in. The label is honest. Which feed failed was not checked.

## What this check did not cover

- Any write: storage round trips, Raw Bin unlock or anchoring, Board posting, payments, x402 settlement, referrals, launches, wallet connection, the full (non-read-only) verifier.
- Model-backed chat (production has no gateway key) and the scout tick (production has no `CRON_SECRET`).
- WebKit, Firefox and real phones; only headless Chromium was used.
- `/vault`, `/launch`, `/recap`, `/bin` and `/alpha` in the browser (`/recap` was checked through the chat API only), the guest terminal's commands, the hidden-tab pause of the trade tape, and the `PAYMENT-REQUIRED` header contents.
- The film and the pitch deck.
