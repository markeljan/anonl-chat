# Judge cold read 3 (2026-12-07)

> **2026-12-07 note:** production has since been deployed and serves the app code of `main` at `8f7b95e`; the production statements below describe the earlier build. [Production check](../qa/PRODUCTION_CHECK.md)

Third cold read of the AnOnL.fun judge path after PRs #90 (free-text router sweep), #91 (11-slide pitch deck) and #92 (scout scorecard run 2) landed on `main` (`8f7b95e`), paired with a mechanical documentation check (`bun run qa:docs`). Earlier passes are recorded in [JUDGE_COLD_READ.md](JUDGE_COLD_READ.md); findings already fixed there are not repeated.

## What was run

- **Base revision:** `origin/main` at `8f7b95e` on branch `markeljan/cold-read-3`, fresh worktree, `bun install` and `node scripts/copy-wterm-wasm.mjs`.
- **Cold read (before reading `src/`):**
  - Read [README.md](../../README.md) top to bottom, [JUDGING.md](JUDGING.md), and every slide of [anonl-fun-deck.pdf](media/anonl-fun-deck.pdf).
  - **Keyless local server (`PORT=3711`, `COINGECKO_API_KEY=`, `bun --no-env-file run dev`):**
    - Opened `http://localhost:3711/scan` in Orca's headless browser, pressed **Send**, clicked **Inspect** on a scan row (`OTF`), then clicked **Open the saved WIF sample instead**.
    - Switched to `#rwa-stocks`, clicked **/rwa CRCL**, clicked **Cite alpha** and sent the suggested swap command, ran `/chart SOL 7d`, `/vault`, `/scout log` and `/recap`.
    - Switched to **Vercel Board + Terminal Mode** and typed `feed`, `bin list` and `streams` into the `wterm` guest terminal.
    - Verified deep links `/scout`, `/rwa` and `/board`.
    - Typed 10 fresh plain-English judge questions in the chat composer (table below).
    - Ran every README quickstart curl, all 3 README MCP curls, all JUDGING.md local HTTP / scan / dossier curls, `bun run agent:scout -- --base http://127.0.0.1:3711 --once`, and `bun run demo:agent --read-only --base http://127.0.0.1:3711`.
  - **Live CoinGecko-keyed local server (`PORT=3712`, `COINGECKO_API_KEY` only, `bun --no-env-file run dev`):**
    - Opened `http://localhost:3712/scan` (verified zero CoinGecko calls on load; scout strip stayed saved sample), pressed **Send** (6 live pools with Token GT Scores 78.8–82.9), clicked **Inspect** on `SANTAHAT` (live dossier with 6 × 15m candles, 8 recent trades, holders chart, top 10 holders, top 10 traders, unverified deployer link).
    - Ran live MCP `anonl_scan_pools`, `anonl_token_dossier` (WIF: live, `swap: WIF`, `holders/topTraders/holdersChart: ok`), `anonl_scout_log` (`baseline`, `1 scans compared`, `outcomes: none_yet`), live `agent:scout --once --no-state`, live `demo:agent --read-only`, live RWA Circle (`11 issuers, 4 Solana tokens, 10 pools, live`), live trade tape (`25 trade observations, live`), and re-checked the trending-pool question plus the 4 non-passing plain-English questions.
- **Mechanical docs audit (`scripts/qa-docs.ts`):**
  - Scanned `README.md` and all 32 Markdown files under `docs/` (33 files pre-report; 34 files including this report) for broken relative links, images, `#anchors`, `bun run <script>` names, backtick-quoted `src/` / `docs/` / `scripts/` file paths, and `/api/...` routes.
  - Found **3 broken references before fixing** (0 after fixing).
- **Gates:** `bun test`, `bun run typecheck`, `bun run lint`, `bun run build`, `bun run smoke`, `bun run qa:docs`.

## Ten plain-English judge questions (unseen, deterministic router)

Sent in the chat composer on the keyless server (`PORT=3711`, no AI Gateway key); questions 2 and 6–9 were re-checked on the live-keyed server (`PORT=3712`, same deterministic router).

