# Deck claims and where they come from

Every number or factual statement in [deck.html](deck.html), mapped to a file and line on `main`, or to a command output recorded on 2026-12-07 and 2026-12-08. The deck was first built at `cff32e6`, refreshed at `809c2a7` and `c1d7e9e`, and refreshed again on `main` at `f204f91` on 2026-12-08 (06:00–06:30 UTC) after PRs #104–#111; line numbers are as of `f204f91`. What changed on the slides in this refresh: slide 4 (GT Score in the dossier, #108; search by name or ticker, #110), slide 6 (the search endpoint, #110), slide 7 (outside-agent MCP audit, #105, replacing the demo:agent card), slide 9 (test count, QA list, first-load JS with Privy set, #104), slides 10 and 11 (production line). Screenshots were not retaken: they were taken from `9e00f24` by [`scripts/deck/capture.mjs`](../../../scripts/deck/capture.mjs) from a local `bun dev` of `main` on port 3590 started with only `COINGECKO_API_KEY` (plus a throwaway local `CRON_SECRET` to call the scout tick); no `DATABASE_URL`, so the scout log lived in memory. Each capture's JSON sidecar in [img/](img/) records its time and whether the card read live or saved sample. Since then the dossier card gained a "GT Score (CoinGecko)" fact (#108) and the scan, dossier and scout cards gained 40 px tap targets below `lg` (#109); the slide 4 screenshot predates the GT Score fact and shows only the top of the card.

## Slide 1: title

| Claim | Source |
| --- | --- |
| Screen new Solana pools with CoinGecko data | `src/lib/coingecko/pool-scan.ts:281-311` (megafilter + token info) |
| A scout agent watches what changes | `src/lib/agents/scout-agent.ts:476` (calls `anonl_scan_pools`), `src/lib/ai/scout-log-card.ts:6` |
| For long-tail traders and AI agents, inside AOL-style chat rooms | `docs/submission/PITCH.md:3`; six rooms in `src/contracts/rooms.ts` (`ROOM_SLUGS`) |
| Screenshot: "Live data", 2026-12-07 20:18 UTC | `img/first-screen.json` (scout strip read "Stored scout log", last scan 20:13 UTC); seeded card reads "Live Jupiter quote at card creation · Live quote from Jupiter · not CoinGecko data" |
| Contest name | `docs/submission/SUBMISSION.md:3` |

## Slide 2: problem

| Claim | Source |
| --- | --- |
| Mint/freeze authority, top 10 owning half, few holders, under $10K, honeypot flag | The six checks: `src/lib/ai/pool-scan-card.ts:171-179` (`LOW_LIQUIDITY_USD = 10_000`, `CONCENTRATED_TOP10_PCT = 50`, `LOW_HOLDER_COUNT = 100`, `POOL_RISK_RULES` text) |
| Checking takes several pages; ungrounded agents invent figures or repeat deployer hype | Problem statement in `docs/submission/PITCH.md:5` |
| Six checks on one row, built from CoinGecko fields | `src/lib/ai/pool-scan-card.ts:186-209` (`computePoolRisk`); fields from `/onchain/networks/solana/tokens/{address}/info` (`src/lib/coingecko/pool-scan.ts:251`) |

## Slide 3: scanner

| Claim | Source |
| --- | --- |
| Six newest pools | `POOL_SCAN_MAX_ROWS = 6` `src/lib/ai/pool-scan-card.ts:8`; sort `pool_created_at_desc` `src/lib/coingecko/pool-scan.ts:288` |
| One megafilter call, `checks=good_gt_score` | `src/lib/coingecko/pool-scan.ts:284-308` |
| Token info per row: authorities, holders, top-10 share, token's own GT Score | `src/lib/coingecko/pool-scan.ts:251`; `docs/LONG_TAIL.md:9` |
| "N of 6 flags" is a checklist, not a safety rating | `POOL_RISK_RULES` text in `src/lib/ai/pool-scan-card.ts:179` ("Zero flags is not a safety rating") |
| `/scan`, `anonl_scan_pools` | `src/lib/agents/mcp.ts:500` |
| Screenshot live, as of 2026-12-07 20:14 UTC | `img/scan.json` (`live: true`; card header "as of 2026-12-07 20:14 UTC") |

## Slide 4: dossier

