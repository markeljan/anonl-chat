# AnOnL.fun in 90 seconds

AnOnL.fun helps long-tail Solana traders and AI agents screen new pools with CoinGecko data (`/scan`), inspect a Solana mint (`/token`), and run a scout agent that re-scans on a schedule and logs what changed (`agent:scout`, `/scout`) — inside six AOL-style chat rooms under one `anon#` mask. You've Got Alpha.

**The problem.** New Solana pools can launch with active mint or freeze authority, few holders or thin liquidity; checking by hand takes several CoinGecko pages, while an ungrounded agent can invent figures or repeat deployer hype.

**What the agent does**
- **Scan.** `/scan pools` (MCP `anonl_scan_pools`) lists up to six of the newest or trending Solana pools, shows each token's own GT Score (GeckoTerminal Score) from CoinGecko token info, and counts six red flags per token: "N of 6 flags", a checklist, not a safety rating. Keyless sample rows read "Not in sample" for GT Score. [Scanner](../../src/lib/coingecko/pool-scan.ts)
- **Dossier.** **Inspect** on a row, `/token <mint>` or MCP `anonl_token_dossier` opens one mint: candles, recent trades, authorities, top holders and traders, and the same flags. [Dossier](../../src/lib/coingecko/token-dossier.ts)
- **Scout.** `bun run agent:scout` repeats the scan every 15 minutes, diffs it against the last cycle and drafts a Board note (a dry run unless `--post`). Two recorded live dry runs (46 and 92 minutes, 22 scans) reported 11 new pools and 1 volume move. Every figure checked against a direct CoinGecko call matched, apart from one pool listing that could not be reproduced and is disclosed. [Scout guide](../AGENT_SCOUT.md) · [Evidence](SCOUT_EVIDENCE.md)
- **Scout log and tick.** `/scout` and MCP `anonl_scout_log` show the same comparison as a read-only log, including then vs now (liquidity and price at first sight vs the last re-check) and a first-sight flag/GT Score scorecard for pools the newest-pools feed logged as new (two 2026-12-07 local live tick runs — 80 min and 2 h, 16 pools followed — are recorded in [Scout guide](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server)). A 10-minute Vercel cron (`GET /api/scout/tick`) advances it once `CRON_SECRET` is set (Hobby plans allow only daily crons); on `main`, reads also advance the log and its re-checks (at most once a minute), so no cron is needed. It never posts. Keyless, `outcomes.state` is `no_live_data`. On anonl.fun (2026-12-07) the log is live, but the tick is off (no `CRON_SECRET`) and the deployed build predates read-through re-checks, so it advances only when read and re-checks no pools until the next deploy. [Tick](../../src/app/api/scout/tick/route.ts)

**CoinGecko data at each step**
- Scan: `/onchain/pools/megafilter` (`networks=solana`, `checks=good_gt_score`, `reserve_in_usd_min=5000`), then `/onchain/networks/solana/tokens/{address}/info` for authorities, honeypot flag, holders, top-10 share and the token's own GT Score.
- Dossier: up to seven calls per mint: token `info`, `pools`, `pools/{pool}/ohlcv/{minute|hour}`, `trades`, and the beta `top_holders`, `top_traders` and `holders_chart` endpoints (Analyst plan and above).
- Cards credit "Data by CoinGecko API"; derived figures say "App-computed — not a CoinGecko field." [Field 4](SUBMISSION.md#4-what-role-does-coingecko-api-play-in-your-project-text-required)

**Solana**
- Every scanned token is a Solana mint; its mint and freeze authority are core checks.
- A cited call becomes a Solana Action/Blink with a Jupiter quote preview and a 2% fee split. Nothing is signed for you.
- `$ANONL` is a Token-2022 mint with no liquidity pool and no price. [Field 5](SUBMISSION.md#5-how-does-your-project-use-solana-text-required)

**Sample versus live**
- With a server CoinGecko key, results say `live`. Without one, the scan returns six recorded rows from 2026-12-05 18:30 UTC with figures, and the dossier returns a saved WIF capture for the WIF mint (any other mint is "not looked up", with no figures). Both are marked `saved_sample` and say "Saved sample, not live".
- The scout and the tick never treat sample data as findings.
- In chat, a model-written scan, dossier or swap card is replaced by the server's own data. [Track lens](JUDGING.md#track-lens)

**Run it**

The first screen of `#solana-trenches` shows a **Latest from the scout** strip (stored log, or the dated saved sample on a keyless server) with **Run /scan pools**. Page load does not call CoinGecko.

```bash
bun install
PORT=3100 bun dev
bun run agent:scout -- --base http://localhost:3100 --once
```

Keyless, the scout prints "nothing to post" (sample data). Set `COINGECKO_API_KEY` on the server for live data.

**Limits**
- anonl.fun was last deployed on 2026-12-07 (21:21 UTC) at about `main`'s `8f7b95e`, with `/scan`, the dossier and the scout log on live CoinGecko data. It does not have the phone layout fixes from #93, PR #97/#101 router additions, PR #99 security hardening, read-through scout re-checks (#100), PR #102 post-hydration loading of Privy and closed dialogs, anything merged since (#104 Privy on demand, #105–#108 MCP audit fixes and the dossier's GT Score, #109 phone tap targets, #110/#112 token search by name or ticker, #111 Board + Terminal fixes, #114 live token card contrast and SSE/MCP headers), the optional scout tick (no `CRON_SECRET`), or model-backed chat (deterministic router). [Production check](../qa/PRODUCTION_CHECK.md)
- The scout has never posted to production. The tick's Postgres storage is tested against a throwaway local PostgreSQL ([evidence](SCOUT_EVIDENCE.md)); the tick itself has not run against the hosted database, though the production scout log reports `storageBackend: "postgres"`.
- No payment, swap or payout has run with real funds through the app.
- Not investment advice.
