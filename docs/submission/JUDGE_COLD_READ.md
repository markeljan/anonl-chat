# Judge cold read (2026-12-05)

> **2026-12-07 note:** production has since been deployed and serves the app code of `main` at `8f7b95e`; the production statements below describe the earlier build. [Production check](../qa/PRODUCTION_CHECK.md)

A pass through the repository as a judge with ten minutes and no keys would make it. The judge followed README.md and JUDGING.md literally, ran every command they name, and checked the claims in SUBMISSION.md and PITCH.md against the code.

## What was run

- **Checkout.** A fresh `git clone` of `origin/main` at `e4b93d9` into a temp directory outside the worktrees, with no `.env*` files and no CoinGecko, AI Gateway, Privy or database variables in the shell.
- **Install and dev server.** `bun install`, then `PORT=3417 bun dev`.
- **README quickstart curls.** The four quickstart curls against `B=http://127.0.0.1:3417`, plus the `/scan` MCP curl and the `/token` MCP curl.
- **JUDGING.md local checks.** Every command in "Local HTTP checks", "Long-tail pool scan" and "Token dossier": 24 curls in all.
- **Agents.** `bun run agent:scout -- --base $B --once` and `bun run demo:agent --read-only --base $B`.
- **Browser walk.** Headless Chrome via `playwright-core` on both `127.0.0.1` and `localhost`:
  - each of the ten chips in order;
  - **Inspect** on a scan row;
  - `#rwa-stocks` → **/rwa CRCL**, then **Cite alpha** and sending the suggested command;
  - typed `/chart SOL 7d`, `/vault`, `/token <WIF mint>` and `/scout`;
  - **Vercel Board + Terminal Mode** with the guest terminal.
- **Build and smoke.** `bun run build`, then `bun run smoke`.
- **Production.** Read-only GETs and the MCP `tools/list` POST against https://anonl.fun.
- **Claim checks.** CoinGecko endpoint and parameter claims grepped against `src/lib/**`. The film length came from `ffprobe` and the test counts from `bun test`.

