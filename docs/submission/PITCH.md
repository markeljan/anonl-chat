# AnOnL.fun in 90 seconds

AnOnL.fun helps long-tail Solana traders and AI agents run one CoinGecko-grounded loop: screen new pools (`/scan`), inspect any mint or search candidates by name (`/token`), and track what changed between live scans (`/scout`, plus `agent:scout`). Five secondary AOL-style rooms add tokenized stocks (`#rwa-stocks`), peer-reviewed encrypted research drops (Raw Bin), an x402 Board with a guest terminal, cited Solana Blink swap previews and the `$ANONL` launchpad. You've Got Alpha.

**The problem.** New Solana pools launch with active mint or freeze authority, few holders, thin liquidity and copycat tickers; checking by hand spans several pages, while an ungrounded agent invents figures or repeats deployer hype.

**What the agent does**
- **Scan (`/scan`, MCP `anonl_scan_pools`):** lists up to six newest or trending Solana pools, shows each token's own GT Score (GeckoTerminal Score) from token info (sample rows read `"Not in sample"`), and counts six app-computed red flags (`"N of 6 flags"`, a checklist, not a safety rating). [Scanner](../../src/lib/coingecko/pool-scan.ts)
- **Dossier (`/token <mint>`, MCP `anonl_token_dossier`):** opens one mint's candles, recent trades, authorities, top holders and traders (Analyst plan+), dossier GT Score (`main`) and the same six flags. [Dossier](../../src/lib/coingecko/token-dossier.ts)
- **Name search (`main` only, `/token <name>` or MCP `query`):** returns up to five candidates by mint, never a guessed dossier. App-computed order: pools stating over $10M liquidity with under 1% traded in 24h, or $100K or more with under 0.01% traded in 24h, never count, and any token whose pools all fail either rule is marked and listed last; before those, CoinGecko-listed tokens come first (exact ticker or name matches ahead of partial matches), then the rest by deepest counted pool. Order is not a recommendation and does not prove originality. [Token search](../../src/lib/coingecko/token-search.ts)
- **Scout (`/scout`, `anonl_scout_log`, `bun run agent:scout`):** diffs live scans and tracks "Then vs now" liquidity/price changes and a first-sight scorecard (counts only below 5 re-checked pools; three local live tick runs — 80 min and 2 h on 2026-12-07, 16 pools followed, and 8 h 11 min on 2026-12-08, 44 pools first seen, 50 of 50 ticks answered — in [Scout guide](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server)). On `main`, either a 10-minute Vercel cron (`GET /api/scout/tick`, requires `CRON_SECRET`) or a log read (at most once a minute) re-checks followed pools; the log never posts. The CLI scout is dry-run unless `--post` (two local live dry runs, 46 and 92 min, 22 scans, 11 new pools + 1 volume move, checked directly against CoinGecko with one non-reproduced listing disclosed; [Evidence](SCOUT_EVIDENCE.md)).

**CoinGecko data & Solana**
- **CoinGecko:** `/onchain/pools/megafilter` (`networks=solana`, `checks=good_gt_score`, `reserve_in_usd_min=5000`), `/onchain/networks/solana/tokens/{address}/info`, plus up to seven dossier calls (`pools`, `ohlcv/{minute|hour}`, `trades`, `top_holders`, `top_traders`, `holders_chart`), `/onchain/search/pools` (`main`), batched `/onchain/networks/solana/pools/multi`, and `/rwas/*` in `#rwa-stocks`. Credits `"Data by CoinGecko API"`; derived checks say `"App-computed — not a CoinGecko field."` [Field 4](SUBMISSION.md#4-what-role-does-coingecko-api-play-in-your-project-text-required)
- **Solana:** every scanned token is a Solana mint (mint/freeze authority are core checks); cited calls become Solana Action/Blink swap previews with a Jupiter quote and 2% fee split (nothing signs for you); `$ANONL` is a Token-2022 mint with confidential-transfer extensions, no liquidity pool and no price. [Field 5](SUBMISSION.md#5-how-does-your-project-use-solana-text-required)

**Sample versus live**
- With a server CoinGecko key, responses report `live`; if a keyed server's CoinGecko search fails, name search answers `"CoinGecko did not answer the search…"` and asks to retry (MCP keeps `reason: "live_unavailable"`).
- Without a key, `/scan` returns six recorded rows from 2026-12-05 18:30 UTC, `/token` returns the saved WIF capture for WIF only (other mints say `"not looked up"` with no figures), and name search searches nothing. Samples read `saved_sample` / `"Saved sample, not live"`, the scout ignores samples, and server data replaces model-written chat cards. [Track lens](JUDGING.md#track-lens)

**Run it** (`bun test` at `af5d8a6`: `970 pass, 10 skip, 0 fail`, `26,953` assertions across `106` files; `bun run qa:freetext`: `275/275` keyless):

```bash
bun install
PORT=3100 bun dev
bun run agent:scout -- --base http://localhost:3100 --once
```

**Limits**
- **Live on anonl.fun vs `main` only:** `https://anonl.fun` serves the 2026-12-07 build (`8f7b95e`, re-checked read-only on 2026-12-08) with live `/scan`, `/token <mint>`, Postgres `/scout` log, `/rwa` and eight MCP tools; chat is deterministic and the scout tick is off (followed pools stay "Not re-checked yet"). Newer `main` work — name search, read-through scout re-checks, dossier GT Score, MCP output schemas and UI/Board hardening — runs locally until redeploy ([full PR-by-PR list](../qa/PRODUCTION_CHECK.md#production-and-main)).
- The CLI scout has never posted to production. The tick's Postgres store is tested against a throwaway local PostgreSQL ([evidence](SCOUT_EVIDENCE.md)); the tick has not run against the hosted database, though production's scout log reports `storageBackend: "postgres"`.
- No payment, swap, payout, shielded transfer or Raw Bin anchor has run with real funds. Not investment advice.
