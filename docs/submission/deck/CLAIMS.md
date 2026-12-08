# Deck claims and where they come from

Every number or factual statement in [deck.html](deck.html), mapped to a file and line on `main`, or to a command output recorded on 2026-12-07 and 2026-12-08. The deck was first built at `cff32e6`, refreshed at `809c2a7`, `c1d7e9e`, `f204f91`, `af5d8a6`, `25becab` and `ccb4b70`, and refreshed again on `main` at `8e09d08` on 2026-12-08 after PR #127 (`1458a64`). What changed on the slides in this refresh: slide 9 (`bun test` `1115 pass` / `1125` tests across `113` files / `27876 expect()` at `8e09d08`, `qa:freetext` `284/284` and `qa:grounding` `30`-case / `40` traced re-measured at `8e09d08`, plus gateway card and text guarding from `#126` and `#127`) and slide 10 (live-vs-`main` scope extended to `#93`–`#127` with scoped launchpad credit, deterministic card slash commands and pattern-based gateway text guard from `#127`). Screenshots were not retaken: they were taken from `9e00f24` by [`scripts/deck/capture.mjs`](../../../scripts/deck/capture.mjs) from a local `bun dev` of `main` on port 3590 started with only `COINGECKO_API_KEY` (plus a throwaway local `CRON_SECRET` to call the scout tick); no `DATABASE_URL`, so the scout log lived in memory. Each capture's JSON sidecar in [img/](img/) records its time and whether the card read live or saved sample. Since then the dossier card gained a "GT Score (CoinGecko)" fact (#108), the scan, dossier and scout cards gained 40 px tap targets below `lg` (#109), `/chart` gained a `LIVE` / `SAVED SAMPLE · NOT LIVE` header badge and CoinGecko credit was restricted to cards carrying CoinGecko data (#124, #126, #127); the slide 4 screenshot predates the GT Score fact and shows only the top of the card.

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
| By name: `/token popcat` lists up to 5 mints (never a guess); listed exact matches first; pools >$10M/<1% or $100K+/<0.01% 24h vol go last (app-computed) | PRs #110, #112, #115: chat router `extractTokenSearchName` `src/lib/ai/free-text-rules.ts`, `TokenSearchCard` `src/components/cards/TokenSearchCard.tsx:85-92, 141-143`; ranking & thin-volume constants `TOKEN_SEARCH_MAX_CANDIDATES = 5`, `THIN_VOLUME_MIN_LIQUIDITY_USD = 100_000`, `THIN_VOLUME_MAX_VOLUME_SHARE = 0.0001`, `isThinVolumePool`, `TOKEN_SEARCH_RANKING_RULE` (`src/lib/ai/token-search-card.ts:10, 19-29`) and `isUnbacked` (`src/lib/coingecko/token-search.ts:117-122`); MCP `anonl_token_dossier` with `query` returns `found: false, reason: "choose_mint", candidates[]` (`src/lib/agents/mcp.ts:646, 665-683`). Keyed local runs: `popcat` marked a $214.6M / $54 copy last (#110); `bonk` ranked CoinGecko-listed exact match `DezXAZ…` first and marked an unlisted $1.73M / $0.63 copy last (#112, #115, `docs/qa/RC2_LEFTOVERS.md:77-79`). Keyless: `{"query":"popcat"}` returns `found: false, reason: "live_unavailable"` and "nothing was searched and no candidates are shown" |
| Inspect, `/token <name>`, `anonl_token_dossier` | `src/components/cards/PoolScanCard.tsx:177-185`, `src/lib/ai/free-text-rules.ts:296`, `src/lib/agents/mcp.ts:643` |
| Screenshot live, 2026-12-07 20:15 UTC | `img/dossier.json` (`live: true`); taken before #108, so the GT Score fact is not in the crop |

## Slide 5: scout