| Claim | Source |
| --- | --- |
| Candles, last trades, authorities, top holders and traders | `src/lib/coingecko/token-dossier.ts:623-738` |
| The token's own GT Score | `gtScore: facts.gtScore` from the same token-info call, `src/lib/coingecko/token-dossier.ts:799`; card fact "GT Score (CoinGecko)" `src/components/cards/TokenDossierCard.tsx:65-69`; PR #108 (no new CoinGecko call; a test pins exactly one `/info` call) |
| Up to seven CoinGecko calls per new mint | info, pools, trades, top_holders, top_traders, holders_chart, ohlcv: `src/lib/coingecko/token-dossier.ts:623, 630, 636, 711, 717, 723, 738` |
| `/token popcat` lists candidates by mint, never a guessed dossier | PR #110: chat router `extractTokenSearchName` `src/lib/ai/free-text-rules.ts:296`, `TokenSearchCard` `src/components/cards/TokenSearchCard.tsx`; MCP `anonl_token_dossier` with `query` returns `found: false, reason: "choose_mint", candidates[]` (`src/lib/agents/mcp.ts:646, 665-683, 852`), at most `TOKEN_SEARCH_MAX_CANDIDATES = 5` (`src/lib/ai/token-search-card.ts:10`). Live `popcat` search recorded in the PR #110 body (5 candidates, CoinGecko-listed `7GCihg…YmW2hr` first). Keyless (checked by this refresh on a local keyless production build of `f204f91`, port 3911, 2026-12-08 06:09 UTC): `{"query":"popcat"}` returned `found: false, reason: "live_unavailable"` and "nothing was searched and no candidates are shown" |
| Inspect, `/token <name>`, `anonl_token_dossier` | `src/components/cards/PoolScanCard.tsx:177-185`, `src/lib/ai/free-text-rules.ts:296`, `src/lib/agents/mcp.ts:643` |
| Screenshot live, 2026-12-07 20:15 UTC | `img/dossier.json` (`live: true`); taken before #108, so the GT Score fact is not in the crop |

## Slide 5: scout

| Claim | Source |
| --- | --- |
| Each tick, or a read that advances the log, diffs the scan and re-checks pools logged as new (then vs now) | `src/app/api/scout/tick/route.ts`; `src/lib/ai/scout-log-props.ts:70-110, 169-171` (read-through re-check via `after()`, at most once a minute); `src/lib/ai/scout-follow-up.ts:106-120`; `src/lib/coingecko/pool-multi.ts:69` (batched re-check); `SCOUT_FOLLOW_MAX = 30` `src/lib/ai/scout-outcomes.ts:18`; `docs/AGENT_SCOUT.md` "What runs unattended" |
| Grouped by flags at first sight (scorecard) | `src/lib/ai/scout-scorecard.ts`; `docs/AGENT_SCOUT.md` Scorecard paragraph |
| The log is read-only | `src/lib/ai/scout-log-card.ts:6, 46` |
| The CLI scout is a dry run unless `--post` | `docs/LONG_TAIL.md` ("It is a dry-run by default. `--post` sends …"), `src/lib/agents/scout-agent.ts` |
| `agent:scout`, `/scout`, `anonl_scout_log` | `package.json:23`, `src/lib/agents/mcp.ts:563` |
| Screenshot live, 2026-12-07 20:31 UTC | `img/scout.json` (`live: true`). The local server was started 20:08 UTC; `GET /api/scout/tick` was called every 5 minutes with a throwaway local `CRON_SECRET`. The card read "6 scan(s) compared", 2 pools followed, 1 re-checked (UBF / SOL, liquidity $603.3K → $603.3K). Small sample, so the scorecard shows counts only, as the card says. Nothing was posted. |

## Slide 6: CoinGecko endpoints (all from `src/lib/coingecko/**`)

