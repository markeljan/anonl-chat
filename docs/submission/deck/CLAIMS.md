# Deck claims and where they come from

Every number or factual statement in [deck.html](deck.html), mapped to a file and line on `main`, or to a command output recorded on 2026-12-07 and 2026-12-08. The deck was first built at `cff32e6`, refreshed at `809c2a7` (2026-12-07 22:00–22:15 UTC), and re-checked on `main` at `c1d7e9e` on 2026-12-08 (01:08–01:16 UTC); line numbers are as of `c1d7e9e`. Between `809c2a7` and `c1d7e9e`, `src/` changed in the chat router (#97, #101), security hardening (#99), read-through scout follow-ups (#100), and post-hydration loading of Privy and closed dialogs (#102); `PoolScanCard`, `TokenDossierCard` and `ScoutLogCard` UI renders at desktop width are unchanged. Screenshots were taken from `9e00f24`, two merges before `cff32e6`; those merges did not touch `PoolScanCard`, `TokenDossierCard` or `ScoutLogCard`, but did change how a keyless dossier answers (see slide 10). Screenshots were taken by [`scripts/deck/capture.mjs`](../../../scripts/deck/capture.mjs) from a local `bun dev` of `main` on port 3590 started with only `COINGECKO_API_KEY` (plus a throwaway local `CRON_SECRET` to call the scout tick); no `DATABASE_URL`, so the scout log lived in memory. Each capture's JSON sidecar in [img/](img/) records its time and whether the card read live or saved sample.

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
| Mint/freeze authority, top 10 owning half, few holders, under $10K, honeypot flag | The six checks: `src/lib/ai/pool-scan-card.ts:153-161` (`LOW_LIQUIDITY_USD = 10_000`, `CONCENTRATED_TOP10_PCT = 50`, `LOW_HOLDER_COUNT = 100`, flag text) |
| Checking takes several pages; ungrounded agents invent figures or repeat deployer hype | Problem statement in `docs/submission/PITCH.md:5` |
| Six checks on one row, built from CoinGecko fields | `src/lib/ai/pool-scan-card.ts:168-192`; fields from `/onchain/networks/solana/tokens/{address}/info` (`src/lib/coingecko/pool-scan.ts:251`) |

## Slide 3: scanner

| Claim | Source |
| --- | --- |
| Six newest pools | `POOL_SCAN_MAX_ROWS = 6` `src/lib/ai/pool-scan-card.ts:8`; sort `pool_created_at_desc` `src/lib/coingecko/pool-scan.ts:288` |
| One megafilter call, `checks=good_gt_score` | `src/lib/coingecko/pool-scan.ts:284-308` |
| Token info per row: authorities, holders, top-10 share, token's own GT Score | `src/lib/coingecko/pool-scan.ts:251`; `docs/LONG_TAIL.md:9` |
| "N of 6 flags" is a checklist, not a safety rating | Card note text in `src/lib/ai/pool-scan-card.ts:161` ("Zero flags is not a safety rating") |
| `/scan`, `anonl_scan_pools` | `src/lib/agents/mcp.ts:150` |
| Screenshot live, as of 2026-12-07 20:14 UTC | `img/scan.json` (`live: true`; card header "as of 2026-12-07 20:14 UTC") |

## Slide 4: dossier

| Claim | Source |
| --- | --- |
| Candles, last trades, authorities, top holders and traders | `src/lib/coingecko/token-dossier.ts:604-719` |
| Up to seven CoinGecko calls per new mint | info, pools, trades, top_holders, top_traders, holders_chart, ohlcv: `src/lib/coingecko/token-dossier.ts:604, 611, 617, 692, 698, 704, 719` |
| Missing parts read "Partly live" | `src/components/cards/TokenDossierCard.tsx:349-351` |
| Inspect, `anonl_token_dossier` | `src/components/cards/PoolScanCard.tsx:181`, `src/lib/agents/mcp.ts:172` |
| Screenshot live, 2026-12-07 20:15 UTC | `img/dossier.json` (`live: true`) |

## Slide 5: scout

| Claim | Source |
| --- | --- |
| Each tick, or a read that advances the log, diffs the scan and re-checks pools logged as new (then vs now) | `src/app/api/scout/tick/route.ts`; `src/lib/ai/scout-log-props.ts:70-110, 169-171` (read-through re-check via `after()`, at most once a minute); `src/lib/ai/scout-follow-up.ts:106-120`; `src/lib/coingecko/pool-multi.ts:69` (batched re-check); `SCOUT_FOLLOW_MAX = 30` `src/lib/ai/scout-outcomes.ts:18`; `docs/AGENT_SCOUT.md` "What runs unattended" |
| Grouped by flags at first sight (scorecard) | `src/lib/ai/scout-scorecard.ts`; `docs/AGENT_SCOUT.md` Scorecard paragraph |
| The log is read-only | `src/lib/ai/scout-log-card.ts:6, 46` |
| The CLI scout is a dry run unless `--post` | `docs/LONG_TAIL.md` ("It is a dry-run by default. `--post` sends …"), `src/lib/agents/scout-agent.ts` |
| `agent:scout`, `/scout`, `anonl_scout_log` | `package.json:23`, `src/lib/agents/mcp.ts:161` |
| Screenshot live, 2026-12-07 20:31 UTC | `img/scout.json` (`live: true`). The local server was started 20:08 UTC; `GET /api/scout/tick` was called every 5 minutes with a throwaway local `CRON_SECRET`. The card read "6 scan(s) compared", 2 pools followed, 1 re-checked (UBF / SOL, liquidity $603.3K → $603.3K). Small sample, so the scorecard shows counts only, as the card says. Nothing was posted. |

## Slide 6: CoinGecko endpoints (all from `src/lib/coingecko/**`)

| Endpoint | SDK call, file:line |
| --- | --- |
| `/onchain/pools/megafilter` with `checks=good_gt_score` | `client.onchain.pools.megafilter.get` `pool-scan.ts:308`, `solana.ts:370` |
| `/onchain/networks/solana/tokens/{mint}/info` | `onchain.networks.tokens.info.get` `pool-scan.ts:251`, `token-dossier.ts:604`, `solana.ts:390` |
| `tokens/{mint}/pools` | `onchain.networks.tokens.pools.get` `token-dossier.ts:611`, `solana.ts:446` |
| `pools/{pool}/ohlcv/{minute\|hour}` | `onchain.networks.pools.ohlcv.getTimeframe` `token-dossier.ts:719` |
| `tokens/{mint}/trades` | `onchain.networks.tokens.trades.get` `token-dossier.ts:617`, `solana.ts:475` |
| `top_holders`, `top_traders`, `holders_chart` | `token-dossier.ts:692, 698, 704` |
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
| 8 MCP tools, names | `src/lib/agents/mcp.ts:73-184`; `tools/list` against the local server returned the same eight on 2026-12-07, and against https://anonl.fun at 2026-12-07 22:09 UTC |
| `demo:agent` read-only: discovery then a snapshot | `package.json:22`; `src/lib/agents/demo-agent.test.ts:208` |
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
| 852 pass, 10 skip, 0 fail, 25887 expect() calls, 862 tests across 95 files | Fresh `bun test` on `main` at `c1d7e9e`, run 2026-12-08 01:16 UTC (10 skipped are the real-Postgres block in `src/lib/ai/scout-feed-store.pg.test.ts`, run via `bun run test:pg`; prior refresh had 823 / 832 / 93 at `809c2a7`, first build had 799 / 808 / 91 at `cff32e6`) |
| CI: test, typecheck, lint, build, smoke, browser QA and docs check on every pull request and push to main | `.github/workflows/ci.yml:3-6` (triggers), `25-34` (test, typecheck, lint, build, smoke), `35-52` (Browser QA: `bun run qa`, which ends with `qa:grounding`, `scripts/qa.ts:48-53`), `60-61` (`bun run qa:docs`) |
| Browser QA, fault drill, fresh clone, scout; keyless local JS 884→425 KiB gzip | `docs/qa/QA_REPORT.md`, `docs/qa/FAULT_DRILL.md`, `docs/qa/FRESH_CLONE.md`, `docs/submission/SCOUT_EVIDENCE.md`; first-load JS from `docs/qa/PERFORMANCE.md:3, 10, 14-15, 22, 33-40` (PR #102 `c1d7e9e`, measured on a local Mac against a keyless local production build with `NEXT_PUBLIC_PRIVY_APP_ID` unset, not `https://anonl.fun`: Lighthouse 13.7.0 mobile median of 3 on `/` went 884 → 425 KiB gzip JS, TBT 217 → 63 ms, LCP 1.20 → 1.05 s, score 96 → 100; with Privy configured, LCP 1.20 → 1.05 s while JS 883 → 901 KiB and TBT 222 → 211 ms stay about the same) |

## Slide 10: honest scope

| Claim | Source |
| --- | --- |
| anonl.fun serves build 8f7b95e (2026-12-07 21:21 UTC, before PRs #93–#102): live /scan, /token, /scout and 8 MCP tools | Read-only requests to https://anonl.fun, 2026-12-07 22:09 UTC (after the owner deployed at 21:21 UTC) and re-checked 2026-12-08 01:08 UTC: `/`, `/llms.txt`, `/skill.md`, `GET /api/mcp` 200; `/scan` and `/scout` 307 to `/?q=/scan+new+solana+pools` and `/?q=/scout` (same as `main`, `src/app/scan/page.tsx`, `src/app/scout/page.tsx`); `tools/list` returns the eight tools of slide 7; `anonl_scan_pools` returned six rows with `dataFreshness: live`; `anonl_token_dossier` for the first row's mint returned `found: true`, `dataFreshness: live`, `partial: false`; `/token <mint>` is the chat command over the same dossier. On 2026-12-08 01:08 UTC `GET https://anonl.fun/` still served the pre-#93 class names (`ui-chip min-h-7 py-0.5`), confirming the deployed build still predates `a541851` (#93) and PRs #97–#102 (`8f7b95e` per the owner's deploy record; production exposes no commit hash). |
| Deterministic chat | `bun run check:deploy -- --base https://anonl.fun --read-only`, 2026-12-07 22:09 UTC: "swap chat stream — BlinkSwapCard, no liquidity, source=deterministic" |
| Production (checked 2026-12-08 01:08 UTC): scout tick off and pools not re-checked yet; on main, log reads re-check pools (cron optional) | Production: `GET https://anonl.fun/api/scout/tick` returned `401` at 2026-12-07 22:09 UTC and again at 2026-12-08 01:08 UTC (no `CRON_SECRET`; `src/app/api/scout/tick/route.ts`), and `GET https://anonl.fun/` at 2026-12-08 01:08 UTC still serves the `8f7b95e` build (deployed 2026-12-07 21:21 UTC), which predates PR #100 read-through re-checks (`anonl_scout_log` at 2026-12-07 22:09 UTC read `storageBackend: postgres`, 2 scans compared, scorecard 1 followed, 0 re-checked). On `main` (`c1d7e9e`, PR #100 `4994a79`), a read of `/scout` or `anonl_scout_log` that advances the log also starts `followUpScoutPools` in the background via `after()` (`src/lib/ai/scout-log-props.ts:24, 70-110, 169-171`; at most once a minute via `followClaimedAt` CAS in `src/lib/ai/scout-follow-up.ts:106-120`), so the scorecard fills on reads after the next deploy and `CRON_SECRET` / `GET /api/scout/tick` are optional. |
| Never posted there | `docs/submission/SUBMISSION.md:28` ("It has never posted to the production Board."), `docs/LONG_TAIL.md:42` |
| Scorecard numbers are local | Slide 5 screenshot: `img/scout.json`, local build; `docs/AGENT_SCOUT.md:106-138` (runs 1 and 2 on a local dev server) |
| Keyless: scan shows a dated, labelled saved sample; dossier says live data is unavailable unless asked for that sample's own mint | Scan: `src/lib/coingecko/pool-scan.ts:286` (`sampleResult`, recorded 2026-12-05 18:30 UTC per `docs/LONG_TAIL.md`). Dossier: `lookupTokenDossierForAnswer` in `src/lib/ai/token-dossier-props.ts` returns `live_unavailable` ("Live CoinGecko data is unavailable, so this mint was not looked up") unless the saved WIF sample mint itself is asked for (`src/lib/ai/token-dossier-props.ts:134-144`; added in #88, `cff32e6`) |
| No real-funds payment, swap or payout through the app | `docs/submission/SUBMISSION.md:28` |
| Everything shown runs on main today | Screens captured from a local build of `main` at `9e00f24`; re-checked against `main` at `c1d7e9e`: the scan, dossier and scout cards are unchanged at desktop width since, PR #100 added read-through scout follow-ups behind the same `ScoutLogCard`, and PR #102 verified pixel-identical first screen aside from live Jupiter quotes (`docs/qa/PERFORMANCE.md:65`) |
| Footer: check:deploy 19 ok, 0 FAIL (2026-12-07 22:09 UTC); GET / and /api/scout/tick 401 re-checked 2026-12-08 01:08 UTC | Output of `bun run check:deploy -- --base https://anonl.fun --read-only` started 2026-12-07 22:09:34 UTC: "Summary: 19 ok, 0 FAIL (read-only)"; read-only `GET https://anonl.fun/` (`ui-chip min-h-7 py-0.5`, pre-#93 build) and `GET https://anonl.fun/api/scout/tick` (`401`) re-checked at 2026-12-08 01:08 UTC |

## Slide 11: links

| Claim | Source |
| --- | --- |
| Repo URL | `docs/submission/SUBMISSION.md:41, 63` |
| `bun install && bun dev` | `README.md:7` |
| JUDGING.md, demo MP4 paths | files exist under `docs/submission/` |
| Site: anonl.fun serves 8f7b95e (2026-12-07 21:21 UTC) | Slide 10 rows above |

## Dropped while drafting (not traceable or too strong)

- "Autonomous" for the scout: the cron tick runs unattended only once deployed with `CRON_SECRET`, which is optional and not set in production; on `main` (since PR #100) log reads also advance and re-check followed pools, so Slide 5 says "each tick, or a read that advances the log" instead.
- "The Action returns an unsigned transaction" without the routing condition: replaced by "With routing configured, …".
- "Sourced from CoinGecko" for the flag count: the count is app-computed from CoinGecko fields; reworded.
- `/simple/price`, `/coins/{id}/market_chart` and `/coins/top_gainers_losers` from the submission text: not called from `src/lib/coingecko/**`, so left off the endpoint slide.
