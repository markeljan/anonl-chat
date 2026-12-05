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
  - Anything on production, which serves an older build without `anonl_scan_pools`.