| # | Question typed | Observed reply | Result |
| --- | --- | --- | --- |
| 1 | `What are the newest Solana pools right now?` | `PoolScanCard` (`new` mode, labelled saved sample keyless) | Pass |
| 2 | `Show me trending pools on Solana` | `PoolScanCard` (`mode: "trending"`, title `Trending Solana pools` verified live) | Pass |
| 3 | `Check if WIF is safe — show holders and mint authority` | `TokenDossierCard` (WIF) + `Data only — not investment advice.` | Pass |
| 4 | `Has the scout found anything new lately?` | `ScoutLogCard` (labelled saved sample keyless) | Pass |
| 5 | `Compare Nvidia tokenized stocks on Solana` | `RwaBreakdownCard` for Nvidia (`NVDA`, 13 issuers, 4 on Solana) | Pass |
| 6 | `How much USDC do I get for 2 SOL right now?` | `ChartCard` for `USDC (USDC)` 7d (`$0.9999`) instead of a 2 SOL → USDC Jupiter swap quote | **Defect (open)** |
| 7 | `Show me a 30 day price chart for Bitcoin` | `ChartCard` for `Bitcoin (BTC)` with **`7d`** selected instead of `30d` (same for `30-day`) | **Defect (open)** |
| 8 | `How do your 6 red flags work and what does GT Score mean?` | Honest fallback text (`Sorry, I didn't understand that. Try ...`), no card | Honest fallback |
| 9 | `How can an AI agent connect to this via MCP?` | Honest fallback text (`Sorry, I didn't understand that. Try ...`), no card | Honest fallback |
| 10 | `Can I swap 1 SOL for $ANONL?` | `NO LIQUIDITY YET` card (`$ANONL has no liquidity pool yet, so there is no swap or quote for it.`) | Pass |

Summary: **6 pass, 1 right card / wrong timeframe (`30 day` → `7d`), 1 misrouted (SOL→USDC quote ask → USDC chart), 2 honest no-card fallbacks.** No hallucinations, no fabricated figures, and zero browser console errors.

## Findings