**Time to first working screen: 19 seconds** from the start of `git clone` to an HTTP 200 on `/` (Bun's package cache was warm; a cold `bun install` adds the download time). The first dev compile of `/` took 3.2 s. `bun run build` took 12 s wall-clock.

**Results that matched the docs (at `e4b93d9`).**
- **Quickstart curls.** Action headers `2.2.1` / mainnet / CORS, Circle `3 issuers, 1 on Solana, saved_sample` with the NYSE split, eight MCP tools, and unpaid Board 402.
- **Scan and dossier.** The scan MCP printed three `Not checked` rows. The dossier MCP printed `Token dossier · saved sample (WIF) saved_sample 48 candles 0 of 6 flags`.
- **JUDGING.md checks.** All 24 printed what the guide says:
  - Board preview: 12 threads, 3 reviews, 4 readings, 4 steps.
  - Private feed and stream: 402. Anonymous post and review: 401. x402: v2 with 0 offers.
  - Chat markers: all `True`.
- **Agents.** The scout printed `8 tools`, `3 rows · saved_sample` and `nothing to post`, and exited 0. The demo agent made five 200s.
- **Smoke.** `19 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, the same as JUDGING.md at that commit.
- **Production.** Five MCP tools, Circle `11 issuers, 4 Solana, live`, 402 on the unpaid Board, and 404 on `/api/chart`. This matches the docs' "production runs an older build".
- **Film.** 160.0 s, which is 2:40 as stated.
- **Claims against code.**
  - Scan: megafilter with `good_gt_score`, `reserve_in_usd_min` 5000, and `pool_created_at_desc` / `h24_trending`.
  - Dossier: `ohlcv` minute/15 and hour/1, trades `per_page` 8, and `top_holders`, `top_traders` and `holders_chart`.
  - Other endpoints: `trending_pools`, `/search/trending`, `/coins/top_gainers_losers`, `/news`, `/coins/{id}` and `/coins/{id}/market_chart`, and the decimals lookup via `onchain/networks/solana/tokens/{mint}`.
  - Scout: default interval of 15 minutes (`DEFAULT_SCOUT_INTERVAL_MIN`).
  - Gallery: 13 captures.

## Recheck on the merged tree (`8ed5825`)

`main` moved to `572d033`, picking up #59 (refreshed saved samples) and #60 (keyless polish and the `/scan`, `/scout`, `/rwa` and `/board` deep links). The recheck merged it into this branch as `8ed5825` and repeated everything above that could change on a fresh clone of that commit, keyless, on port 3417:
- the four README quickstart curls;
- all 24 JUDGING.md local checks;
- `agent:scout --once` and `demo:agent --read-only`;
- the deep links;
- `bun run build`, then `bun run smoke`;
- `bun test`.

| Check | At `e4b93d9` | At `8ed5825` |
| --- | --- | --- |
| Circle curl (README quickstart) | `Circle 3 issuers, 1 on Solana, saved_sample` | `Circle Internet Group 11 issuers, 4 on Solana, saved_sample`; the NYSE split is now -21.88% regular, -21.65% off-hours |
| Circle curl (JUDGING local checks) | `3 issuers, 1 Solana tokens, 1 pools` | `11 issuers, 4 Solana tokens, 1 pools` |
| `demo:agent --read-only` | `Circle RWA · 3 issuers · saved_sample` | `Circle RWA · 11 issuers · saved_sample` (AGENT_DEMO.md already says 11 after #59) |
| Dossier note | WIF capture 11:09 UTC | WIF capture 17:22 UTC (README and JUDGING already updated by #59) |
| Deep links | not present | `/scan`, `/scout` and `/rwa` answer 307 to `/?q=<command>` and put the command in the composer (it is not sent until **Send**). `/board` opens Board mode. Checked in headless Chrome on `127.0.0.1`. |
| `bun test` | 621 run, 613 pass, 8 skip | 626 run, 618 pass, 8 skip (631 run, 623 pass after #62, at `6a26257`) |
| Smoke | 19 ok | 19 ok |

Everything else printed the same as before: the scan, dossier, Board, x402 and MCP outputs, and the scout lines.

The README and JUDGING curls print the API's figures rather than hard-coding them, so no expected output there changed. Two dated notes that quoted the old keyless Circle sample now say the sample changed in #59 (JUDGING "Earlier hosted run", QA_REPORT "Judge instructions"). #62 (swap dialog fixes) then landed and was merged as `6a26257`; it changes no documented output, and SOCIAL.md names that commit for its 623 count. The README "Where to look" lead and the JUDGING opening now name the `/scan` deep link.

## Findings

| # | Step | What happened | Status |
| --- | --- | --- | --- |
| 1 | README "Running locally": open the app on `127.0.0.1` (the host the docs use for `B`) | Under `bun dev`, Next.js 16 blocks its dev resources for `127.0.0.1`. The page renders but never becomes interactive: all ten chips did nothing (0 characters added after each click). `localhost` worked. The README said "both hostnames serve HTTP". | **Fixed.** `allowedDevOrigins: ["127.0.0.1"]` in `next.config.ts`. Re-run on a fresh dev server: a chip click adds its card on both hosts. The README wording is corrected. |
| 2 | `bun dev` in a fresh clone | Next.js appended 18 lines to the tracked `AGENTS.md`, so a judge's checkout is dirty after the first command. | **Fixed.** `agentRules: false` and `experimental.agentUpgrade: false`. Re-run: `git status` shows no `AGENTS.md` change. |
| 3 | README "Judge quickstart" | The quickstart sends the judge to anonl.fun first. The long-tail agent (scan, dossier, scout), which is the track's core, appears only in step 4 and does not exist on production. A judge following steps 1–3 never sees it. | **Fixed (docs).** A "Where to look" lead says the agent is local-only, keyless output is a labelled sample, and the film shows the live path. |
| 4 | README top image | The hero GIF shows Raw Bin and the Board, not the long-tail agent. The README never shows a live scan. | **Fixed.** Added a still of the live `/scan` card from the walkthrough (`public/screenshots/scan-live-film.png`, frame at 0:06, which carries the film's "Local build · live CoinGecko data" banner), captioned with its source and the keyless/production caveat. |
| 5 | JUDGING.md "Start with the /scan pools chip" | Did not say the chip is absent on anonl.fun or that a keyless build shows three empty sample rows. | **Fixed (docs).** |
| 6 | JUDGING.md scout expected output | Listed three lines joined by "then". The scout prints a `diff: 3 new · …` line in between. | **Fixed (docs).** |
| 7 | SOCIAL.md test counts | Said 602 tests (on 302b3f3). `bun test` on `e4b93d9` gives 621 run, 613 pass, 8 skip. | **Fixed.** Now 623 on `6a26257` after merging `main` (see the recheck). The tweet length is unchanged. |
| 8 | QA_REPORT.md test count | "193 tests across 35 files" had no revision, so it reads as current next to 613. | **Fixed.** Marked as the count at that sweep's revision, with the current count beside it. |
| 9 | SUBMISSION.md evidence list | "two embedded screenshots" no longer described the README top. | **Fixed.** |
| 10 | Production (anonl.fun) | Old build: no `/scan`, `/token`, `/scout`, `/api/chart` or guest Board, and five MCP tools. Every long-tail claim can be checked only locally or in the film. | **Open.** Needs a deploy (out of scope for this run). |
| 11 | Keyless local build | The core feature shows no data: the scan has three rows reading "Not checked", the dossier is a saved WIF capture, and the scout says "nothing to post". It is honest and labelled, but a keyless judge cannot see a single flag count computed. | **Open.** See recommendation 1 and 5. |
| 12 | SUBMISSION.md fields 2 and 6 | The video URL and team X handles are still "pending". Both are required fields. | **Open.** Human action. |
| 13 | README length | 200 lines, many paragraphs over 150 words (the token dossier section alone is about 1,000 words). A 10-minute reader will skim past the evidence. | **Open.** Recommend trimming the README to the pitch, quickstart, screenshots and links, and moving the dossier, tape and memo-anchor detail to `docs/`. This was not done here to avoid colliding with open PR #59's README lines. |
| 14 | `bun run smoke` coverage | Smoke (19 checks) never calls `anonl_scan_pools`, `anonl_token_dossier` or `/scout`, which are the features the submission is judged on. | **Open.** Add keyless-sample checks for the three tools to `check:deploy` behind a flag (production would fail them until the deploy), or to `smoke` only. |
| 15 | Repository name | The repo is `markeljan/anonl-chat` while the product is AnOnL.fun. A judge may wonder whether they have the right repo. | **Open.** Owner decision: rename the GitHub repo (GitHub redirects the old URL) and update field 1. |
| 16 | Guest terminal by keyboard | Not reproduced. Headless typing into the wterm canvas did not run commands, but the terminal's `feed`, `bin list` and `streams` buttons work and the terminal already shows the sample feed. This is likely an automation limit. | **No change.** |

**Count: 9 fixed, 6 open, 1 not reproduced.**

## Top 5 things that would most raise the score

Ranked against the listing's criteria (usefulness, CoinGecko data at work, execution, Solana integration, design and demo, agent autonomy and grounding).

1. **Deploy `main` to anonl.fun with `COINGECKO_API_KEY`, `CRON_SECRET` and `DATABASE_URL` set.** Every long-tail claim (scan, dossier, scout log, three MCP tools) then becomes clickable where judges actually click, with live flags instead of "Not checked". This moves usefulness, execution and autonomy at once. After the deploy, run the CHECKLIST production checks and update the "older build" sentences.
2. **Publish the film link (field 2) and fill field 6.** The film is currently the only place a judge sees live scan, dossier and scout data. An unpublished video on a required field can disqualify the entry outright.
3. **Let the scout tick run on production for days before the deadline.** `/scout` and `anonl_scout_log` would then show a real history of new pools and flag changes, not "2 live scans compared". This is the strongest evidence for "acts reliably on its own", the track's own question.
4. **Shorten the README to one screen of pitch, quickstart and evidence links.** Lead with the scan still and the three MCP curls. Today the evidence is correct but buried in sections of up to 1,000 words.
5. **Give keyless judges something real to look at.** Replace the three empty scan rows with a dated, clearly labelled recorded live scan (as the dossier already does with its WIF capture), and add keyless scan/dossier/scout checks to `bun run smoke`. A judge without a key would then see actual flag counts and a CI-verified long-tail path.

## Later on `main`

The tables above are what printed at `e4b93d9` and `8ed5825`. These items closed on later `main` and are not rewritten in those tables:

- Findings 11 and 14, and recommendation 5: the keyless scan is six recorded live-scan rows from 2026-12-05 18:30 UTC with figures (`saved_sample`), and `bun run smoke` calls the three long-tail MCP tools. Smoke now reports `22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, then the MCP SDK client reports `25 ok, 0 FAIL`.
- Finding 13 and recommendation 4: README.md is 82 lines, with the scan still and the MCP curls on the first screen.
- Finding 7: SOCIAL.md test counts were recounted again (707 run, 699 pass, 8 skip).

Still open from this read: finding 10 (production is an older build), finding 12 (video URL and team handles), finding 15 (GitHub repo name `anonl-chat`).

## Third pass (2026-12-07, at `3ad1981`)

A second judge cold read after the work that landed on `main` since the `8ed5825` recheck (GT Score on scan rows, scout then vs now, MCP SDK conformance, first-screen scout strip, docs audit, real-Postgres follow-up). Same method: ten minutes, no keys.

### What was run

- **Checkout.** A fresh `git clone` of `origin/main` at `3ad1981` into `/tmp/anonl-judge-cold-peY3St/anonl-chat` (outside the worktrees). Only `.env.example` was present. The shell had no CoinGecko, AI Gateway, Privy or database variables.
- **Install.** `bun install` (printed `Blocked 1 postinstall`; the project's `postinstall` still copied `public/wterm.wasm`) and `node scripts/copy-wterm-wasm.mjs`.
- **Dev server.** `PORT=3471 bun dev`. After stopping it, `git checkout AGENTS.md`. `B=http://127.0.0.1:3471`.
- **README.md.** The four Judge-quickstart curls, the three long-tail MCP `tools/call` curls, and the first-screen HTML / deep-link GETs.
- **JUDGING.md.** Every command under Production checks, Local HTTP checks, Long-tail pool scan, Token dossier, Long-tail scout agent, and Keyless smoke test.
- **Agents.** `bun run agent:scout -- --base $B --once` (this run also passed `--no-state` so the clone would not write `.scout-state.json`) and `bun run demo:agent --read-only --base $B`.
- **Gates.** `bun run build`, `bun run smoke`, `bun test`.
- **Production.** Read-only GETs and MCP `tools/list` against https://anonl.fun.
- **Claims.** SUBMISSION.md, PITCH.md, CHECKLIST.md, LONG_TAIL.md, COINGECKO.md and AGENT_SCOUT.md checked against `src/` and those GETs. Listing page: https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data.

### Results that matched (keyless clone)

README quickstart and JUDGING local curls printed what those files already said at `3ad1981`:

- Action headers `2.2.1` / Solana mainnet / CORS. Circle `11 issuers, 4 on Solana, saved_sample`. MCP eight tools (`anonl_register`, `anonl_submit_bin`, `anonl_read_board`, `anonl_create_blink`, `anonl_scan_pools`, `anonl_scout_log`, `anonl_token_dossier`, `anonl_check_rewards`). Unpaid Board 402.
- Scan MCP: `Solana pools · saved sample saved_sample good_gt_score` with six recorded rows from `2026-12-05T18:30:30Z` (ACR/SOL 0, QRL/SOL 1, OTF/SOL 1, QRL/SOL 0, UOX/SOL 0, FSD/SOL 1 of 6 flags). Every row `gtScoreStatus: not_recorded`, `gtScore` null.
- Dossier MCP: `True | Token dossier · saved sample (WIF) | saved_sample | partial False | swap None | 48 candles | 8 trades | 0 of 6 flags | [] | holders None`.
- Scout MCP: `Scout log · saved sample not_live 0 scans compared, 0 findings, memory`; `outcomes.state: "no_live_data"`.
- Board preview: `saved_sample 12 threads, 3 reviews, 4 readings, 4 steps`. Private feed and stream 402. Anonymous post and review 401. x402 v2 with 0 offers. Chart `SOL 7d 25 points, Saved sample, not live`. Trending `saved_sample 3 pools`. RWA overview 6 assets. cg-live 0 trades `saved_sample`. Alpha 10 items `partly_saved`. Fees 200/100/50/50. Chat markers all `True`. Agents register `memory 6 onboarding packets`. Bin list `memory 0 listed drops`.
- Deep links 307: `/scan` → `/?q=/scan new solana pools`, `/scout` → `/?q=/scout`, `/rwa` → `/?q=/rwa circle-internet-group`, `/board` → `/?mode=board`.
- First-screen HTML: title `AnOnL.fun — The Internet, But For Agents`; **Latest from the scout**; **Run /scan pools**; `pool name "ACR / SOL" · liq $575.0K · 0 of 6 flags`. No `AnOnL.chat` in the local HTML.
- Scout `--once`: `GET /api/mcp 200: 8 tools, anonl_scan_pools listed`; `tools/call anonl_scan_pools 200: 6 rows · saved_sample · as of 2026-12-05T18:30:30Z`; `diff: 0 new · 0 flag changes · 0 liquidity/volume moves · 0 unchanged`; `dataFreshness is saved_sample (not fully live CoinGecko data): nothing to post.`
- Demo agent: five HTTP 200s and `Circle RWA · 11 issuers · saved_sample`.
- `bun test`: 708 run, 699 pass, 9 skip, 0 fail, 23952 `expect()`, 81 files.
- `bun run smoke`: `22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`, then MCP SDK client `25 ok, 0 FAIL`.
- `bun run build`: succeeded (`/scan`, `/scout`, `/rwa`, `/board`, `/api/scout/tick` present).

Production GETs (https://anonl.fun) still match the documented older build: title `AnOnL.chat — The Internet, But For Agents`; five MCP tools; Circle `11 issuers, 4 Solana tokens, live`; unpaid Board 402; `GET /api/chart` 404; `/scan`, `/scout`, `/rwa`, `/board`, `/api/scout/tick` 404; anonymous `GET /api/board/feed` 200; `GET /api/coingecko/ping` 200; `/api/launchpad` name `AnOnL.chat` and JSON contains `0.042`; anonymous Board post 400; `/robots.txt`, `/sitemap.xml`, Open Graph 404; `/llms.txt` and `/skill.md` 200; `anol.fun` redirects to `https://anonl.fun/`; x402 three offers; cg-live 25 trades `live`; HTML has no scout strip.

### What was wrong and fixed

The named README and JUDGING commands already printed the numbers they claimed. The inaccuracies were omissions in the judge-facing copy after #71–#77:

| # | Claim vs tree | Evidence | Fix |
| --- | --- | --- | --- |
| 1 | README / JUDGING / SUBMISSION / PITCH / COINGECKO described `/scan` token info as authorities, honeypot, holders and top-10 share, and omitted each row's own GT Score | Local scan JSON: `gtScoreStatus` all `not_recorded`. `src/lib/coingecko/pool-scan.ts`, `src/lib/ai/pool-scan-card.ts` (`meets_floor` / `below_floor` / `missing` / `info_unavailable` / `not_recorded`; keyless UI "Not in sample") | Named GT Score on scan rows and the keyless "Not in sample" / `not_recorded` state |
| 2 | README / JUDGING / SUBMISSION / PITCH omitted the first-screen **Latest from the scout** strip and that page load does not call CoinGecko | Local `GET /` HTML. `src/lib/ai/scout-teaser-load.ts` reads the stored feed (or `SAMPLE_POOL_SCAN_ROWS`) with no CoinGecko call | Documented the strip; added README still `docs/qa/first-screen/scout-teaser-keyless-1280.png` |
| 3 | README / SUBMISSION / PITCH omitted scout then vs now (`/onchain/networks/solana/pools/multi`, 48h, 30 pools) and keyless `outcomes.state: no_live_data` | Scout MCP JSON `outcomes.state: "no_live_data"`. `src/lib/ai/scout-outcomes.ts`, `src/lib/coingecko/pool-multi.ts` | Named then vs now and the keyless `no_live_data` state. LONG_TAIL.md and AGENT_SCOUT.md already had the mechanics; LONG_TAIL's in-app / unattended bullets now mention them too |
| 4 | Listing "What to submit" asks the README for "How Coingecko API is used", "How Solana is used", and two to four screenshots. README had those maps only as `docs/` links and one screenshot | Listing page, 2026-12-07. README at `3ad1981` had one still (`public/screenshots/scan-live-film.png`) | Added short How CoinGecko / How Solana sections and a second README still of the keyless first screen |
| 5 | SOCIAL.md said 707 run / 8 skip | `bun test` at `3ad1981`: 708 run, 699 pass, 9 skip, 0 fail | Recounted. Tweet 6 still 230 characters. Draft pin moved from `9e20996` to `3ad1981`. Tweet 2 now names GT Score (248 characters) |
| 6 | CHECKLIST production table was still true, but had no 2026-12-07 GET recheck | Production GETs above | Recheck line: title still `AnOnL.chat`, five tools, `/scan` 404, no scout strip, launchpad still `0.042`, last deploy still `3282e3f` |

No `src/` changes. No tests weakened. `scripts/demo/**`, `docs/submission/DEMO_VIDEO.md`, `docs/submission/media/**`, and any statement of the film's length were not touched.

### Ten-minute pitch vs the listing

Judging criteria from the listing: usefulness, CoinGecko data at work, execution (a judge can run it from the README), Solana integration, design and demo. Track lens: does it act reliably on its own, and are its answers grounded in data?

- **Long-tail first?** README's first screenshot is the live `/scan` card. CoinGecko is sentence two of the opening paragraph. The body still opens as an AOL chatroom. SUBMISSION's one-liner names `/scan` and CoinGecko megafilter after the product tagline. After this pass the README has the listing's How CoinGecko / How Solana headings and a second still of the first-screen scout strip.
- **A judge who only opens https://anonl.fun** never sees `/scan`, the scout strip, GT Score, then vs now, or eight MCP tools. The production title is still AnOnL.chat.
- **Keyless local path is honest** and now documented: six recorded scan rows, WIF dossier, scout "nothing to post", outcomes `no_live_data`. Live then vs now still needs a CoinGecko key and a deploy.
- **Required field 2** (public video URL) and **field 6** (team X handles) are still pending.

### Open for the owner (unchanged)

- No production deploy (docs still name last deploy `3282e3f`; this pass did not query Vercel, only GETs).
- Video URL (submission field 2).
- Team X handles (submission field 6).
- GitHub repo name `markeljan/anonl-chat`.

### What this pass did not verify

- Film length (owned by the film lane; not re-probed).
- A live CoinGecko-keyed scan, dossier, scout tick, or then vs now row.
- Hosted Postgres / `anonl_scout_feed` on Neon.
- On-chain payments, swaps, or memo anchors.
- Playwright chip clicks (this pass used HTTP and HTML string checks).
- The Vercel project deploy SHA.

After this section was drafted, #78 landed on `main` (film 2:39). This branch merged it and kept those film-length statements.
