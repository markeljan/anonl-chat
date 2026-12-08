# Scout evidence: 46-minute dry run on live CoinGecko data

This is a recorded run of `bun run agent:scout` acting on its own: two loops, one per mode, at the default 15-minute interval. They ran against a local AnOnL.fun build with live CoinGecko data. It was a **dry run, so nothing was posted**: no Board writes, no agent registration, no wallet, no payments.

**Result: 8 scans, all live (HTTP 200), and 2 findings, both in `new` mode.** Both findings were checked against direct CoinGecko calls, and every number matched. The `trending` loop found nothing to report after its baseline. No crash, wrong diff, duplicated finding or untrue finding showed up, so this PR changes only docs.

Raw transcript: [media/scout-dry-run.log](media/scout-dry-run.log). It was checked for the CoinGecko key, `anonl_sk_` keys, bearer tokens and `.env` values, and contains none.

Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice. Pool names and mints below are live CoinGecko data, quoted as data, not recommendations.

## Commands

The server took only the CoinGecko key from the sibling worktree's env file. The key was never printed, and the rest of that file was never loaded:

```bash
COINGECKO_API_KEY="$(grep '^COINGECKO_API_KEY=' ../ponyfish/.env.local | cut -d= -f2-)" PORT=3490 bun --no-env-file dev
```

The two scout loops ran in parallel and were stopped with SIGINT after 46 minutes:

```bash
bun run agent:scout -- --base http://localhost:3490 --mode new
bun run agent:scout -- --base http://localhost:3490 --mode trending
```

- Branch: `scout-evidence`, from `main` at `201c167`.
- No `--post` and no `--state`: the snapshot lived in memory, as the loop's default.
- **Start:** 2026-12-05 15:03:58 UTC. **End:** 2026-12-05 15:50:01 UTC.
- **Server restart.** The dev server process was restarted at 15:33:56 UTC, because it hit the background time limit of the shell running it. That was between cycles 2 and 3. Cycle 3 began at 15:33:59 and got a live 200 answer. The scout's own state is in the CLI process, so the restart did not affect its diff. It did empty the server's 60-second scan caches.

## Scans

| Cycle | Time (UTC) | `new` mode | `trending` mode |
| --- | --- | --- | --- |
| 1 | 15:03:58 | live, 6 rows: baseline, 6 new (printed) | live, 6 rows: baseline, 6 new (printed) |
| 2 | 15:18:58 | live, 6 rows: **1 new (NOF / SOL)**, 5 unchanged | live, 6 rows: 6 unchanged, nothing to post |
| 3 | 15:33:59 | live, 6 rows: **1 new (USAR / SOL)**, 5 unchanged | live, 6 rows: 6 unchanged, nothing to post |
| 4 | 15:49:00 | live, 6 rows: 6 unchanged, 1 back in the top six (not new), nothing to post | live, 6 rows: 6 unchanged, nothing to post |

Every scan was `tools/call anonl_scan_pools 200 · 6 rows · live`. No flag changes or material liquidity or volume moves happened during the run. For example, ACR / SOL went from $145.1K to $118.3K liquidity, down 18%, under the 25% threshold.

### Baseline (cycle 1, 15:03 UTC)

