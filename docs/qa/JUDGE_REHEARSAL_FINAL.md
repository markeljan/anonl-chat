# Final judge rehearsal (2026-12-08)

A judge with 10 minutes who has never seen the project, played end to end in a real browser on 2026-12-08, starting from `origin/main` at `60839ea` (#119). Branch: `markeljan/judge-rehearsal-final`.

**What ran.** Playwright (`playwright-core`, Chrome channel; WebKit for the first screen) at 1440×900 and 390×844, driven by [`scripts/qa/judge-walk.mjs`](../../scripts/qa/judge-walk.mjs) (one PNG and one JSON record per step). Emulated viewports in headless browsers, not a physical phone.

| Server | How it was started | Port |
| --- | --- | --- |
| Fresh clone, keyless | `git clone https://github.com/markeljan/anonl-chat` into a temp dir, then README "Run locally" as written: `bun install`, `bun dev` (`PORT=3991`) | 3991 |
| Worktree, keyed production build | `bun --no-env-file run build`, then only `COINGECKO_API_KEY` taken from the owner's env file (never printed), `PORT=3995 bun --no-env-file run start` | 3995 |
| Worktree, keyless production build | `COINGECKO_API_KEY= PORT=3993 bun --no-env-file run start` (after-fix terminal screenshot) | 3993 |
| Production | `https://anonl.fun`, GET and MCP reads only | — |

## Step 1: fresh clone, "Run locally" as written

| Measure | Result |
| --- | --- |
| `git clone` | 3 s |
| `bun install` (warm Bun cache) | 2 s |
| `bun install` with an empty cache (`BUN_INSTALL_CACHE_DIR` set to a new folder, `node_modules` removed) | 9 s |
| `bun dev` to first `GET /` 200 | 5 s |
| `.env` needed | No |
| `git status` after `bun dev` | Clean (AGENTS.md not rewritten) |

**Pass.** "Run locally in 60 seconds with no API keys" holds with room to spare. One cosmetic line on install: `Blocked 1 postinstall` (`@reown/appkit`'s version check, a Privy dependency); the app does not need it. **Finding (fixed):** under `bun dev` the Next.js dev badge ("N") sat on the footer's **Data by CoinGecko API** link at the bottom left of every screen, at both widths ([before / after, 390 px](judge-rehearsal-final/19-dev-badge-before-after-390.png)).

## Step 2 and 3: the judge path in a browser

Times are from pressing Send (or clicking) to the reply card being on screen. Keyless times are against `bun dev` on the fresh clone; keyed times are against the keyed production build. Nothing took over 3 s; the slowest was the keyed WIF dossier (1.9 s, seven CoinGecko calls). No step had horizontal page overflow, a card wider than the viewport, or a console error, at either width, keyless or keyed.

| # | Step | Keyless (1440) | Keyed (1440) | Labels on screen | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | First screen | Seeded Blink card "live Jupiter quote", **Latest from the scout** with "Saved sample", topic tag "Saved CoinGecko data", footer credit | Same card; teaser "Saved sample" on a fresh server (no stored log yet); no topic tag | Data by CoinGecko API, App-computed | Pass (Chromium and WebKit, both widths) |
| 2 | `/scan` → Send | 0.4 s, six saved rows, "SAVED SAMPLE · NOT LIVE", GT Score "Not in sample" | 0.8 s, six live rows, LIVE, Token GT Score | saved sample / LIVE, `N of 6 flags*`, App-computed, Not investment advice | Pass |
| 3 | Inspect (row 1) | 0.1 s, "was not looked up: live CoinGecko data is unavailable", **Open the saved WIF sample instead** | 0.8 s, live dossier with GT Score, holders and traders | LIVE, App-computed, CoinGecko attribution | Pass (keyless answer is the documented one) |
| 4 | `/token moodeng` | "Not searched: live CoinGecko data is unavailable" + WIF sample button | 0.9 s, five candidates by mint, "Listed on CoinGecko", "Ticker shared by 3*" | LIVE, App-computed | Pass |
| 5 | `/token WIF` | Catalog sentence, then saved WIF dossier | Catalog sentence, then live WIF dossier (48 candles, GT Score 84.0) | saved sample / LIVE | Pass (matches #118) |
| 6 | `/token sol` | Text: native coin, no dossier; points to `/chart SOL` | Same, no CoinGecko call | n/a (no figures) | Pass |
| 7 | `/scout` | Saved sample, "nothing compared", Then vs now and scorecard empty with reasons | "First live look on this server instance", six watched pools, no findings yet | saved sample / LIVE, App-computed | Pass, see finding F4 |
| 8 | `/rwa CRCL` | Saved sample, 11 issuers (4 Solana), tape "needs a server CoinGecko key" | Live, 11 issuers, live Solana tape polling every 5 s | Data by CoinGecko API, App-computed NYSE split | Pass |
| 9 | `/swap 0.5 SOL to USDC` | Live Jupiter quote (no key needed) | Live Jupiter quote | "Live quote from Jupiter · not CoinGecko data", fee split App-computed | Pass, see F6 |
| 10 | `/chart SOL 7d` | "Saved sample, not live" | Live CoinGecko series | Data by CoinGecko API, App-computed | **Finding F2 (fixed):** series drawn in the middle half of the plot |
| 11 | `/vault` | "Saved sample balances" | Same | Saved sample | Pass |
| 12 | `/board` | Guest Board, "Read-only sample · free", every panel "Sample" with attribution | Same | Data by CoinGecko API, App-computed on all four panels | Pass |
| 13 | Guest terminal `help`, `streams`, `tail` | All three answer; `tail` says "Unlock the Board first" | Same; Up arrow recalls the last command (as the film shows) | `[sample]` on every telemetry line | **Finding F1 (fixed):** output cut mid-word ("samp\|le", "obs\|ervations") |

Screenshots (all PNG, under 400 KB):

| | |
| --- | --- |
| Keyless `/scan` | [01](judge-rehearsal-final/01-keyless-scan-1440.png) |
| Keyless Inspect, 390 px | [02](judge-rehearsal-final/02-keyless-inspect-not-looked-up-390.png) |
| First screen, WebKit | [03 keyless 1440](judge-rehearsal-final/03-keyless-first-screen-webkit-1440.png) · [04 keyed 390](judge-rehearsal-final/04-keyed-first-screen-webkit-390.png) |
| Keyed, 1440 | [05 scan](judge-rehearsal-final/05-keyed-scan-1440.png) · [06 inspect](judge-rehearsal-final/06-keyed-inspect-1440.png) · [07 moodeng](judge-rehearsal-final/07-keyed-token-moodeng-1440.png) · [08 WIF](judge-rehearsal-final/08-keyed-token-wif-1440.png) · [09 sol](judge-rehearsal-final/09-keyed-token-sol-1440.png) · [10 scout](judge-rehearsal-final/10-keyed-scout-1440.png) · [11 RWA](judge-rehearsal-final/11-keyed-rwa-crcl-1440.png) · [12 swap](judge-rehearsal-final/12-keyed-swap-1440.png) · [14 vault](judge-rehearsal-final/14-keyed-vault-1440.png) |
| Keyed `/scan`, 390 px | [15](judge-rehearsal-final/15-keyed-scan-390.png) |
| Terminal | [16 before (`main`, 1440)](judge-rehearsal-final/16-terminal-before-main-1440.png) · [17 after (1440)](judge-rehearsal-final/17-terminal-after-1440.png) · [18 after (390)](judge-rehearsal-final/18-terminal-after-390.png) |
| Chart | [13 before (1440)](judge-rehearsal-final/13-chart-before-1440.png) · [20 after (1440, hovered)](judge-rehearsal-final/20-chart-after-1440.png) |
| Dev badge | [19 before / after (390)](judge-rehearsal-final/19-dev-badge-before-after-390.png) |

## Step 4: every pasteable command

Every bash block in README.md and `docs/submission/JUDGING.md` was extracted and run as written with `B` set to the local base.

| Block | Keyless clone (`B=http://127.0.0.1:3991`) | Result |
| --- | --- | --- |
| README, three MCP core tools | `Solana pools · saved sample saved_sample good_gt_score`, six rows; `Token dossier · saved sample (WIF) saved_sample 48 candles 0 of 6 flags`; `Scout log · saved sample not_live 0 scans compared, 0 findings, memory` | Pass |
| README, `bun install` / `bun dev` | Works (Step 1) | Pass |
| JUDGING, Local HTTP checks (9 reads + chat) | All print; RWA `11 issuers, 4 Solana tokens, 0 pools, saved_sample`; chat markers all `True` | Pass |
| JUDGING, Actions / Board / x402 (11 lines) | Headers `2.2.1` + mainnet chain id; `12 threads, 3 reviews, 4 readings, 4 steps`; feed and stream `402`; anonymous post and review `401`; `402 x402 version 2 offers 0` | Pass, matches the doc |
| JUDGING, MCP list / register / bin list | Eight tools; `memory 6 onboarding packets`; `memory 0 listed drops` | Pass |
| JUDGING, long-tail scan | Exactly the documented line `Solana pools · saved sample \| saved_sample \| good_gt_score \| 2026-12-05T18:30:30Z` and six rows; chat markers `True` | Pass |
| JUDGING, token dossier | `True \| Token dossier · saved sample (WIF) \| saved_sample \| partial False \| swap None \| 48 candles \| 8 trades \| 0 of 6 flags \| [] \| holders None`, as documented | Pass |
| `bun run agent:scout -- --base "$B" --once` | The four documented lines, exit 0 | Pass |
| `bun run demo:agent --read-only --base http://localhost:3991` | Five 200s, `Circle RWA · 11 issuers · saved_sample` | Pass |
| `bun run build` then `bun run smoke` in the fresh clone | `22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, then `26 ok, 0 FAIL` (the documented numbers) | Pass |

## Step 5: production read-only (2026-12-08 ~09:18 UTC)

Every GET and MCP read in the README and JUDGING blocks was re-run with `B=https://anonl.fun` (the chat POSTs and the two anonymous write probes were skipped).

| Claim in README / JUDGING | Observed | Holds |
| --- | --- | --- |
| Live CoinGecko data on `/scan` (six live rows) | `Newest Solana pools live good_gt_score`, six rows | Yes |
| Live dossier for WIF: `live`, 48 candles, 8 trades, holders/traders `ok` | Exactly that, `swap WIF` | Yes |
| Postgres scout log; tick off (`401`); followed pools "Not re-checked yet" | `storageBackend: "postgres"`, 9 scans compared, `GET /api/scout/tick` → 401, outcome rows `awaiting_check` / "Not re-checked yet" | Yes |
| `/rwa` live with Solana trade tape | Circle `11 issuers, 4 Solana tokens, 10 pools, live`; tape `25 trade observations, live` | Yes |
| Eight MCP tools; output schemas, annotations and `query` are `main` only | Eight tools, none with `outputSchema` or `annotations`; `anonl_token_dossier {"query":"moodeng"}` → `Invalid params` (mint required) | Yes |
| Agent registry and Raw Bin on Neon | `neon_postgres 6 onboarding packets`, `neon_postgres 0 listed drops` | Yes |
| Actions headers, fee bps, unpaid Board 402 | `2.2.1`, mainnet chain id, `200 100 50 50`, `402` | Yes |

The deployed commit hash (`8f7b95e`) cannot be read from outside; everything observable is consistent with a build that predates #105–#119. Note: the README's MCP block defaults `B` to anonl.fun and includes `anonl_scout_log`, a read that can advance the production log at most once a minute (documented behaviour, not a write by the reader).

## Step 6: the film against `main`

23 frames (one per caption) were pulled from `docs/submission/media/anonl-fun-demo.mp4` and compared with the keyed build.

| Film shows | App on `main` today |
| --- | --- |
| "who holds popcat" lists 5 tokens by mint; Inspect opens the first | Same (`TokenSearchCard`, then dossier). #118 changed only `/token <catalog ticker>` (`/token WIF`, `BONK`, `JUP`), which the film never shows. |
| Scout log "across 8 live scans", Then vs now and a 3-pool scorecard | Same card, but a judge's fresh keyed server shows "First live look" with no findings; the film's log took hours of reads to build. See F4. |
| Guest terminal greeting and `streams` output cut mid-word at the edge ("shar\|e a ticker") | Fixed in this PR: output wraps by word. The film still shows the old wrap. |
| Chip row wraps `/recap` to a second line | Recorded at a narrower window; at 1440 all ten chips fit on one row. Not a behaviour change. |
| "buy 2 sol of bonk" → 2 SOL to BONK Blink with a live Jupiter quote | Same. |
| Up arrow recalls the last terminal command | Same. |

Nothing the film shows is gone or behaves differently on `main`, apart from the terminal wrap, which is now better than the film.

## Findings, ranked by what they would cost with a judge

| # | Finding | Cost | Status |
| --- | --- | --- | --- |
| F1 | Guest terminal output was cut mid-word at the right edge at every width (`tail` → "Type help for samp\|le commands." at 1440; "18 obs\|ervations" at 390; greeting too). It is the last step of the Judge quickstart, so it is the last thing a judge sees. | Medium | **Fixed** |
| F2 | `/chart SOL 7d` drew its 420×132 series in the middle half of the 800 px plot box at 1440 (SVG default `xMidYMid meet`), leaving empty bands on both sides. Looked broken. | Medium | **Fixed** |
| F3 | Under `bun dev` (what README tells a judge to run) the Next.js dev badge covered the footer's **Data by CoinGecko API** link, the attribution the rules require to be visible. | Low–medium | **Fixed** |
| F4 | A judge with a key and a fresh local server sees an empty Scout log ("First live look", no findings, no Then vs now, no scorecard); the film's populated log needs hours of reads. Production has 9 scans compared but still the old build without re-checks. | Medium | Left: needs the owner's redeploy (and ideally `CRON_SECRET`) so anonl.fun shows the populated log the film shows. |
| F5 | Keyless, the scan's Inspect button answers "was not looked up" for every row; only WIF has a saved dossier. Honest and documented, but the core loop's second step is a dead end without a key. | Medium (keyless judges only) | Left: by design (no fabricated figures); the reply offers the WIF sample. |
| F6 | The swap card says "Live quote from Jupiter · not CoinGecko data" and also carries a "Data by CoinGecko API" footer (the cited contributor's source is CoinGecko). Two attributions on one figure can read as a contradiction. | Low | Left: wording choice for the owner; not a defect in what is shown. *(Closed later by #124 — see [CARD_LABELS.md](CARD_LABELS.md).)* |
| F7 | The keyed `/chart` card has no "Live" badge (keyless says "Saved sample, not live"); freshness is only in the reply sentence (then "uses CoinGecko market history"; the market read now says "over the initial 7d chart window (CoinGecko market history)"). | Low | Left: adding a badge is a feature change. *(Closed later by #124 — see [CARD_LABELS.md](CARD_LABELS.md).)* |
| F8 | `bun install` prints `Blocked 1 postinstall` (`@reown/appkit`). | Very low | Left: harmless, from a dependency. |
| F9 | Production still serves the 2026-12-07 build: no name search, no MCP output schemas, no dossier GT Score, no read-through re-checks. README and JUDGING say so accurately. | Medium | Left: owner's deploy. |

## What changed in this PR

- **Terminal word wrap (F1).** `wrapTerminalLine` / `wrapTerminalLines` in [`src/lib/board/terminal-input.ts`](../../src/lib/board/terminal-input.ts) wrap command output, async notices and the greeting at the terminal's width: break at spaces, ignore ANSI colours when measuring and never split one, continue two-column help rows under the description column, hard-break only a word longer than a row. [`WtermTerminalInner.tsx`](../../src/components/terminal/WtermTerminalInner.tsx) redraws the greeting on the first resize while nothing has been typed (a phone's Terminal tab is measured only when shown). Tests: seven new cases in [`terminal-input.test.ts`](../../src/lib/board/terminal-input.test.ts), including every guest command at 40 and 63 columns. QA: [`board-panels.mjs`](../../scripts/qa/board-panels.mjs) asserts `streams` and `tail on` output keep "observations" and "sample commands." whole on a row; it fails on unfixed `main`.
- **QA selectors.** `getByText` only sees one terminal row, so multi-word waits in `board-panels.mjs`, `board-preview.mjs` and `dialogs.mjs` now use `waitForTerminalText` ([`browser.mjs`](../../scripts/qa/browser.mjs)): same patterns, same timeout, rows joined with single spaces. On unfixed `main` it fails at 768 px with the cut "ro om", so it is stricter, not looser.
- **Chart (F2).** [`ChartCard.tsx`](../../src/components/cards/ChartCard.tsx): `preserveAspectRatio="none"` with `vector-effect: non-scaling-stroke` on the line and cursor; the hover dot is a zero-length round-capped stroke so it stays round. Measured after: the line spans 768 of 798 px at 1440 and 269 of 280 px at 390. Test: [`chart-card-ssr.test.ts`](../../src/components/cards/chart-card-ssr.test.ts).
- **Dev badge (F3).** [`next.config.ts`](../../next.config.ts): `devIndicators: false` (build errors still overlay). Test: [`scripts/next-config.test.ts`](../../scripts/next-config.test.ts).
- **Judge walk script.** [`scripts/qa/judge-walk.mjs`](../../scripts/qa/judge-walk.mjs), the replay used for this report (not part of `bun run qa`).

No contract, CoinGecko call, README, JUDGING, SUBMISSION, film or deck change. No assertion or free-text case was removed or weakened.

## Gate

Run on this branch after the last code change (2026-12-08):

| Command | Result |
| --- | --- |
| `bun test` | `1004 pass, 10 skip, 0 fail`, `27,279` expect() calls, `1014` tests across `108` files (the 10 skipped are the real-Postgres block) |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0 |
| `bun run build` | exit 0 |
| `bun run qa` | exit 0: deep links, first screen, mobile path (22 steps), room labels, RWA seeded switch, chat, dialogs, board panels, axe; grounding audit 40 traced, 0 untraced, 0 findings |
| `bun run qa:docs` | `50 Markdown files checked, 0 broken references` |
| `bun run smoke` | `22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, then `26 ok, 0 FAIL` |

## What would a judge mark this down for today?

The local build is solid: every documented command printed what the docs say, every figure on the walk carried its freshness and CoinGecko credit, nothing took over 2 s, and a keyless clone ran in under 15 s. The marks would be lost on **anonl.fun**, which is what most judges open first: it runs a build two days and fifteen PRs behind `main`, so the name search, GT Score in the dossier and the scout's "Then vs now" that the film leads with are not there, and its scout log will never re-check a pool. A judge who reads "runs locally until the next deploy" more than once will reasonably score the live product, not the branch. Second, the agent story depends on time: a fresh keyed server shows an empty scout log, so the "acts on its own" claim rests on the film and dated transcripts rather than anything a judge can watch in 10 minutes. Third, the room set (launchpad, vault, Raw Bin, x402 Board, referrals) is wide and mostly sample-labelled; honest, but a judge may read it as breadth over depth next to a three-step core loop. Redeploying `main` and setting `CRON_SECRET` before judging is the single highest-value action left.