| Endpoint | SDK call, file:line |
| --- | --- |
| `/onchain/pools/megafilter` with `checks=good_gt_score` | `client.onchain.pools.megafilter.get` `pool-scan.ts:308`, `solana.ts:370` |
| `/onchain/networks/solana/tokens/{mint}/info` | `onchain.networks.tokens.info.get` `pool-scan.ts:251`, `token-dossier.ts:623`, `solana.ts:390` |
| `tokens/{mint}/pools` | `onchain.networks.tokens.pools.get` `token-dossier.ts:630`, `solana.ts:446` |
| `pools/{pool}/ohlcv/{minute\|hour}` | `onchain.networks.pools.ohlcv.getTimeframe` `token-dossier.ts:738` |
| `tokens/{mint}/trades` | `onchain.networks.tokens.trades.get` `token-dossier.ts:636`, `solana.ts:475` |
| `top_holders`, `top_traders`, `holders_chart` | `token-dossier.ts:711, 717, 723` |
| `/onchain/search/pools` with `network=solana` (candidates by mint) | `client.onchain.search.pools.get` `token-search.ts:237` (PR #110) |
| `/onchain/networks/solana/pools/multi/{addresses}` | `onchain.networks.pools.multi.getAddresses` `pool-multi.ts:69` |
| `trending_pools`, `new_pools` | `solana.ts:295, 323` |
| `/news`, `/search/trending` | `client.ts:436, 443` |
| `/rwas/issuers/list`, `/rwas/markets`, `/rwas/{id}`, `market_chart`, `tickers` | `rwa.ts:260, 283, 336, 348/355, 362` |
| `/coins/markets` | `rwa.ts:396, 428` |
| "Data by CoinGecko API" / "App-computed — not a CoinGecko field." | AGENTS.md §4.2; visible on the scan, dossier and scout cards in `img/*.png` |

Not listed on the slide (to keep it short): the three wallet endpoints at `solana.ts:502, 566, 613`.

## Slide 7: agent access

| Claim | Source |
| --- | --- |
| 8 MCP tools, names | `src/lib/agents/mcp.ts:156, 234, 312, 394, 500, 563, 643, 756`; `tools/list` against a local keyless production build of `f204f91` returned 8 on 2026-12-08 06:09 UTC, and against https://anonl.fun returned 8 at 2026-12-08 06:10 UTC (production's `anonl_token_dossier` accepts only `mint` and has no `outputSchema`: it predates #105 and #110) |
| Outside-agent audit: official MCP SDK client, schemas, bad inputs, handoffs; 77 ok, 0 FAIL | `bun --no-env-file scripts/mcp-agent-audit.ts --base http://127.0.0.1:3911` against a keyless local production build of `f204f91` on 2026-12-08 06:09 UTC: "Audit summary: 77 ok, 0 FAIL" (70 at #105, 73 at #108, more cases added by #110). What it covers: [MCP_AGENT_AUDIT.md](../../qa/MCP_AGENT_AUDIT.md) (official `@modelcontextprotocol/sdk` client, MCP `2025-11-25` schemas and annotations, at least five bad inputs per tool, the `anonl_submit_bin` → `POST /api/bin/submit` handoff) |
| Reference agent caption | `package.json:22` (`demo:agent`); `src/lib/agents/demo-agent.test.ts` |
| Terminal block | Real output of `bun --no-env-file scripts/demo-agent.ts --read-only --base http://localhost:3590`, 2026-12-07 20:23 UTC: `200 GET /llms.txt`, `200 GET /skill.md`, `200 GET /api/mcp`, `200 POST /api/mcp tools/list`, `200 GET /api/rwa/circle-internet-group`, `Circle RWA · 11 issuers · live`, `Data by CoinGecko API` (status lines joined onto two rows on the slide) |
| `/llms.txt`, `/skill.md`, `GET /api/mcp` | `src/app/llms.txt/route.ts`, `src/app/skill.md/route.ts`, `src/app/api/mcp` |

## Slide 8: Solana

| Claim | Source |
| --- | --- |
| Action v2.2.1 headers, Solana mainnet chain ID | `src/lib/solana/tx-bridge.ts:14-15` |
| Default 2% fee split with cited sources | `src/contracts/rewards.ts:37, 60-62` (200 bps: 100 protocol / 50 creator / 50 alpha context) |
| Jupiter Swap API v2 first, v1 fallback | `src/lib/solana/jupiter.ts:99-100, 167, 201-204, 272-283` |
| With routing configured, the Action builds an unsigned swap | `docs/submission/SUBMISSION.md` field 5 ("With routing and fee accounts configured, the Action builds an unsigned Jupiter swap … for the user's wallet to sign") |
| `$ANONL` Token-2022 mint `CwK7cPKu…xdjBpf7i` | `src/lib/solana/anonl-token.ts:10` |
| Confidential-transfer extensions | `docs/SOLANA.md:23` (`ConfidentialTransferMint`, `ConfidentialTransferFee`) |
| No liquidity pool, no price | `src/lib/solana/anonl-token.ts:5, 17`; `src/lib/launchpad/bonding-curve.ts:176` |
| x402: 402 challenge, USDC on Solana, optional Base, SOL transfer | `src/lib/x402/payment-engine.ts:24, 73-74`; `docs/submission/CHECKLIST.md` production table ("402 with USDC on Solana and Base plus a SOL transfer offer") |
| No real-funds swap or payment through the app | `docs/submission/SUBMISSION.md:28` |

## Slide 9: verification

| Claim | Source |
| --- | --- |
| 939 pass, 10 skip, 0 fail, 26801 expect() calls, 949 tests across 100 files | Fresh `bun test` on `main` at `f204f91`, run 2026-12-08 shortly before 06:08 UTC on this branch before any edit (10 skipped are the real-Postgres block in `src/lib/ai/scout-feed-store.pg.test.ts`, run via `bun run test:pg`; earlier refreshes: 852 / 862 / 95 at `c1d7e9e`, 823 / 832 / 93 at `809c2a7`, 799 / 808 / 91 at `cff32e6`) |
| CI: test, typecheck, lint, build, smoke, browser QA and docs check on every pull request and push to main | `.github/workflows/ci.yml:3-6` (triggers), `25-34` (test, typecheck, lint, build, smoke), `35-52` (Browser QA: `bun run qa`, which ends with `qa:grounding`, `scripts/qa.ts:48-53`), `60-61` (`bun run qa:docs`) |
| Browser QA, MCP audit, 40 px phone targets, Board + Terminal | `docs/qa/QA_REPORT.md`; [MCP_AGENT_AUDIT.md](../../qa/MCP_AGENT_AUDIT.md) (#105); [PHONE_TAP_TARGETS.md](../../qa/PHONE_TAP_TARGETS.md) (#109: Chromium and WebKit at 390×844 and 360×740, emulated, not physical phones; `scripts/qa/mobile-path.mjs` now fails on any visible control under 40×40 px below 1024 px); [BOARD_TERMINAL.md](../../qa/BOARD_TERMINAL.md) (#111: terminal line editing, history, paste, SSE dedupe and reconnect notices, `/api/board/health`) |
| First-load JS with Privy set 901→427 KiB gzip; local builds, not anonl.fun | [PERFORMANCE.md "Privy on demand"](../../qa/PERFORMANCE.md#privy-on-demand) (#104, measured on a local Mac against local production builds with a 25-character placeholder `NEXT_PUBLIC_PRIVY_APP_ID`, Privy hosts blocked, not `https://anonl.fun`): Lighthouse 13.7.0 mobile median of 3 on `/`, before (`f5bab5c`) 901 KiB, after 427 KiB gzip JS; TBT 212 → 62 ms; score 96 → 100; LCP 1.05 s both. Returning visitors with a stored Privy session still load Privy on load. The keyless build was already at 425 KiB after #102 (same file, "Results" table) |

## Slide 10: honest scope

| Claim | Source |
| --- | --- |
| anonl.fun was last deployed 2026-12-07 at about `8f7b95e`: live /scan, /token <mint>, /scout and 8 MCP tools; deterministic chat | Owner's deploy record (2026-12-07 21:21 UTC, about `8f7b95e`; production exposes no commit hash). Read-only requests to https://anonl.fun on 2026-12-07 22:09 UTC: `/`, `/llms.txt`, `/skill.md`, `GET /api/mcp` 200; `tools/list` returned eight tools; `anonl_scan_pools` six rows `live`; `anonl_token_dossier` for the first row's mint `found: true`, `live`, `partial: false` ([PRODUCTION_CHECK.md](../../qa/PRODUCTION_CHECK.md)). `bun run check:deploy -- --base https://anonl.fun --read-only`, 2026-12-07 22:09 UTC: "swap chat stream — BlinkSwapCard, no liquidity, source=deterministic" |
| Merged since (#93–#111) runs on main and locally, not on anonl.fun yet: name search, MCP audit fixes, Privy on demand, phone targets, Board + Terminal fixes | `git log --first-parent 8f7b95e..f204f91` lists #93 through #111 (PRs that change `src/`: #93, #97, #99, #100, #101, #102 and #104–#111; #94, #95, #96, #98 and #103 are docs only). Production still predates them, re-checked read-only on 2026-12-08 06:10 UTC: `GET https://anonl.fun/` serves the pre-#93 class names (`ui-chip min-h-7 py-0.5`), and `tools/list` shows `anonl_token_dossier` with only a `mint` input and no `outputSchema` (so neither #105 nor #110 is deployed) |
| Production scout tick is off and pools are not re-checked there; never posted. Scorecard numbers are local | `GET https://anonl.fun/api/scout/tick` returned `401` at 2026-12-07 22:09 UTC and 2026-12-08 01:08 UTC (no `CRON_SECRET`; `src/app/api/scout/tick/route.ts`); the deployed build predates PR #100 read-through re-checks (`anonl_scout_log` at 2026-12-07 22:09 UTC: `storageBackend: postgres`, 2 scans compared, 1 followed, 0 re-checked). Never posted: `docs/submission/SUBMISSION.md` ("It has never posted to the production Board."). Scorecard numbers: slide 5 screenshot `img/scout.json` (local build), `docs/AGENT_SCOUT.md` runs 1 and 2 on a local dev server |
| Keyless: the scan shows a dated, labelled saved sample; other mints and name searches are not looked up | Scan: `src/lib/coingecko/pool-scan.ts:286` (`sampleResult`, recorded 2026-12-05 18:30 UTC per `docs/LONG_TAIL.md`). Dossier: `src/lib/ai/token-dossier-props.ts:135-153` (`live_unavailable` unless the saved WIF sample mint itself is asked for; #88, #108 hint). Name search: PR #110 ("Keyless: nothing is searched and no candidates are invented"), re-checked by this refresh on a keyless local build (slide 4 row) |
| No real-funds payment, swap or payout through the app | `docs/submission/SUBMISSION.md` honest scope paragraph |
| Everything shown runs on main today | Screens captured from a local build of `main` at `9e00f24`; the scan, dossier and scout cards still render on `main` at `f204f91` (since then: #100 read-through re-checks behind the same `ScoutLogCard`, #108 adds a GT Score fact to the dossier, #109 changes tap-target classes below `lg` only and reports 0 changed header pixels at 1280×800 in [PHONE_TAP_TARGETS.md](../../qa/PHONE_TAP_TARGETS.md)) |
| Footer: check:deploy 19 ok, 0 FAIL (2026-12-07 22:09 UTC); still the pre-#93 build on 2026-12-08 06:10 UTC | Output of `bun run check:deploy -- --base https://anonl.fun --read-only` started 2026-12-07 22:09:34 UTC: "Summary: 19 ok, 0 FAIL (read-only)"; read-only `GET https://anonl.fun/` at 2026-12-08 06:10 UTC returned `ui-chip min-h-7 py-0.5` |

## Slide 11: links

| Claim | Source |
| --- | --- |
| Repo URL | `docs/submission/SUBMISSION.md:41, 63` |
| `bun install && bun dev` | `README.md:7` |
| JUDGING.md, demo MP4 paths | files exist under `docs/submission/` |
| Site: anonl.fun deployed 2026-12-07 at about 8f7b95e | Slide 10 rows above |

## Dropped while drafting (not traceable or too strong)

- "Name search finds the token": #110 deliberately returns candidates by mint and never picks one, so the slide says "lists candidates by mint, never a guessed dossier".
- A deployed-features claim for #104–#111: none of them is on anonl.fun yet (slide 10).
- Slide 9's earlier "keyless local JS 884→425 KiB" replaced by the Privy-configured figure (#104), which is the case production would see once redeployed; both are local measurements.

- "Autonomous" for the scout: the cron tick runs unattended only once deployed with `CRON_SECRET`, which is optional and not set in production; on `main` (since PR #100) log reads also advance and re-check followed pools, so Slide 5 says "each tick, or a read that advances the log" instead.
- "The Action returns an unsigned transaction" without the routing condition: replaced by "With routing configured, …".
- "Sourced from CoinGecko" for the flag count: the count is app-computed from CoinGecko fields; reworded.
- `/simple/price`, `/coins/{id}/market_chart` and `/coins/top_gainers_losers` from the submission text: not called from `src/lib/coingecko/**`, so left off the endpoint slide.