```text
Long-tail scan · newest Solana pools · live · as of 2026-12-05 15:03 UTC · 6 new
• pool name "ACR / SOL" · mint 25ip…bx7v · age 2h · liq $136.8K · 1 of 6 flags: Top 10 holders own 94.1%
• pool name "UOX / SOL" · mint VVhq…pump · age 10h · liq $659.6K · 0 of 6 flags
• pool name "FSD / SOL" · mint 6feC…kYPS · age 11h · liq $3.76M · 1 of 6 flags: 16 holders (under 100)
• pool name "USFF / SOL" · mint 8Tcx…pump · age 12h · liq $1.05M · 0 of 6 flags
• pool name "QRL / SOL" · mint 8t6Q…pump · age 12h · liq $1.05M · 0 of 6 flags
• pool name "VIDA / SOL" · mint gFuG…pump · age 13h · liq $616.7K · 0 of 6 flags
Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.

Long-tail scan · trending Solana pools · live · as of 2026-12-05 15:03 UTC · 6 new
• pool name "P=NIS / SOL" · mint 8qaU…pump · age 14h · liq $72.8K · 0 of 6 flags
• pool name "Pois / SOL" · mint CM65…pump · age 14mo · liq $111.5K · 0 of 6 flags
• pool name "QI / SOL" · mint 8TiM…iXaQ · age 57d · liq $78.0K · 0 of 6 flags
• pool name "TROLL / SOL" · mint 5UUH…hgH2 · age 19mo · liq $1.51M · 0 of 6 flags
• pool name "TRUMP / USDC" · mint 6p6x…GiPN · age 22mo · liq $3.00M · 1 of 6 flags: Top 10 holders own 88.0%
• pool name "mihao / SOL" · mint 4Cxj…pump · age 40d · liq $179.9K · 0 of 6 flags
Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

## Findings, verbatim

**15:18:58 UTC, cycle 2, `new` mode**

```text
Long-tail scan · newest Solana pools · live · as of 2026-12-05 15:18 UTC · 1 new
• pool name "NOF / SOL" · mint FRuy…mWUt · age 1h · liq $133.0K · 1 of 6 flags: Top 10 holders own 80.7%
Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

VIDA / SOL dropped out of the top six in this cycle. As the diff rules say, a pool leaving the list is not reported.

**15:33:59 UTC, cycle 3, `new` mode**

```text
Long-tail scan · newest Solana pools · live · as of 2026-12-05 15:34 UTC · 1 new
• pool name "USAR / SOL" · mint AVEH…RVV9 · age 2h · liq $155.2K · 1 of 6 flags: Top 10 holders own 92.4%
Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.
```

**15:49:00 UTC, cycle 4, `new` mode.** No finding: `0 new · 0 flag changes · 0 liquidity/volume moves · 6 unchanged · 1 back in the top six (not new)`. A pool that had left the list came back within the 2-hour re-entry window, so it was compared with its last snapshot and not reported as new. The transcript does not name the pool. From the 15:34 CoinGecko list (VIDA / SOL was 7th there), it was most likely VIDA / SOL, but that was not captured at 15:49, so it is not verified.

## Spot checks against direct CoinGecko calls

Right after each finding's cycle, the same scan was read again through MCP (`anonl_scan_pools`). Direct calls then went to the endpoints the scanner uses:
- `GET /onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,quote_token,dex&sort=pool_created_at_desc&page=1&reserve_in_usd_min=5000`
- `GET /onchain/networks/solana/tokens/{mint}/info`

Fields were compared at full precision.

**NOF / SOL.** Pool `Cwx3JxNHPorFwuVQXWddBUjNAMgJdADh4yAXS1s5GL3L`, mint `FRuyJJoQNrKo8z5dQeHHHcZKhSb6v3oKXYsE3EHYmWUt`. Direct megafilter at 15:19:01 UTC, token info at 15:19:29 UTC.

| Field | App (scan row) | CoinGecko direct | Match |
| --- | --- | --- | --- |
| Liquidity (`reserve_in_usd`) | 133048.11 | 133048.11 | yes |
| 24h volume (`volume_usd.h24`) | 7566359.10 | 7566359.10 | yes |
| Pool created | 2026-12-05T13:22:50Z | 2026-12-05T13:22:50Z | yes |
| Top-10 holders % | 80.7256 | 80.7256 | yes |
| Holders | 2870 | 2870 | yes |
| Mint / freeze authority | revoked / revoked | `no` / `no` | yes |

The flag "Top 10 holders own 80.7%" and "age 1h" (1h 56m, floored) follow from these values.

**USAR / SOL.** Pool `7T4KqCwiMYYNLdB62NnJd1sH4xcNQV7tCh4sjyiiR3Bu`, mint `AVEHd33aMM9A7Mq8mvJboWvbWznfKjfQ6MUoLy3JRVV9`. Direct megafilter at 15:34:00 UTC, token info at 15:34:11 UTC.