| Claim | Source |
| --- | --- |
| Each tick, or a read that advances the log, diffs the scan and re-checks pools logged as new (then vs now) | `src/app/api/scout/tick/route.ts`; `src/lib/ai/scout-log-props.ts:70-110, 169-171` (read-through re-check via `after()`, at most once a minute); `src/lib/ai/scout-follow-up.ts:106-120`; `src/lib/coingecko/pool-multi.ts:69` (batched re-check); `SCOUT_FOLLOW_MAX = 30` `src/lib/ai/scout-outcomes.ts:18`; `docs/AGENT_SCOUT.md` "What runs unattended" |
| Grouped by flags at first sight (scorecard) | `src/lib/ai/scout-scorecard.ts`; `docs/AGENT_SCOUT.md` Scorecard paragraph |
| The log is read-only; CLI scout is dry-run unless `--post` | `src/lib/ai/scout-log-card.ts:6, 46`; `docs/LONG_TAIL.md` ("It is a dry-run by default. `--post` sends …"), `src/lib/agents/scout-agent.ts` |
| 8 h 11 min local live run: 50/50 ticks, 15 CoinGecko req/tick, 44 pools seen, 28 re-checked, 13 gone or down >50% (0- vs 1-flag gap within chance; not predictive) | [AGENT_SCOUT.md](../../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server) Run 3 (PR #120, 2026-12-08 01:05–09:16 UTC, local `next start` of `main` at `1b90395` with CoinGecko key only): 50/50 ticks HTTP 200, 15 CoinGecko requests on 48 ticks (14 on first 2; 748 total), 44 pools first seen, 30 most recent in final scorecard, 28 re-checked, 13 gone (12 under $0.02) or down >50% (1 down 64.5%) — 2 of 7 with 0 flags and 11 of 21 with 1 flag (app-computed two-sided Fisher exact test p ≈ 0.40, within chance, not predictive). Saved logs: `docs/qa/scout-scorecard/run3/` |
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
| `/onchain/search/pools` with `network=solana` (candidates by mint) | `client.onchain.search.pools.get` `token-search.ts:261` (PR #110) |
| `/onchain/networks/solana/pools/multi/{addresses}` | `onchain.networks.pools.multi.getAddresses` `pool-multi.ts:69` |
| `trending_pools`, `new_pools` | `solana.ts:295, 323` |
| `/news`, `/search/trending` | `client.ts:436, 443` |
| `/rwas/issuers/list`, `/rwas/markets`, `/rwas/{id}`, `market_chart`, `tickers` | `rwa.ts:260, 283, 336, 348/355, 362` |
| `/coins/markets` | `rwa.ts:396, 428` |
| "Cards with CoinGecko data: Data by CoinGecko API" / "App-computed — not a CoinGecko field." | AGENTS.md §4.2; visible on the scan, dossier and scout cards in `img/*.png`; on `main` (`#124`, `#126`, `#127`), CoinGecko credit appears only on cards carrying CoinGecko data (scoped on cited/RWA swap cards, launch cards, `/api/launchpad` and the launchpad drawer, `"No CoinGecko data on this card"` on plain Jupiter swaps and illustrative `/recap`; [CARD_LABELS.md](../../qa/CARD_LABELS.md), [GATEWAY_GROUNDING.md](../../qa/GATEWAY_GROUNDING.md), [GATEWAY_LEFTOVERS.md](../../qa/GATEWAY_LEFTOVERS.md)) |

Not listed on the slide (to keep it short): the three wallet endpoints at `solana.ts:502, 566, 613`.

## Slide 7: agent access

| Claim | Source |
| --- | --- |
| 8 MCP tools, names | `src/lib/agents/mcp.ts:156, 234, 312, 394, 500, 563, 643, 756`; `tools/list` against a local keyless production build of `25becab` returned 8 on 2026-12-08, and against https://anonl.fun returned 8 (production's `anonl_token_dossier` accepts only `mint` and has no `outputSchema`: it predates #105 and #110) |
| MCP SDK audit (77 ok, 0 FAIL) & 2 field trials: keyless vs upstream split, `no_match`, `$` ticker copies | `bun --no-env-file scripts/mcp-agent-audit.ts --base http://127.0.0.1:3819` against a keyless local production build of `25becab` on 2026-12-08: "Audit summary: 77 ok, 0 FAIL". What it covers: [MCP_AGENT_AUDIT.md](../../qa/MCP_AGENT_AUDIT.md), [AGENT_FIELD_TRIAL.md](../../AGENT_FIELD_TRIAL.md), and [AGENT_FIELD_TRIAL_2.md](../../AGENT_FIELD_TRIAL_2.md) (PR #121: `upstreamFailed: true` without `sampleMint` on keyed upstream search errors vs keyless `sampleMint`, MCP-native `no_match`, `tickerKey` stripping leading `$` so `$WIF` and `Wif` get `sameTickerCount: 2`, `outputSchema` descriptions) |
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
| 1115 pass, 10 skip, 0 fail, 27876 expect() calls, 1125 tests across 113 files | Fresh `bun test` on `main` at `8e09d08`, run 2026-12-08 on `markeljan/docs-pass-8` (10 skipped are the real-Postgres block in `src/lib/ai/scout-feed-store.pg.test.ts`, run via `bun run test:pg`; earlier refreshes: 1053 / 1063 / 111 at `ccb4b70`, 1008 / 1018 / 108 at `25becab`, 970 / 980 / 106 at `af5d8a6`, 939 / 949 / 100 at `f204f91`, 852 / 862 / 95 at `c1d7e9e`, 823 / 832 / 93 at `809c2a7`, 799 / 808 / 91 at `cff32e6`) |
| CI: test, typecheck, lint, build, smoke (22+26 ok), browser QA and docs check on every PR and push | `.github/workflows/ci.yml:3-6` (triggers), `25-34` (test, typecheck, lint, build, smoke), `35-52` (Browser QA: `bun run qa`, which ends with `qa:grounding`, `scripts/qa.ts:48-53`), `60-61` (`bun run qa:docs`, `54` Markdown files checked, `0` broken references at `8e09d08`). `bun run smoke` last measured on `25becab` (2026-12-08): `22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, then `26 ok, 0 FAIL` from the official MCP SDK client |
| 284/284 free-text prompts; 30/30 grounding cases, no untraced figure; AI output held to server data (mock model); 77-check MCP audit; clone to first page <15 s; 40 px tap targets | `bun run qa:freetext` on `8e09d08` (2026-12-08): `284/284 passed, 0 failed` (`91` tuned + `48` round-2 + `103` round-3 + `42` token-search incl. #118); `bun run qa:grounding` keyless on `8e09d08` (2026-12-08): `30/30` ok, `40` traced, `130` app-computed, `209` saved-sample, `0` untraced, `0` findings (earlier 27-case keyed run in [RC2_LEFTOVERS.md](../../qa/RC2_LEFTOVERS.md) lines 95–98); model-written tool cards rendered only from server evidence (`groundToolCardSpec`, PR #126, [GATEWAY_GROUNDING.md](../../qa/GATEWAY_GROUNDING.md)) and AI-written gateway text neutralises prices, percentages, multiples and "live" claims on screen (`"[figure removed]"`, `"[unverified]"`) with a one-line note, drops figured `CardStack` headings, renders unknown element types as an empty stack, and keeps `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` deterministic (`neutraliseGatewayText`, `groundGatewayLayoutSpec`, PR #127, verified with `MockLanguageModelV4` only — no real gateway model called; pattern-based so spelled-out numbers and bare 1–2 digit prices pass, and the raw stream still carries the model's text; [GATEWAY_LEFTOVERS.md](../../qa/GATEWAY_LEFTOVERS.md)); `scripts/mcp-agent-audit.ts` on `25becab` (`77 ok, 0 FAIL`); [JUDGE_REHEARSAL_FINAL.md](../../qa/JUDGE_REHEARSAL_FINAL.md) (#122: fresh keyless clone 3 s + warm `bun install` 2 s + `bun dev` 5 s = <15 s to first page); [PHONE_TAP_TARGETS.md](../../qa/PHONE_TAP_TARGETS.md) (#109: Chromium and WebKit at 390×844 and 360×740, emulated, not physical phones) |
| JS 901→427 KiB (first-load JS with Privy set, gzip); local builds, not anonl.fun | [PERFORMANCE.md "Privy on demand"](../../qa/PERFORMANCE.md#privy-on-demand) (#104, measured on a local Mac against local production builds with a 25-character placeholder `NEXT_PUBLIC_PRIVY_APP_ID`, Privy hosts blocked, not `https://anonl.fun`): Lighthouse 13.7.0 mobile median of 3 on `/`, before (`f5bab5c`) 901 KiB, after 427 KiB gzip JS; TBT 212 → 62 ms; score 96 → 100; LCP 1.05 s both. Returning visitors with a stored Privy session still load Privy on load. The keyless build was already at 425 KiB after #102 (same file, "Results" table) |

## Slide 10: honest scope

| Claim | Source |
| --- | --- |
| anonl.fun was last deployed 2026-12-07 at about `8f7b95e`: live /scan, /token <mint>, /scout and 8 MCP tools; deterministic chat | Owner's deploy record (2026-12-07 21:21 UTC, about `8f7b95e`; production exposes no commit hash). Read-only requests to https://anonl.fun on 2026-12-07 22:09 UTC: `/`, `/llms.txt`, `/skill.md`, `GET /api/mcp` 200; `tools/list` returned eight tools; `anonl_scan_pools` six rows `live`; `anonl_token_dossier` for the first row's mint `found: true`, `live`, `partial: false` ([PRODUCTION_CHECK.md](../../qa/PRODUCTION_CHECK.md)). `bun run check:deploy -- --base https://anonl.fun --read-only`, 2026-12-07 22:09 UTC: "swap chat stream — BlinkSwapCard, no liquidity, source=deterministic" |
| Newer main work runs locally until the next deploy: token name search, scout re-checks, MCP fixes from outside-agent tests, phone and UI fixes, AI-chat safeguards (mock-tested) | "Token name search" = name search and catalog tickers (`#110`, `#112`, `#118`); "scout re-checks" = read-through re-checks (`#100`); "MCP fixes from outside-agent tests" = the cold MCP audit and Field Trial 2 fixes (`#105`–`#107`, `#121`, [MCP_AGENT_AUDIT.md](../../qa/MCP_AGENT_AUDIT.md), [AGENT_FIELD_TRIAL_2.md](../../AGENT_FIELD_TRIAL_2.md)); "phone and UI fixes" = Privy on demand (`#102`, `#104`), phone tap targets (`#93`, `#109`), terminal word wrap, full-width chart, Board/stream-badge and contrast fixes, chart freshness badges and scoped CoinGecko/launchpad credit; "AI-chat safeguards (mock-tested)" = server-grounded model cards (`#126`) and the pattern-based gateway text guard (`#127`), both verified with a mock model only.  Full PR-by-PR list (`#93`–`#127`) in [PRODUCTION_CHECK.md](../../qa/PRODUCTION_CHECK.md#production-and-main): includes `#118` (`/token <catalog ticker>`), `#121` (Field Trial 2 MCP fixes), `#122` (guest terminal word wrap, full-width `/chart` plot, `devIndicators: false`), `#124` (`/chart` `LIVE` / `SAVED SAMPLE · NOT LIVE` header badge, CoinGecko credit only on cards carrying CoinGecko data; [CARD_LABELS.md](../../qa/CARD_LABELS.md)), `#126` (model-written tool cards rendered only from server evidence plus scoped `TokenLaunchCard` credit; [GATEWAY_GROUNDING.md](../../qa/GATEWAY_GROUNDING.md)), and `#127` (pattern-based gateway text guard replacing prices, percentages, multiples and `"live"` claims on screen with `"[figure removed]"` / `"[unverified]"` plus a one-line note, dropping figured `CardStack` headings, rendering unknown element types as an empty stack, keeping `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` deterministic, and updating `/api/launchpad` and the launchpad drawer credit to `"Saved 2026-12-05 quote price: Data by CoinGecko API"`; mock-model tested only, no real gateway model called, spelled-out numbers and bare 1–2 digit prices pass, raw stream unchanged; [GATEWAY_LEFTOVERS.md](../../qa/GATEWAY_LEFTOVERS.md)). Production still predates them, re-checked read-only on 2026-12-08: `curl -s https://anonl.fun | grep -c 'lg:min-h-7'` printed `0` |
| Production scout tick is off and pools are not re-checked there; never posted. Scorecard numbers (incl. 8 h 11 min run) are local | `GET https://anonl.fun/api/scout/tick` returned `401` at 2026-12-07 22:09 UTC and 2026-12-08 (no `CRON_SECRET`; `src/app/api/scout/tick/route.ts`); the deployed build predates PR #100 read-through re-checks (`anonl_scout_log` at 2026-12-07 22:09 UTC: `storageBackend: postgres`, 2 scans compared, 1 followed, 0 re-checked). Never posted: `docs/submission/SUBMISSION.md` ("has never posted to production"). Scorecard numbers: slide 5 screenshot `img/scout.json` (local build), `docs/AGENT_SCOUT.md` runs 1, 2 and 3 (8 h 11 min) on local builds |
| Without a CoinGecko key: /scan shows a dated saved sample; other tokens and name searches are not looked up (the MCP reply also tells a keyed upstream failure apart with `upstreamFailed: true`) | Scan: `src/lib/coingecko/pool-scan.ts:286` (`sampleResult`, recorded 2026-12-05 18:30 UTC per `docs/LONG_TAIL.md`). Dossier: `src/lib/ai/token-dossier-props.ts:135-153` (`live_unavailable` unless the saved WIF sample mint itself is asked for; #88, #108 hint). Name search keyless: `tokenSearchUnavailableMessage` (`src/lib/ai/token-search-card.ts:129-131`), MCP returns `sampleMint`; keyed upstream failure: `tokenSearchUpstreamFailedMessage` (`src/lib/ai/token-search-card.ts:137-139`), MCP returns `upstreamFailed: true` and omits `sampleMint` (#115, #121) |
| No real-funds payment, swap or payout through the app | `docs/submission/SUBMISSION.md` honest scope paragraph |
| Everything shown runs on main today | Screens captured from a local build of `main` at `9e00f24`; the scan, dossier and scout cards still render on `main` at `8e09d08` (since then: #100 read-through re-checks behind the same `ScoutLogCard`, #108 adds a GT Score fact to the dossier, #109 changes tap-target classes below `lg` only and reports 0 changed header pixels at 1280×800 in [PHONE_TAP_TARGETS.md](../../qa/PHONE_TAP_TARGETS.md), #122 fixes terminal word wrap and full-width `/chart` plotting, #124 adds `/chart` freshness badges and scoped CoinGecko credit, #126 grounds model-written tool cards to server evidence, and #127 guards gateway text and layout headings on screen, routes grounded card slash commands deterministically, and scopes launchpad API/drawer credit) |
| Footer: Production deploy check: 19 ok, 0 fail (2026-12-07 22:09 UTC); still the 2026-12-07 build on 2026-12-08 (docs/qa/PRODUCTION_CHECK.md) | Output of `bun run check:deploy -- --base https://anonl.fun --read-only` started 2026-12-07 22:09:34 UTC: "Summary: 19 ok, 0 FAIL (read-only)"; read-only `curl -s https://anonl.fun | grep -c 'lg:min-h-7'` printed `0` on 2026-12-08 |

## Slide 11: links

| Claim | Source |
| --- | --- |
| Repo URL | `docs/submission/SUBMISSION.md:41, 63` |
| `bun install && bun dev` | `README.md:7` |
| JUDGING.md, demo MP4 path (`2:45, captioned`) | files exist under `docs/submission/`; film duration `2:45` (`165.0 s`, captioned) in `docs/submission/DEMO_VIDEO.md:1, 17` (PR #117) |
| Site: anonl.fun deployed 2026-12-07 at about 8f7b95e | Slide 10 rows above |

## Dropped while drafting (not traceable or too strong)

- "Name search finds the token": #110 deliberately returns candidates by mint and never picks one, so the slide says "lists candidates by mint, never a guessed dossier".
- A deployed-features claim for #104–#111: none of them is on anonl.fun yet (slide 10).
- Slide 9's earlier "keyless local JS 884→425 KiB" replaced by the Privy-configured figure (#104), which is the case production would see once redeployed; both are local measurements.

- "Autonomous" for the scout: the cron tick runs unattended only once deployed with `CRON_SECRET`, which is optional and not set in production; on `main` (since PR #100) log reads also advance and re-check followed pools, so Slide 5 says "each tick, or a read that advances the log" instead.
- "The Action returns an unsigned transaction" without the routing condition: replaced by "With routing configured, …".
- "Sourced from CoinGecko" for the flag count: the count is app-computed from CoinGecko fields; reworded.
- `/simple/price`, `/coins/{id}/market_chart` and `/coins/top_gainers_losers` from the submission text: not called from `src/lib/coingecko/**`, so left off the endpoint slide.
