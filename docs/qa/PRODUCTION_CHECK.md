# Production check: anonl.fun after the 2026-12-07 deploy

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

What `main` has that production does not, as of 2026-12-07:

| Difference | Effect on production | Source |
| --- | --- | --- |
| #93 phone layout fixes | At 390 px, buttons such as **Run /scan pools**, **Open /scout log**, **Inspect** and the tape's **Show more** stay under 40 px; "Estimated Out (USDC)" wraps on the swap card; a long mint in a chat reply can run past the bubble. Desktop is unaffected | [MOBILE_PATH.md](MOBILE_PATH.md) |
| #94 | Docs only; no effect on the app | — |
| Scout tick off (`CRON_SECRET` not set) | `GET /api/scout/tick` answers 401. The production scout log advances only when someone opens `/scout` or calls `anonl_scout_log`; the deployed build predates read-through re-checks, so followed pools read "Not re-checked yet" and the scorecard has 0 re-checked pools. On `main` reads re-check followed pools, so the scorecard fills on reads after the next deploy; the cron is optional and only keeps it moving with no visitors. The scorecard numbers in the docs come from local runs on live data | [AGENT_SCOUT.md](../AGENT_SCOUT.md#what-runs-unattended) |
| No AI Gateway key | Chat is the deterministic router (the verifier's swap stream reports `source=deterministic`). Model-backed chat is unverified on production | [CHECKLIST.md](../submission/CHECKLIST.md#production-checks-after-the-next-deployment) |

**2026-12-08 read-only re-check addendum.** Production still serves the 2026-12-07 `8f7b95e` build: `tools/list` still omits `outputSchema` and `annotations`, the WIF dossier omits `gtScore`, `anonl_token_dossier` rejects `{"query":"popcat"}` and `{"query":"bonk"}` with JSON-RPC `-32602`, and `GET /api/scout/tick` returns `401`. Additional changes merged on `main` since the 2026-12-07 table above (#97–#114) are therefore on `main` only until the next deploy: expanded free-text routing (#97, #101), second security audit hardening (#99), read-through scout re-checks (#100), post-hydration loading and Privy on demand (#102, #104), outside-agent MCP audit fixes, output schemas and dossier GT Score (#105–#108), 40 px phone tap targets (#109), token search by name or ticker (#110, #112), Board + Terminal fixes (#111), and live token card contrast and SSE/MCP header fixes (#114). [Fourth cold read](COLD_READ_4.md)

The film and the deck are being re-recorded and rebuilt in other lanes and were not checked here.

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