| Field | App (scan row) | CoinGecko direct | Match |
| --- | --- | --- | --- |
| Liquidity | 155181.02 | 155181.02 | yes |
| 24h volume | 12422650.37 | 12422650.37 | yes |
| Pool created | 2026-12-05T13:32:06Z | 2026-12-05T13:32:06Z | yes |
| Top-10 holders % | 92.3935 | 92.3935 | yes |
| Holders | 2034 | 2034 | yes |
| Mint / freeze authority | revoked / revoked | `no` / `no` | yes |

**Was "new" true for USAR?** The pool was created at 13:32, before cycle 2 (15:19), so I checked whether the scout missed it. The direct megafilter list captured at 15:19 did not contain this pool. Its 8th row was a different "USAR / SOL" pool, `F5iK62…XTCJ` with mint `Qmj2…pump`, created at 00:54. The 13:32 pool first appears in the 15:34 list. CoinGecko's `good_gt_score`-filtered list admitted it between the two cycles, so reporting it as new to the top six at 15:34 is correct.

In both checks, every other row of the same scan also matched the direct megafilter call on liquidity, 24h volume and creation time: 6 of 6 in `new` and 6 of 6 in `trending` at 15:19, and 6 of 6 in `new` at 15:34.

One CoinGecko value to read with care: for FSD / SOL, CoinGecko's token info reported 16 holders with a 0.7438% top-10 share, and the scout repeats both as given. Those two numbers look inconsistent with each other, but they are CoinGecko's own values (verified directly at 15:19:29 UTC), not an app calculation.

## What this shows and what it does not

- **Shows:**
  - The loop ran unattended for 46 minutes.
  - Every scan was live.
  - It printed only real changes: 2 new pools, with nothing on unchanged cycles.
  - A pool that dropped out was not reported, and one that re-entered was not re-announced.
  - Each figure in a finding matches CoinGecko at full precision.
- **Does not show:**
  - Posting to the Board (dry run only).
  - Flag changes or liquidity and volume moves, because none happened in this window.
  - Behaviour over many hours.
  - Anything on production, which at the time served an older build without `anonl_scan_pools` (production serves it since 2026-12-07).

## Tested against a real Postgres

The Scout log feed store (one row per mode in `anonl_scout_feed`, advanced by compare-and-set) was run against a real PostgreSQL 18 cluster. The cluster was a throwaway one, created with `initdb` in a temp directory on a free localhost port and deleted afterwards. No hosted or production database was used.

