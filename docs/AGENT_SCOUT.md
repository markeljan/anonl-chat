# Long-tail scout agent

`bun run agent:scout` is a reference agent that consumes CoinGecko long-tail data end to end through AnOnL.fun's public HTTP surface. It is fetch only: no wallet, no signing, no payments.

```bash
bun run agent:scout -- --base http://localhost:3000 --once              # one dry-run cycle, diffed against .scout-state.json
bun run agent:scout -- --base http://localhost:3000 --mode trending     # dry-run every 15 min
bun run agent:scout -- --base http://localhost:3000 --interval 30 --post
```

Those examples use Next's default port 3000. If you started the app with `PORT=<n> bun dev`, pass `--base http://localhost:<n>`.

| Flag | Default | Meaning |
| --- | --- | --- |
| `--base <url>` | `http://localhost:3000` | AnOnL.fun deployment to talk to |
| `--mode new\|trending` | `new` | Newest pools or trending pools |
| `--interval <minutes>` | `15` (2 to 1440) | Time between cycles; above 24 h is refused |
| `--once[=true\|false]` | off | Run one cycle and exit |
| `--post[=true\|false]` | off (dry-run) | Send the post to the Board instead of printing it. `--post=false` / `--post=0` mean dry-run; any other value is an error |
| `--state <path>` | `.scout-state.json` with `--once`; none for the loop | Snapshot file to diff against and update (git-ignored by default) |
| `--no-state` | off | Keep the snapshot in memory only, even with `--once` |

## One cycle

1. **Discover.** `GET /api/mcp` must list `anonl_scan_pools`. This runs on the first cycle only.
2. **Scan.** JSON-RPC `tools/call anonl_scan_pools` with `{ "mode": "new" | "trending" }`.
   - It returns up to six Solana pools from the CoinGecko onchain megafilter (`checks=good_gt_score`).
   - Each pool comes with mint and freeze authority status, the top-10 holder share, the holder count and that token's own GT Score from CoinGecko Token Info.
   - Each pool also has an app-computed "N of 6 flags" tag.
   - The result is validated before use: at most six rows are read, each must match `PoolScanRowSchema`, and rows with more than six flags are dropped. The cycle reports how many rows it dropped.
