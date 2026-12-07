# Judge cold read (2026-12-05)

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
- **Film.** 159.0 s, which is 2:39 as stated.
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