**Integration tests: `bun run test:pg`, 6 of 6 passing, three runs in a row** (at that PR's revision; `main` later added tests covering scout outcomes and cross-process read-through follow-up in #100, so `bun run test:pg` now runs 8 tests in [`scout-feed-store.pg.test.ts`](../../src/lib/ai/scout-feed-store.pg.test.ts)). They use the real `pg` driver. The concurrency checks run in separate `bun` processes that start together at a shared barrier.
- **Bootstrap.** The table is created on an empty database, with the expected columns.
- **Cold-start race.** Four cold processes run `CREATE TABLE IF NOT EXISTS` at once, five times over. All four end up on Postgres every time.
- **Concurrent writers.** Three processes tick the same scan at once, for six rounds (a baseline, then five rounds that each bring one new pool):
  - exactly one process advances the feed each round;
  - `scansCompared` and the row version go 1, 2, 3 … 6 with no gap and no double count;
  - every process serves the same stored state;
  - the log ends with exactly five findings, one per new pool, none duplicated.
- **Replayed or older scan.** It is served from the store and writes nothing.
- **Restart.** A new process continues the log the old one wrote.

**Bug found and fixed.** Two cold instances racing `CREATE TABLE IF NOT EXISTS` lost to Postgres's catalog unique index (`23505`). Before the fix, 3 of 4 processes fell back to per-instance memory. The shared bootstrap now retries once on `23505`, `42P07` or `42710` ([`src/lib/db/neon.ts`](../../src/lib/db/neon.ts)). A mocked unit test covers it, and the cross-process test above failed before the fix and passes after it.

**Two app instances, one database, live CoinGecko data.** `scripts/pg/two-instance-run.ts` started two `next start` servers from the same build, sharing the throwaway database. They used the app's own Neon serverless driver, pointed with `NEON_LOCAL_FETCH_ENDPOINT` at a small local stand-in for Neon's HTTP endpoint ([bridge](../../scripts/pg/neon-http-bridge.ts)); that variable is ignored unless it is a localhost URL. The servers had only the CoinGecko key and a throwaway `CRON_SECRET`.

The run called `GET /api/scout/tick` for six rounds, 65 seconds apart so each round was past the 60-second cache. Odd rounds hit both instances at once; even rounds called A, then B. Raw output: [media/scout-two-instance.log](media/scout-two-instance.log) (no keys or connection strings).
- **Auth.** An unauthenticated tick got 401.
- **Storage.** After every round, MCP `anonl_scout_log` on both instances reported `storageBackend: "postgres"` and the same `watchingSince` as the stored row.
- **Rounds at once.** In each mode, exactly one instance advanced and the other served the stored log (`from_store`). Rounds 1, 3 and 5 show this, and the winner varied: in round 1, B won `new` while A won `trending`.
- **Rounds A then B.** Both advanced, because B's own pool list was newer than A's.
- **Counts.** After every round, the stored `scansCompared` equalled the row version and the number of advances counted from the tick responses. Both modes ended at version 9 with `scansCompared` 9. The live findings were one in `new` (round 4) and two in `trending` (rounds 3 and 5), each logged once. The run had 0 failed checks.
- **An earlier run.** A run made before the final bootstrap-retry refactor also ended with 0 failed checks, at 9 and 9.
- **Lag.** An instance's own MCP view can trail the row by at most its 60-second cache. For example, after round 4 A showed 5 and B showed 6, and the row was at 6.

**Limits.**
- Production uses the Neon serverless HTTP driver against Neon. These runs prove the SQL, the bootstrap and the compare-and-set semantics on Postgres itself, through `pg` in the tests and through the Neon driver with a local bridge in the two-instance run.
- Neon's real HTTP service, its latency and its connection limits were not exercised.
- The two-instance run lasted about 6 minutes. It did not cover hours or Vercel's cron scheduler.
- The bridge implements single queries only. The store does not use batched transactions.


## Second run: 92 minutes, 14 scans

This is a longer unattended dry run, recorded to look for more kinds of finding. It used the same setup as the first run: two loops, one per mode, at the default 15-minute interval, against a local build with live CoinGecko data. It was a dry run with no `--post`, so nothing was posted, registered, signed or paid.

**Result: 14 scans, all live (HTTP 200), and 10 findings: 9 new pools and 1 24h-volume move.**
- 9 findings match CoinGecko on every field.
- The tenth, STEADY / SOL, matches on its token facts. A direct call 2 seconds after the scout's did not list the pool, so its presence in CoinGecko's filtered list is **not verified** (see [the open item](#open-item-steady--sol-not-reproduced)).
- No crash, no duplicated finding, and no missed or invented move or flag change. No code changed.

Raw transcript: [media/scout-dry-run-2.log](media/scout-dry-run-2.log). It and the first transcript were checked for the CoinGecko key, `anonl_sk_` keys, bearer tokens, connection strings and `.env` values, and contain none.

Data by CoinGecko API (https://www.coingecko.com). Flag counts and move thresholds: App-computed — not a CoinGecko field. Not investment advice. Pool names and mints are live CoinGecko data, quoted as data, not recommendations.

### Commands and times

```bash
COINGECKO_API_KEY="$(grep '^COINGECKO_API_KEY=' ../ponyfish/.env.local | cut -d= -f2-)" PORT=3491 bun --no-env-file dev   # key never printed
bun run agent:scout -- --base http://localhost:3491 --mode new        # stopped with SIGINT after 92 min
bun run agent:scout -- --base http://localhost:3491 --mode trending   # stopped with SIGINT after 92 min
```

- Branch: `scout-evidence-2`, from `main` at `302b3f3`.
- **Start:** 2026-12-05 17:03:46 UTC. **End:** 2026-12-05 18:35:49 UTC. The dev server ran the whole time with no restart.
- **Capture method.** A watcher captured CoinGecko data within 1 to 5 seconds of each cycle finishing:
  - the same scan read back through MCP `anonl_scan_pools`, served from the server's 60-second scan cache, so the figures equal those the scout printed
  - a direct `GET /onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,quote_token,dex&sort=<pool_created_at_desc|h24_trending>&page=1&reserve_in_usd_min=5000` (the scanner's exact parameters)
  - a direct `GET /onchain/networks/solana/tokens/{mint}/info` for every row
- That is 14 captures and 84 rows compared. Together with the scans' own calls, this is about 200 CoinGecko calls over 92 minutes.

### Scans

| Cycle | Time (UTC) | `new` mode | `trending` mode |
| --- | --- | --- | --- |
| 1 | 17:03 | baseline, 6 rows (printed) | baseline, 6 rows (printed) |
| 2 | 17:18 | **1 new** | 6 unchanged |
| 3 | 17:33 | 6 unchanged, 1 back in the top six (VIDA / SOL, not new) | 6 unchanged |
| 4 | 17:48 | **1 new** | 6 unchanged |
| 5 | 18:03 | **3 new** | **1 new** |
| 6 | 18:18 | **1 new** | 6 unchanged, 1 back in the top six (ACT / SOL, not new) |
| 7 | 18:33 | **2 new, 1 volume move** | 6 unchanged |

Every scan returned `200 · 6 rows · live`. The run saw no HTTP 429 or other upstream error, no token-info failure (all 84 rows had holders, top-10 share and both authorities, so nothing was carried forward as "not checked"), and no dropped rows. The two re-entries were identified from the captures; the transcript only counts them.

**Findings by kind:**
- New pool: 9 (8 in `new` mode, 1 in `trending` mode).
- 24h volume move: 1.
- Liquidity move: 0.
- Flag gained or lost: 0.

### Findings, verbatim

```text
17:18:46 new · Long-tail scan · newest Solana pools · live · as of 2026-12-05 17:18 UTC · 1 new
• pool name "NVIDIA AI / SOL" · mint JgfU…nyQd · age 1h · liq $100.5K · 1 of 6 flags: Top 10 holders own 97.6%

17:48:48 new · Long-tail scan · newest Solana pools · live · as of 2026-12-05 17:48 UTC · 1 new
• pool name "NVIDIA AI / SOL" · mint 8HaZ…98qj · age 2h · liq $153.8K · 1 of 6 flags: Top 10 holders own 91.3%

18:03:49 new · Long-tail scan · newest Solana pools · live · as of 2026-12-05 18:03 UTC · 3 new
• pool name "QRL / SOL" · mint 52K8…izKo · age 50m · liq $74.9K · 1 of 6 flags: Top 10 holders own 97.0%
• pool name "QRL / SOL" · mint 7zob…RgsG · age 53m · liq $108.9K · 1 of 6 flags: Top 10 holders own 96.0%
• pool name "OTF / SOL" · mint 2Wvy…CW3o · age 1h · liq $139.9K · 1 of 6 flags: Top 10 holders own 96.8%

18:03:49 trending · Long-tail scan · trending Solana pools · live · as of 2026-12-05 18:03 UTC · 1 new
• pool name "ZEREBRO / SOL" · mint 8x5V…o2Wn · age 2y · liq $2.03M · 1 of 6 flags: Top 10 holders own 74.7%

18:18:49 new · Long-tail scan · newest Solana pools · live · as of 2026-12-05 18:18 UTC · 1 new
• pool name "Blep / SOL" · mint A5x5…7t8Y · age 53m · liq $94.4K · 1 of 6 flags: Top 10 holders own 97.6%

18:33:50 new · Long-tail scan · newest Solana pools · live · as of 2026-12-05 18:33 UTC · 2 new, 1 liquidity/volume move
• pool name "STEADY / SOL" · mint 526v…SR7h · age 41m · liq $89.3K · 1 of 6 flags: Top 10 holders own 92.4%
• pool name "ACR / SOL" · mint 381E…pump · age 54m · liq $570.0K · 0 of 6 flags
• pool name "QRL / SOL" · mint 7zob…RgsG · age 1h · liq $120.7K · 1 of 6 flags: Top 10 holders own 96.0% · 24h vol $5.04M → $7.88M
```

Every post ended with: Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.

### Verification of every finding

The table shows the app's value from the scan the scout used, then the direct CoinGecko value from 1 to 5 seconds later. Top-10 share, holders and authorities come from token info (CoinGecko caches it for 60 seconds). Liquidity and volume come from the megafilter, where live values can move between two calls a few seconds apart.

| Cycle | Pool | Mint | Liquidity app / direct | 24h volume app / direct | Top-10 % | Holders | Mint, freeze | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 new | NVIDIA AI / SOL | `JgfUCgQkggfciCCcdN6ypNo5Y8WdiTNzZtFhR53nyQd` | 100509.34 / 100509.34 | 5189649.26 / 5207004.85 | 97.5791 = 97.5791 | 2010 = 2010 | revoked = `no`,`no` | match (volume +0.3% in the seconds between calls) |
| 4 new | NVIDIA AI / SOL | `8HaZG2jJrDjzJFwsWyptVu4H2K69vghfBmSCRNsh98qj` | 153769.66 / 153769.66 | 15804351.21 / 15804351.21 | 91.2878 = 91.2878 | 2001 = 2001 | revoked = `no`,`no` | exact match |
| 5 new | QRL / SOL | `52K8zghs7rEiYWC6Tf6G97J114KQyEGJEcQSEkaizKo` | 74921.02 / 74921.02 | 2175520.60 / 2175520.60 | 97.0239 = 97.0239 | 1864 = 1864 | revoked = `no`,`no` | exact match |
| 5 new | QRL / SOL | `7zobnBiBZmBZ3wou6s55aiVwz6HpBfRaYfTYaajZRgsG` | 108898.50 / 108898.50 | 5039245.00 / 5039245.00 | 95.9598 = 95.9598 | 260 = 260 | revoked = `no`,`no` | exact match |
| 5 new | OTF / SOL | `2WvyHFDp5nfFoHXBym2Dxb7f6QGjoRzVqMEc75XoCW3o` | 139903.79 / 139903.79 | 8478911.92 / 8478911.92 | 96.8267 = 96.8267 | 1977 = 1977 | revoked = `no`,`no` | exact match |
| 5 trending | ZEREBRO / SOL | `8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn` | 2029235.18 / 2029235.18 | 2768393.69 / 2768393.69 | 74.7493 = 74.7493 | 52353 = 52353 | revoked = `no`,`no` | exact match |
| 6 new | Blep / SOL | `A5x5BashxXDfkNFEpxE96RnFbGHHzfMGZeEZjmw7t8Y` | 94438.81 / 94438.81 | 4354274.51 / 4354274.51 | 97.5992 = 97.5992 | 1121 = 1121 | revoked = `no`,`no` | exact match |
| 7 new | STEADY / SOL | `526vhLSspSiGHUTCEWXtVHzhPjRj6VY9NNSkyyQYSR7h` | 89261.27 / not in list | 2596239.86 / not in list | 92.4495 = 92.4495 | 2881 = 2881 | revoked = `no`,`no` | token facts match; list membership **not reproduced** |
| 7 new | ACR / SOL | `381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump` | 569995.23 / 569995.23 | 283126.89 / 283126.89 | 9.965 = 9.965 | 128 = 128 | revoked = `no`,`no` | exact match |
| 7 new | QRL / SOL (move) | `7zobnBiBZmBZ3wou6s55aiVwz6HpBfRaYfTYaajZRgsG` | 120654.58 / 121423.64 | 7879782.72 / 8090575.76 | 95.9598 = 95.9598 | 260 = 260 | revoked = `no`,`no` | match (the direct call 2 s later is higher, same direction) |

**"New" was true for all 9.** Each pool was absent from the previous scan's rows and from every earlier scan in the run, so none was a re-entry.

The two NVIDIA AI / SOL findings are different pools for different tokens (`JgfU…`, created 16:08, and `8HaZ…`, created 14:59). The older one was first listed by CoinGecko's filtered list at 17:48, which is why it showed up as new then. Run 1 saw the same thing with USAR / SOL.

**The volume move was computed correctly.** The rule is a 50% and $10K move against the reference value, which stays put until a move is reported:
- 18:03, cycle 5: the pool was reported as new with 24h volume $5,039,245.00, which became the reference. The direct value matched exactly.
- 18:18, cycle 6: $6,337,360.22, up 25.8% and under 50%, so it was not reported and the reference stayed. The direct value matched exactly.
- 18:33, cycle 7: $7,879,782.72, up 56.4% from the reference and over $10K, so it was reported as "24h vol $5.04M → $7.88M". The direct call 2 seconds later read $8,090,575.76, up 60.5%, so it also clears the threshold.

**Other rows.** Beyond the findings, all 84 captured rows were compared:
- Token facts (top-10 share, holders, mint and freeze authority) matched exactly in all 84.
- 70 rows matched liquidity and volume to the cent.
- 13 differed by under 3%, because the direct call came seconds after the scout's.
- 1 row is STEADY, below.

**Missed findings.** I replayed the diff rules over all 14 captured scans and got the same result as the scout: exactly one move (the QRL volume) and no flag change. ACT / SOL's flag text changed from "Top 10 holders own 80.6%" to "80.7%" in trending cycle 7. That is the same flag by rule, and the scout correctly did not report it.

### Open item: STEADY / SOL not reproduced

The scout's 18:33:50 scan listed STEADY / SOL (pool `FxpwNmYefw1StEjZwBYVZ9mRnvYmypimdac2QbYVjUaL`, created 17:52:12) as the newest pool. I could not confirm that CoinGecko's filtered list contained it:
- The direct megafilter call at 18:33:53, and two more at 18:36:33 and 18:37:05, did not list it.
- It was not in any of the six earlier direct captures either.
- The pool itself is real. `GET /onchain/networks/solana/pools/FxpwNm…` at 18:36:33 returned it, created 2026-12-05T17:52:12Z with $91.3K liquidity.
- Its token info matched the scout exactly: top-10 share 92.4495%, 2,881 holders, both authorities revoked.
- Its GT Score at 18:37:05 was 58.17. CoinGecko documents `good_gt_score` as a GT Score of at least 75.

The scanner builds its rows only from that one megafilter response (`src/lib/coingecko/pool-scan.ts`), so the most likely cause is that CoinGecko's filtered list briefly included the pool. That is not proven. I found no app defect that would produce this row, so there is no failing test to write and no code change. A possible hardening, not done here, would be for the scanner to recheck `gt_score` from token info itself.

**Follow-up (later PR): settled as far as live data allows, and the scanner and scout now guard against it.**
- Live checks at 19:03 to 19:14 UTC found no listed pool whose own GT Score was under 75 (202 readings, lowest 75.03). They did find that the filtered list's membership changes between calls a few minutes apart. The numbers are in [docs/LONG_TAIL.md](../LONG_TAIL.md#long-tail-pool-scanner-scan). Whether STEADY scored 75 or more at the moment it was listed is still unknown.
- Every scan row now shows its token's own GT Score from the token info call the scan already makes, and a row says so when the score is below 75 or missing.
- The scout reports a new pool at once only when its own GT Score meets 75. Otherwise the pool is "unconfirmed" until the next scan lists it again. With that rule, STEADY / SOL (GT Score 58.17) would have been printed as unconfirmed at 18:33 and not posted. The CoinGecko call count per scan is unchanged.

### Not observed in this run

- No flag gained or lost, and no liquidity move (no pool crossed both the 25% and $5K liquidity thresholds).
- No upstream 429, 5xx or timeout, so the retry and "not checked" carry-forward paths did not run live.
- No posting, because it was a dry run, and nothing against production.
- No run longer than 92 minutes, and no server restart during the run.