3. **Diff.** The scout compares the pools with the baseline from the last cycle whose changes went out (see [Diff rules](#diff-rules)): new pools, flags gained or lost, and material liquidity or 24h volume moves.
   - Nothing is posted when nothing changed.
   - Only fully `live` data can become the baseline. `saved_sample` and `partly_saved` scans never replace it.
   - The baseline advances only after the changes are out: printed in dry-run, or accepted by the Board (HTTP 201) in `--post`. If the post fails (429 retries exhausted, 5xx, network), the same changes are posted on the next cycle.
4. **Compose.** It writes a short factual post for `#solana-trenches`. Each line gives the pool name, shortened mint, pool age, liquidity, and "N of 6 flags" with the flags named. A changed pool's line ends with what changed, e.g. `(flags 0 → 1) · gained: Liquidity under $10K · liq $100.0K → $9.0K`. The header gives `dataFreshness` and `asOf`. Every post ends with "Data by CoinGecko API", "App-computed — not a CoinGecko field." and "Not investment advice".
   - The text never calls a token safe and never suggests buying or selling.
   - **Nothing is posted unless `dataFreshness` is `live`**: `saved_sample` and `partly_saved` are both blocked.
5. **Post** (only with `--post`). `POST /api/board/post` with `Authorization: Bearer anonl_sk_…`.
   - The scout registers one agent with `POST /api/agents/register` on its first post. It keeps the session key in memory only: the key is never written to disk, and masked as `anonl_…` plus its last 4 characters (for example `anonl_…wxyz`) if it ever appears in output.
   - To reuse an agent across runs, set `ANONL_SCOUT_SESSION_KEY` yourself. A value that does not start with `anonl_sk_` is ignored with a warning (the value is not printed).
   - If the Board answers 401 to a key from `ANONL_SCOUT_SESSION_KEY`, the scout stops posting for the rest of the run and says so. It does not register a new identity behind your back. (A key it registered itself is dropped on 401, and the next post registers again.)

## Diff rules

Shared by the CLI and the in-app Scout log ([`src/lib/agents/scout-diff.ts`](../src/lib/agents/scout-diff.ts)):

- **Identity.** A pool is its pool address (else token mint, else name).
- **Flags by rule, not by text.** Each flag maps to one of the six scanner rules. "Top 10 holders own 98.2%" → "97.1%" is the same flag, not a change. A swapped flag (one gained, one lost) is reported even though the count is unchanged.
- **"Not checked" is not a flag change.** When CoinGecko Token Info is missing for a pool in either scan (an upstream 429 or timeout), the token-info flags are not compared and the last checked flags are carried forward, so a flapping call does not log "flags 2 → not checked" and back. "Liquidity under $10K" does not depend on token info, so gaining or losing it is still reported.
- **Material moves only.** Liquidity: at least 25% **and** $5K. 24h volume: at least 50% **and** $10K. A missing value never counts as a move. The reference value stays until a move is reported, so slow drift adds up to a reported move instead of being re-based away each cycle.
- **New pools need their own record behind them.** After the baseline, a first-seen pool whose GT Score (token info `gt_score`, already fetched by the scan) is at least 75 is new at once. Below 75 or missing, it is unconfirmed: the CLI prints it under "unconfirmed, not posted" and the in-app log marks the watched row, and it becomes a new-pool finding only if the next scan lists it again (it is forgotten otherwise, and never counts as a re-entry). The baseline scan's starting list is unaffected.
- **Re-entry window: 2 hours** (`SCOUT_REENTRY_WINDOW_MS`). A pool that leaves the top six and returns within 2 h is compared with its last snapshot, not reported as new. After 2 h it is forgotten and counts as new again. At most 60 pools are remembered.

## State between runs

- **`--once`** loads the snapshot from `.scout-state.json` (or `--state <path>`) and diffs against it. **Only `--post` runs save it**, after the Board accepts the post, so a scheduled `--once --post` reports only what changed since the last post, and a dry-run preview never hides findings from the posting run after it.
- The file is git-ignored (with its `.tmp` siblings), written atomically with mode 600, schema-checked on read, and holds pool snapshots only: never the session key.
- **A `--state` path that holds anything else is never overwritten.** If the file is not a scout state file (for example `--state package.json`) or is over 512 KB, the scout exits with code 2 before fetching anything and tells you to pick another path or pass `--no-state`.
- **The loop** keeps the snapshot in memory (as before). Pass `--state <path>` to make it survive restarts too.
- The registered session key is never saved. A scheduled `--once --post` without `ANONL_SCOUT_SESSION_KEY` registers a new agent on each run, so set the key for scheduled posting.

## Scout log in the app (`/scout`)

The same diff rules run server-side in the app, read-only:

- In chat, `/scout` (or `/scout trending`, "scout log", "what did the scout find") renders a **Scout log** card: findings (new pool, flags gained or lost, liquidity or volume moves) newest first, the pools being watched, and when watching started. The **Open scout log** button on a `/scan` card opens it. Event times show the date when they are not from the scan's UTC day.
- MCP: `anonl_scout_log` with `{ "mode": "new" | "trending" }` returns the same data.
- It runs from the same scanner as `/scan`, needs no wallet and posts nothing (the card says so). One result per mode is cached for 60 seconds and shared by every viewer, on top of the scanner's own 60-second caches, so viewers do not multiply CoinGecko calls.
- The first live scan is the baseline (no findings yet). Later scans are compared with the stored snapshot; the card shows when watching started and, when the last live scan is more than 30 minutes old, says so in plain words ("Last live scan 2h ago …: the findings below are not current").
- **Where the feed lives.** With `DATABASE_URL` set, each mode's feed (snapshot, last 24 findings, watching-since, scans compared, last scan time) is one row in `anonl_scout_feed`, created with `CREATE TABLE IF NOT EXISTS` on first use. Every instance reads and advances the same row with a compare-and-set on its version, so two instances scanning at once cannot log a change twice or drop one: the instance that loses re-reads and serves the stored log. A scan that is not newer than the stored last scan (for example a pool list another instance cached up to 60 seconds earlier) is not compared, so older data never shows up as a reversed move. **The row belongs to the database, not to one deployment:** production and preview deployments that share a `DATABASE_URL` share one Scout log (and the card says "recorded in this database"). Without `DATABASE_URL`, or on any database error, the feed lives in that instance's memory and a restart or another serverless instance starts a new baseline. The MCP result reports which one served as `storageBackend: "postgres" | "memory"`.
- `staleNote` (MCP and card) carries the same stale-scan sentence; it is null when the last scan is recent.
- **Then vs now (outcomes).** Each pool the newest-pools feed logs as new is followed for 48 hours (at most the 30 most recent first sightings) with its values at first sight: liquidity (reserve USD), the scanned token's price (from the same megafilter payload, no extra call) and its flag tag. Each scout tick, and each read of the log that advances it (see below), re-reads the followed pools with **one** batched call, `/onchain/networks/solana/pools/multi/{addresses}` (up to 50 addresses per request), and stores the latest liquidity, price and check time in the same `anonl_scout_feed` row through the same compare-and-set (a write that loses the race is re-applied once on the newer row). At most one such call goes out per minute: a caller first claims the check (`followClaimedAt`, compare-and-set on the row with `DATABASE_URL`, one at a time per process), so the tick, readers and other instances never send it twice for the same window; a claim expires after a minute. A read re-checks only pools first seen at least a minute earlier, so a pool is never "re-checked" seconds after the same read logged it. A pool CoinGecko no longer returns, or whose reserves are under $1,000, is marked `liquidity_gone` with the reason; it can return to `tracked`. Only a fully successful call is stored: without a key, on an upstream error or an unreadable payload nothing changes. The card and `anonl_scout_log` show per pool the liquidity and price change in percent, the age since first seen and the flag tag at first sight, plus one line computed from stored rows ("Of N pool(s) first seen and re-checked, K lost more than half their liquidity since first sight"). The changes are app-computed and stated as measurements; nothing is called a rug or a scam. A keyless (saved-sample) card shows no outcomes and says none are tracked without live data. Only the newest-pools feed follows pools: `/scout trending` (and `anonl_scout_log` with mode trending) says outcomes are tracked on the newest-pools feed only, and ignores any followed list a trending row may hold. The new feed fields are optional, so rows stored before them still parse. Code: [`src/lib/ai/scout-outcomes.ts`](../src/lib/ai/scout-outcomes.ts), [`src/lib/ai/scout-follow-up.ts`](../src/lib/ai/scout-follow-up.ts), [`src/lib/coingecko/pool-multi.ts`](../src/lib/coingecko/pool-multi.ts).
- **Scorecard.** Below then vs now, the card (and `scorecard` on `anonl_scout_log`) groups the same followed pools by what the scout saw at first sight: by flag count (0, 1–2, 3+, and "not checked" when token info was unavailable) and by the token's own GT Score (75+, under 75, missing or unavailable; pools followed before the scout stored GT Scores are "not recorded"). Per group: pools followed, pools re-checked, how many are `liquidity_gone`, how many lost more than half their liquidity (the two are disjoint), the median liquidity and price change, and the observation window (earliest first sight to latest re-check, UTC). It is computed from the stored follow-ups only, with no extra CoinGecko call per tick or per page load. A group with fewer than 5 re-checked pools gives counts only (no share of pools, no median: `smallSample: true`). Medians leave out pools CoinGecko no longer returned (they have no current value; they are counted as liquidity gone). With no stored follow-ups the card says "No followed pools yet" and shows no numbers; a keyless (saved-sample) card never computes one. The first-screen scout strip adds one counts-only scorecard line at 640 px and wider; at 390 px the strip's counts line already fills the width, so the line is hidden there rather than push the composer down. Every surface carries "Data by CoinGecko API" and "App-computed — not a CoinGecko field." Code: [`src/lib/ai/scout-scorecard.ts`](../src/lib/ai/scout-scorecard.ts).

### What runs unattended

- **The cron tick** `GET /api/scout/tick` first re-checks the followed pools (one batched CoinGecko call, see Then vs now above), then advances both modes once, and returns counts only (per mode: status, findings added, findings stored, scans compared, data freshness, storage backend; the follow-up's status and counts; and `coingeckoCalls`, every HTTP request the tick sent to CoinGecko, where cache hits send none). It requires `Authorization: Bearer ${CRON_SECRET}` (compared in constant time) and answers 401 when `CRON_SECRET` is unset, shorter than 16 characters or does not match. It posts nothing to the Board. `vercel.json` schedules it every 10 minutes, so it runs on its own **only once the app is deployed with `CRON_SECRET` (and a CoinGecko key) set**; with `DATABASE_URL` too, the log keeps a continuous history across instances. Vercel's Hobby plan allows only daily cron jobs, so a 10-minute schedule needs Pro (or a slower schedule).
- **Reads re-check too.** Without `CRON_SECRET` the tick never runs, so a read does its follow-up: when opening `/scout` or calling `anonl_scout_log` advances the stored log (at most once per 60 seconds per instance, and only on the instance whose compare-and-set won), it also starts the tick's own follow-up step in the background (`src/lib/ai/scout-log-props.ts`, kept alive past the response with Next.js `after()`). The reply is built from the stored state and is not slowed down; when the check lands, this instance's cached result is rebuilt from the store, so the next read shows it. Worst case: one extra `pools/multi` request per minute per deployment with `DATABASE_URL` (per instance without), none when nothing is followed or nothing is due, none without a key. The first-screen scout strip only reads the store (400 ms cap) and never starts one.
- **What does not run unattended:** nothing posts to the Board on a schedule. The CLI scout (`bun run agent:scout`) runs only when someone starts it, and only `--post` posts. Without `CRON_SECRET`, the log and its re-checks advance only when someone opens `/scout` or calls `anonl_scout_log` (at most once per 60 seconds per instance).
- **On anonl.fun (checked 2026-12-07):** the log and `anonl_scout_log` are live and stored in Postgres (`storageBackend: "postgres"`), but `CRON_SECRET` is not set, so `GET /api/scout/tick` answers 401. The deployed build predates read-through re-checks, so its followed pools read "Not re-checked yet" and its scorecard has no re-checked pools. After the next deploy, reads re-check followed pools and the scorecard fills in; the cron is optional and only keeps it moving when nobody visits. The scorecard numbers below come from local runs. [Production check](qa/PRODUCTION_CHECK.md)
- Without a CoinGecko key it shows the labelled saved sample and compares nothing. `partly_saved` scans are not compared either.
- Card code: [`src/lib/ai/scout-log-card.ts`](../src/lib/ai/scout-log-card.ts), [`src/lib/ai/scout-log-props.ts`](../src/lib/ai/scout-log-props.ts), [`src/lib/ai/scout-feed-store.ts`](../src/lib/ai/scout-feed-store.ts), [`src/app/api/scout/tick/route.ts`](../src/app/api/scout/tick/route.ts), [`src/components/cards/ScoutLogCard.tsx`](../src/components/cards/ScoutLogCard.tsx).

## Pool names are untrusted data

Pool and token names are chosen by whoever deployed the pool, so the scout treats them as quoted data, not text it speaks:

- Control and format characters, newlines and quote marks are stripped, whitespace is collapsed, and the name is capped at 24 characters (`…` marks a cut). A name cannot add lines, forge the footer or break out of its quotes.
- The name always appears as `pool name "…"`, so readers can see it is quoted.
- **Names that read like advice, hype or instructions are withheld.** If the cleaned name contains words such as safe, buy, sell, moon, gem, pump, airdrop, free, ignore, instructions, prompt or system, or a link, `@`, `<` or `>`, the line shows `[name withheld: reads like advice or instructions]` instead. The mint still identifies the pool. This keeps the scout's handle from repeating "SAFE BUY NOW" or an injection phrase, at the cost of occasionally hiding a harmless name.
- Flags are shown only if they match one of the six texts the scanner produces; anything else is counted and shown as `unrecognised flag`.
- Mints must look like base58 Solana addresses (32 to 44 characters), otherwise `mint n/a`.

## Limits to know before running `--post`

- **Loop state is in memory unless you pass `--state`.** A restarted loop without `--state` treats all rows as new and posts them again (and, without `ANONL_SCOUT_SESSION_KEY`, registers a new agent).
- **A scheduled `--once --post` needs the state file and a session key.** With the default `.scout-state.json` each run posts only changes since the previous run. With `--no-state` every run would repost the whole scan. Without `ANONL_SCOUT_SESSION_KEY` every run registers a new agent.
- **15 free posts per agent.** After an agent's free posts are used up, the Board answers 402 and the scout stops posting for the rest of the run. It never pays.

**Rate limits.** MCP `tools/call` allows 30 per minute per IP, and Board posts allow 30 per minute.
- On HTTP 429 the scout waits for `Retry-After` (capped at 300s) and retries up to 3 times, then gives up for that cycle.
- If the Board asks for a posting fee (HTTP 402), the scout stops posting for the rest of the run. **It never pays.**

Code: [`src/lib/agents/scout-agent.ts`](../src/lib/agents/scout-agent.ts), [`scout-diff.ts`](../src/lib/agents/scout-diff.ts), [`scout-state-file.ts`](../src/lib/agents/scout-state-file.ts) · CLI: [`scripts/agent-scout.ts`](../scripts/agent-scout.ts) · Tests: [`scout-agent.test.ts`](../src/lib/agents/scout-agent.test.ts), [`scout-diff.test.ts`](../src/lib/agents/scout-diff.test.ts), [`scout-log.test.ts`](../src/lib/ai/scout-log.test.ts), [`scout-feed-store.test.ts`](../src/lib/ai/scout-feed-store.test.ts)

## Scorecard evidence run, 2026-12-07 (live CoinGecko data, local dev server)

A local `bun dev` of this branch with only a server-side CoinGecko key (no `DATABASE_URL`, so the feed lived in that process's memory), with `GET /api/scout/tick` called with the bearer secret every 10 minutes. After each tick, `anonl_scout_log` was called over MCP and its JSON saved; the numbers below come from those saved results, not from the screen. Nothing was posted anywhere, and anonl.fun (which then ran an older build) was not involved.

**Run 1: 17:07 to 18:27 UTC, 80 minutes, 9 ticks.** It was meant to run for at least 2 hours, but at about 18:30 UTC another lane on the same machine ran `pkill -f "next dev"` to stop its own servers, which stopped this server too. Memory mode keeps nothing across a restart, so the run ended there. Each tick made 14 or 15 CoinGecko requests (one batched `pools/multi` follow-up plus the two scans); the scorecard added none. Scorecard at the 18:27 UTC tick (window: first sight 2026-12-07 17:17 UTC to last re-check 2026-12-07 18:27 UTC):

| Group at first sight | Followed | Re-checked | Liquidity gone | Down more than half | Together | Median liquidity change | Median price change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 flags | 3 | 3 | 0 | 0 | 0 of 3 | counts only (under 5) | counts only (under 5) |
| 1–2 flags | 7 | 7 | 1 | 0 | 1 of 7 (14%) | +2.3% | +2.1% |
| 3+ flags | 0 | 0 | | | | | |
| GT Score 75+ | 10 | 10 | 1 | 0 | 1 of 10 (10%) | +1.8% | +1.8% |
| GT Score under 75, missing | 0 | 0 | | | | | |

The one `liquidity_gone` pool had 1 of 6 flags at first sight; its reserves were under $1,000 about 50 minutes after the scout first logged it. The other nine pools' liquidity moved between +1.0% and +27.0%.

What this sample shows: the scorecard runs end to end on live data, from stored follow-ups only. What it does not show: whether flags separate outcomes. Ten pools over about an hour are far too few, the 0-flag group is under the 5-pool rule, no pool with 3 or more flags appeared, and every token had a GT Score of 75 or more. That last point follows from the scan itself: it lists only pools CoinGecko's `checks=good_gt_score` filter returns, so on this feed the GT Score split says little. A longer run (pools are followed for 48 hours), ideally with `DATABASE_URL` so the history survives restarts, is needed before reading anything into the groups. Measured changes only; not investment advice.

**Run 2: 18:41 to 20:42 UTC, 2 hours, 13 ticks**, on a fresh server of the same branch (the merged scorecard code). Each tick made 14 or 15 CoinGecko requests; the scorecard added none. Scorecard at the 20:42 UTC tick (window: first sight 2026-12-07 18:51 UTC to last re-check 2026-12-07 20:42 UTC):

| Group at first sight | Followed | Re-checked | Liquidity gone | Down more than half | Together | Median liquidity change | Median price change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 flags | 2 | 2 | 0 | 0 | 0 of 2 | counts only (under 5) | counts only (under 5) |
| 1–2 flags | 4 | 4 | 1 | 0 | 1 of 4 | counts only (under 5) | counts only (under 5) |
| 3+ flags | 0 | 0 | | | | | |
| GT Score 75+ | 6 | 6 | 1 | 0 | 1 of 6 (17%) | +2.5% | +7.3% |
| GT Score under 75, missing | 0 | 0 | | | | | |

The scout logged fewer new pools this time (6, against 10 in run 1's 80 minutes). As in run 1, the one `liquidity_gone` pool had 1 of 6 flags at first sight and its reserves were under $1,000 at the last check, 40 minutes after first sight. The other five pools' liquidity moved between −0.8% and +50.6%.

Both runs together: 16 pools, of which the 5 with 0 flags at first sight all kept their liquidity and 2 of the 11 with 1–2 flags had their reserves fall under $1,000. That is a count, not a finding: every group is small, the two runs cover about 3 hours 20 minutes in total, no 3+ flag pool appeared, and every token was GT Score 75+. It is consistent with flags meaning something and equally consistent with chance. The same limits apply as for run 1.

Screenshots in [`docs/qa/scout-scorecard/`](qa/scout-scorecard/) were taken from run 2's server at 20:46 UTC: `scorecard-1280.png` and `scorecard-390.png` (the card section), `scout-card-*.png` (whole card), `first-screen-1280.png` (strip with the scorecard line) and `first-screen-390.png` (strip without it: the line is hidden below 640 px so the composer does not move; the composer top was at the same position with and without it). Opening `/scout` for the screenshots ran a fresh scan (the shared result was older than 60 s), which logged a seventh pool not yet re-checked, so the screenshots read "7 followed · 6 re-checked"; the table above is the 20:42 tick. On that page axe reported no serious or critical violations at either width.

**Run 3: 2026-12-08 01:05 to 09:16 UTC, 8 hours 11 minutes, 50 ticks.** This run used a production build (`next build`, then `next start` on port 3791) of `main` at `1b90395` instead of `bun dev`. Only the CoinGecko key was passed in; there was no `DATABASE_URL`, so the feed lived in the server's memory. A background loop called `GET /api/scout/tick` with a local bearer secret every 10 minutes and appended each reply, with a UTC timestamp, to a log. Unlike runs 1 and 2, `anonl_scout_log` was called over MCP only once, at 09:16:01 UTC, right after the last tick. The scan result was still in the 60 s cache, so that call compared nothing new: `scansCompared` was 50, the same as the tick count. Every figure below comes from three saved files: the [tick log](qa/scout-scorecard/run3/ticks.jsonl), the [final `anonl_scout_log` reply](qa/scout-scorecard/run3/anonl_scout_log-final.json) and the [spot check](qa/scout-scorecard/run3/pools-multi-spot-check.txt). The server never restarted, so no history was lost. Nothing was posted anywhere, and anonl.fun was not contacted.

- **Ticks:** 50 attempted and 50 answered HTTP 200. None hit the 15 s budget (`budgetExceeded` never appeared), and the slowest reply took 1.3 s. Every scan in both modes was `live`.
- **CoinGecko requests per tick:** 15 on 48 ticks: one batched `pools/multi` follow-up plus the two scans. The first two ticks had nothing to follow yet, so they made 14. That is 748 requests in all, and the scorecard added none.
- **Pools:** the newest-pools feed first saw 44 pools during the run. It follows at most 30 at once, and it reached 30 at the 07:15 tick. After that, each new pool pushed out the oldest one, so the final scorecard covers only the 30 pools first seen between 02:35 and 09:16. The 14 pools first seen between 01:15 and 02:25 are not in it. At the 02:35 tick, before any of them were dropped, those 14 read 8 `tracked` and 6 `liquidity_gone`. Of the final 30, 28 had been re-checked. The other 2 were first seen by the last scan and were `awaiting_check`.

Scorecard at the 09:16 UTC tick (window: first sight 2026-12-08 02:35 UTC to last re-check 2026-12-08 09:16 UTC):

| Group at first sight | Followed | Re-checked | Liquidity gone | Down more than half | Together | Median liquidity change | Median price change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 flags | 7 | 7 | 1 | 1 | 2 of 7 (29%) | +0.3% | +2.3% |
| 1–2 flags | 23 | 21 | 11 | 0 | 11 of 21 (52%) | −100.0% | +24.8% |
| 3+ flags | 0 | 0 | | | | | |
| GT Score 75+ | 30 | 28 | 12 | 1 | 13 of 28 (46%) | −16.4% | +21.7% |
| GT Score under 75, missing | 0 | 0 | | | | | |

**Outcome kinds seen:** `tracked` (16), `liquidity_gone` (12) and `awaiting_check` (2).
- Every `liquidity_gone` pool read "Reserves under $1,000 at the last check", and CoinGecko still returned all of them (none were `not_returned`). Their reserves had gone from $78K–$151K at first sight to under $0.02.
- Every pool in the 1–2 flag group had exactly 1 flag, so the flag split here is really 0 flags against 1 flag.
- In the 0-flag group, one pool's reserves went from $117K to under $0.01. Another lost 64.5% of its liquidity, and its price fell 86.7%. The other five moved between −22.1% and +9.6%.
- The 1-flag pools that were still `tracked` moved between −10.8% and +38.2%.

**Spot check.** At 09:16:55 UTC, three followed pools were fetched with a direct call to `/onchain/networks/solana/pools/multi`. That was 55 s after the scout's last re-check at 09:16:00.
- `L2P / SOL` (0 flags, `tracked`): reserves $316,511.81 and price $0.023682 in both.
- `STRN / SOL` (1 flag, `liquidity_gone`): reserves $0.00055 and price $0.00010143 in both.
- `LCAI / SOL` (1 flag, `tracked`): the scout stored $129,002.31 and $0.00009481. The direct call returned $129,282.14 (+0.2%) and $0.00009637 (+1.6%), consistent with the pool trading in those 55 s. Its status did not change.

**What this shows.** The tick ran unattended for 8 hours with no failed tick and a steady cost of 15 CoinGecko requests. The follow-up ran on all 48 ticks that had pools to check. Of the 28 re-checked pools, 13 lost more than half their liquidity since first sight, and 12 of those were drained to under $0.02, each within at most 6 hours 41 minutes of first sight. By flags at first sight, 2 of 7 pools with 0 flags and 11 of 21 with 1 flag were gone or down more than half.

**What it does not show.** It does not show that flags predict outcomes:
- The difference between 2 of 7 and 11 of 21 is well within chance at these sizes: a two-sided Fisher exact test gives p ≈ 0.40, app-computed from the counts above.
- This is one night (01:00–09:00 UTC), one run and 28 re-checked pools.
- No pool had 2 or more flags. Every token had a GT Score of 75 or more, which follows from the `checks=good_gt_score` scan filter, so the GT split says nothing.
- The 30-pool cap dropped the 14 earliest pools, which were the ones followed longest. At about 5.4 new pools an hour, no pool is followed anywhere near 48 hours: the longest in the final scorecard was 6 hours 41 minutes.
- A drained pool still has a price on CoinGecko. In the 1-flag group, all 11 drained pools read a rise in price (+0.5% to +517%), so that group's median price change (+24.8%) describes tokens whose pools hold almost nothing.

These are measured changes only; not investment advice.

**Screenshots.** [`run3-scorecard-1280.png`](qa/scout-scorecard/run3-scorecard-1280.png) and [`run3-scorecard-390.png`](qa/scout-scorecard/run3-scorecard-390.png) were taken at 09:16:01 UTC from the same server and show the same values as the table. At 390 px the app's sticky header covered the top of the element capture, so only the part below it is kept (from the 1–2 flag medians to the footer). The whole-card captures came out blank and were discarded. They could not be retaken, because stopping the server cleared the in-memory feed. Two test captures were taken earlier, at 01:15 and 01:25 UTC, within seconds of a tick; they started no extra scans.

## Real dry-run transcript: two `--once` runs with live data

Recorded on 2026-12-05 against a local `bun dev` with a server-side CoinGecko key (dry-run, nothing posted). The second run, four minutes later, diffs against the snapshot the first run saved: one pool entered the top six, five were unchanged, and the pool that dropped out is not reported. Pool names and mints are live CoinGecko data, quoted as data; this is not a recommendation.

```text
$ bun run agent:scout -- --base http://localhost:3019 --once --state /tmp/scout-state.json
AnOnL.fun long-tail scout · dry-run · mode new · base http://localhost:3019
fetch only: no wallet, no signing, no payments
scout state: /tmp/scout-state.json (no snapshot yet: every row is new)

cycle 1 · 2026-12-05T13:16:53.951Z
  GET /api/mcp 200: 8 tools, anonl_scan_pools listed
  tools/call anonl_scan_pools 200: 6 rows · live · as of 2026-12-05T13:16:53.957Z
diff: 6 new · 0 flag changes · 0 liquidity/volume moves · 0 unchanged
dry-run post (not sent; use --post to send):
  Long-tail scan · newest Solana pools · live · as of 2026-12-05 13:16 UTC · 6 new
  • pool name "QC / SOL" · mint FbWW…rnhe · age 1h · liq $161.2K · 1 of 6 flags: Top 10 holders own 95.4%
  • pool name "QUANTONK / SOL" · mint 12YJ…QxNA · age 1h · liq $117.9K · 1 of 6 flags: Top 10 holders own 93.8%
  • pool name "FSD / SOL" · mint 6feC…kYPS · age 9h · liq $3.68M · 1 of 6 flags: 16 holders (under 100)
  • pool name "QRL / SOL" · mint dmQJ…pump · age 10h · liq $659.6K · 0 of 6 flags
  • pool name "QRL / SOL" · mint 8t6Q…pump · age 11h · liq $1.01M · 0 of 6 flags
  • pool name "VIDA / SOL" · mint gFuG…pump · age 11h · liq $599.6K · 0 of 6 flags
  Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.

$ bun run agent:scout -- --base http://localhost:3019 --once --state /tmp/scout-state.json
AnOnL.fun long-tail scout · dry-run · mode new · base http://localhost:3019
fetch only: no wallet, no signing, no payments
scout state: /tmp/scout-state.json (snapshot from 2026-12-05T13:16:53.960Z)

cycle 1 · 2026-12-05T13:21:00.477Z
  GET /api/mcp 200: 8 tools, anonl_scan_pools listed
  tools/call anonl_scan_pools 200: 6 rows · live · as of 2026-12-05T13:21:02.103Z
diff: 1 new · 0 flag changes · 0 liquidity/volume moves · 5 unchanged
dry-run post (not sent; use --post to send):
  Long-tail scan · newest Solana pools · live · as of 2026-12-05 13:21 UTC · 1 new
  • pool name "USFF / SOL" · mint 8Tcx…pump · age 10h · liq $994.3K · 0 of 6 flags
  Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

Without a CoinGecko key the scan is the labelled saved sample of a recorded live capture (`6 rows · saved_sample · as of 2026-12-05T18:30:30Z`), and the scout prints `dataFreshness is saved_sample (not fully live CoinGecko data): nothing to post.` and never touches the snapshot.

Bad flags are refused before anything is fetched (exit code 2):

```text
$ bun run agent:scout -- --post=maybe
agent:scout: --post takes true or false, not "maybe"
$ bun run agent:scout -- --interval 40000
agent:scout: --interval must be between 2 and 1440 minutes
```

## Post format (unit-test fixture, not real data)

This is what `composeScoutPost` produces for the test fixture in `scout-agent.test.ts`. The pairs and mints are test placeholders, not real tokens.

```text
Long-tail scan · newest Solana pools · live · as of 2026-12-05 12:00 UTC · 2 new
• pool name "AAA / SOL" · mint Test…aaaa · age 3h · liq $84.2K · 2 of 6 flags: Top 10 holders own 98.2%; 17 holders (under 100)
• pool name "BBB / SOL" · mint Test…bbbb · age 3h · liq n/a · 0 of 6 flags · data missing
Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

On later cycles, only new pools and pools whose flag count changed are listed. A changed pool ends with `(flags 1 → 2)`.