| Where | What | Fixed or open |
| --- | --- | --- |
| `docs/qa/QA_REPORT.md` (line 44–45) | Proxy table listed bare `coingecko` and `cg-live` API prefixes without `[...path]` (no route file handles the bare prefix) and still stated "The current browser UI does not poll it", contradicting `docs/COINGECKO.md` and `docs/submission/CHECKLIST.md` (`RwaBreakdownCard` polls `/api/cg-live/[...path]` every 5 s on `main`). Caught by `bun run qa:docs` (2 of 3 pre-fix broken refs) and cross-read. | **Fixed** (docs) |
| `docs/submission/CHECKLIST.md` (line 65) | Bullet referenced the bare `cg-live` API prefix without `[...path]` (3rd of 3 pre-fix broken refs caught by `bun run qa:docs`). | **Fixed** (docs) |
| `docs/qa/QA_REPORT.md` (line 103) and `docs/qa/API_QA.md` (line 59) | Both stated that moderator authentication "remains open", contradicting PR #18 (`BIN_MODERATOR_KEY` and registered agent session keys documented in `JUDGING.md`, `SUBMISSION.md`, `AGENTS_AND_STORAGE.md` and `SECURITY_AUDIT_2.md`). | **Fixed** (docs) |
| `docs/qa/API_QA.md` (line 5) | Stated the tree has "30 API route files"; `main` now has **33** route files under `src/app/api/` (adding `/api/bin/[id]/anchor`, `/api/quote/seed` and `/api/scout/tick`). | **Fixed** (docs) |
| `docs/RUN_LOCALLY.md` (line 24) | Listed `bun run qa` as 7 browser scripts, omitting `rwa-seeded-switch` (8th script in `scripts/qa.ts`) and `bun run qa:grounding`, and did not include `bun run qa:docs`. | **Fixed** (docs) |
| `docs/submission/SUBMISSION.md` (lines 72, 124) | Stated character counts disagreed with the fenced text: long description said 5,922 chars (actual: **6,059**); Field 4 said 7,312 chars (actual: **7,509**). | **Fixed** (docs) |
| `docs/submission/JUDGING.md` (lines 25, 31, 138) and `docs/submission/PITCH.md` (line 11) | Omitted the `/scout` scorecard and the two 2026-12-07 local live tick runs recorded in `docs/AGENT_SCOUT.md` (Run 1: 80 min, 9 ticks, 10 pools; Run 2: 2 h, 13 ticks, 6 pools; 16 pools total). `JUDGING.md` line 138 also quoted the pre-#88 scout diff line `diff: 0 new …` instead of `diff (app-computed — not a CoinGecko field): 0 new …`. | **Fixed** (docs) |
| `docs/submission/SCOUT_EVIDENCE.md` (line 142) | Stated `bun run test:pg` runs "6 of 6" tests without noting that `main` later added a 7th test (`scout outcomes`), conflicting with `DEPLOY_REHEARSAL.md` and `FRESH_CLONE.md` ("7 tests"). | **Fixed** (docs) |
| `docs/qa/GROUNDING.md` (line 188) | Listed `"should I buy BONK right now?"` returning a SOL→USDC swap quote as "not fixed"; PR #90 fixed advice-seeking asks so it now opens a BONK `ChartCard` with `"Data only — not investment advice."`. | **Fixed** (docs) |
| `docs/submission/SOCIAL.md` (lines 5, 11, 71) | Still pinned to `3ad1981` and `708 tests` (`699 passing`); updated to current branch counts (`832` run / `823` pass across 93 files; `824` / `815` on `8f7b95e`). Tweet 6 stays 230 chars. | **Fixed** (docs) |
| `README.md` (lines 23, 84, 93) | Judge quickstart numbered steps opened with `Open anonl.fun:` even though the lead and `JUDGING.md` direct judges to local `main` for `/scan`. Clarified step lead, added `bun run qa:docs` in Run locally, and linked this report. | **Fixed** (docs) |
| `src/lib/ai/intent.ts` (Q6) | `"How much USDC do I get for 2 SOL right now?"` routes to a 7d `USDC` `ChartCard` instead of a `2 SOL → USDC` `BlinkSwapCard` even though `detectChatIntent` already extracts `inputSymbol: "SOL"`, `outputSymbol: "USDC"`, `suggestedAmount: 2`. | **Open** (code defect; `src/` not touched) |
| `src/lib/ai/intent.ts` (Q7) | `"Show me a 30 day price chart for Bitcoin"` (and `"30-day"`) returns `Bitcoin (BTC)` with `timeframe: "7d"` instead of `"30d"`. | **Open** (code defect; `src/` not touched) |
| `src/lib/ai/intent.ts`, `src/lib/ai/free-text-rules.ts` (Q8–Q9) | Plain-English questions about the 6 red flags / GT Score or connecting an AI agent via MCP fall back to the generic command-list reply (honest, no wrong card). | **Open** (enhancement; `src/` not touched) |
| `docs/submission/media/anonl-fun-deck.pdf` (Slide 9) | Shows `799 tests pass, 0 fail, 9 skipped`, `91 files`, `24680 expect() calls`, `Ran 808 tests` (from `cff32e6` before PR #90); `main` (`8f7b95e`) is `815 pass, 9 skip, 0 fail, 25116 expect() calls, 824 tests across 92 files` (`823 pass / 832 run / 93 files` with this PR). Slide 9's CI summary also omits `Browser QA` (`bun run qa` + `qa:grounding`) and `qa:docs`. | **Open** (deck PDF not regenerated) |
| `docs/submission/media/anonl-fun-deck.pdf` (Slide 10) | States keyless "dossier says live data is unavailable" without noting the WIF sample exception (`docs/submission/deck/CLAIMS.md` line 110 notes it accurately). | **Open** (deck PDF not regenerated) |
| `https://anonl.fun`, `SUBMISSION.md` fields 2 & 6, repo name | Previously open items unchanged: production runs older build `3282e3f`; video URL and team X handles pending human owner input; repo name is `markeljan/anonl-chat`. | **Open** (owner actions) |

## What was not verified

- Live production GETs against `https://anonl.fun` (unchanged from the 2026-12-07 recheck in `CHECKLIST.md`).
- Hosted Neon PostgreSQL persistence, Vercel Cron (`GET /api/scout/tick` scheduler), and multi-instance SSE delivery.
- AI Gateway model-backed chat path (no `AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN` loaded).
- Real-funds swaps, x402 payments, reward payouts, shielded transfers, or on-chain Raw Bin memo anchors.
- Demo video file/duration or `docs/submission/DEMO_VIDEO.md` (owned by a separate lane; untouched).
- Regenerating `docs/submission/media/anonl-fun-deck.pdf` or slide PNGs (out of scope for this PR).
