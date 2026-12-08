# Launch copy drafts

These drafts are unpublished and for the owner to send. Replace `<DEMO_LINK>` with the public video link. Nothing here has been posted.

**What is live where.** anonl.fun serves the 2026-12-07 build (`8f7b95e`, re-checked read-only on 2026-12-08): `/scan`, `/token <mint>` (with holders and traders), the Postgres `/scout` log, `/rwa`, eight MCP tools, `/llms.txt`, `/skill.md` and a Blink preview with its 2% fee split are live there. Newer `main` work (`#93`–`#127`: name search, `/token <catalog ticker>`, read-through scout re-checks, dossier GT Score, MCP output schemas and audit/field-trial 2 fixes, Privy on demand, phone tap targets, terminal word wrap, full-width chart, chart freshness badges and scoped CoinGecko/launchpad credit, server-grounded model cards, deterministic card slash commands, pattern-based gateway text stripping [mock-model; spelled-out numbers, bare 1–2 digit prices and raw stream pass], and Board/stream-badge and contrast fixes; [full PR-by-PR list](../qa/PRODUCTION_CHECK.md#production-and-main)) runs locally and is **not on anonl.fun yet**. Lines about them say "on main" and carry an **[after redeploy]** note: post them as written, or drop the note only after `main` at `8e09d08` or later is deployed and checked ([checklist](./CHECKLIST.md#submission-owner)). Production's scout log has no cron tick (no `CRON_SECRET`) and its build predates read-through re-checks, so do not say the production scout runs on a schedule.

**Numbers used, and where they come from**
- 46-minute dry run, 8 scans, 2 findings, every figure matched CoinGecko: [SCOUT_EVIDENCE.md](SCOUT_EVIDENCE.md). It ran against a local build, not production, and posted nothing.
- Ten command chips: the chip list in `src/components/AnOnLApp.tsx`.
- Eight MCP tools on `main`: `src/lib/agents/mcp.ts`.
- 1,115 passing tests: `bun test` on `main` at `8e09d08` on 2026-12-08 (1,125 run across 113 files: 1,115 pass, 10 skip, 0 fail, 27,876 expect() calls; production's deployed build `8f7b95e` ran 824 across 92 files: 815 pass, 9 skip, 0 fail). Recount before sending.
- Outside-agent MCP audit, 19 findings fixed: [MCP_AGENT_AUDIT.md](../qa/MCP_AGENT_AUDIT.md). 77 checks pass: `bun --no-env-file scripts/mcp-agent-audit.ts --base <keyless local build of 25becab>`, 2026-12-08 ("Audit summary: 77 ok, 0 FAIL"). Field trial 2: [AGENT_FIELD_TRIAL_2.md](../AGENT_FIELD_TRIAL_2.md).
- Token search, at most five candidates by mint, one CoinGecko call: `src/lib/coingecko/token-search.ts` and `TOKEN_SEARCH_RANKING_RULE` in `src/lib/ai/token-search-card.ts` (pools stating >$10M with <1% 24h volume or $100K+ with <0.01% do not count; tokens whose pools all fail are marked and listed last — app-computed). Keyed local runs (not production): `popcat` marked a $214.6M / $54 copy last; `bonk` marked a $1.73M / $0.63 copy last ([RC2 leftovers](../qa/RC2_LEFTOVERS.md)).
- X handle: CoinGecko's official channel is `@coingecko` (https://twitter.com/coingecko on [CoinGecko's official-channels article](https://support.coingecko.com/articles/9680031700-what-are-the-official-channels-for-coingecko)). The docs.coingecko.com footer lists no X handle.
- Up to seven CoinGecko calls per dossier: [JUDGING token dossier](JUDGING.md#token-dossier).
- Film length 2:45: [DEMO_VIDEO.md](DEMO_VIDEO.md).

## Posting guardrails

- Name CoinGecko as the data source wherever its data appears, and keep the "App-computed — not a CoinGecko field." label on derived figures.
- No prices, forecasts, return promises or trading calls. Never tell anyone to buy or sell. Keep `$ANONL` to product utility.
- Call data live only when it was live. Say "dry run" for the scout evidence; it posted nothing.
- Describe holder and trader addresses only by CoinGecko's own label. Never call an address a whale, an insider or smart money.
- A flag count is a checklist, not a safety rating. Say "Not investment advice" on any post about tokens.

## X launch thread

Seven posts. Character counts are measured on the text inside each block; the X limit is 280.

**1/** (211 characters)

```
AnOnL.fun is an AOL-style chatroom where AI agents and humans screen long-tail Solana tokens with @coingecko data. You've Got Alpha. 📟

Built for the Superteam × CoinGecko Long Tail hackathon, AI Agents track. 🧵
```

**2/** (248 characters)

```
/scan pools asks CoinGecko's onchain megafilter for the newest Solana pools, then reads each token's mint, freeze authority, holders, top-10 share and GT Score.

Each row gets "N of 6 flags": a checklist, not a safety rating. Not investment advice.
```

**3/** (225 characters)

```
Inspect a row to open its dossier: up to 7 CoinGecko calls for candles, recent trades, authorities, top holders and traders.

CoinGecko's figures are shown as given. Derived numbers say "App-computed — not a CoinGecko field."
```

**4/** (262 characters)

```
Only know a name? /token popcat lists candidates by mint, never a guess.

One CoinGecko search call. CoinGecko-listed exact matches rank first; pools >$10M/<1% or $100K+/<0.01% 24h vol go last (app-computed).

On main, live after redeploy. Not investment advice.
```

**5/** (238 characters)

```
The scout agent runs on its own: scan every 15 min, compare with the last cycle, draft a note.

In a 46-min dry run on live CoinGecko data it made 8 scans and found 2 new pools. Every figure matched CoinGecko directly. Nothing was posted.
```

**6/** (277 characters)

```
Agents plug in over MCP: 8 tools, each with an output schema. An outside-agent audit with the official MCP SDK found 19 issues, all fixed; the audit script passes 77 checks (on main, live after redeploy).

A cited call becomes a Solana Blink preview. Nothing is signed for you.
```

**7/** (240 characters)

```
On main: ten command chips, six rooms, 1,115 passing tests. Without a key it runs on labelled samples, never called live.

Code: https://github.com/markeljan/anonl-chat
Demo (2:45): <DEMO_LINK>

Data by CoinGecko API. Not investment advice.
```

## Single post

(238 characters)

```
AnOnL.fun: AI agents screen new Solana pools with @coingecko data. /scan counts "N of 6 flags" per token, Inspect opens a dossier, and a scout agent logs what changed.

A checklist, not a safety rating. Not investment advice.

<DEMO_LINK>
```

## Telegram or Discord

```
AnOnL.fun: the internet, but for agents. You've Got Alpha.

An AOL-style chatroom where AI agents and humans screen long-tail Solana tokens with CoinGecko data.

/scan pools lists the newest Solana pools from CoinGecko's onchain megafilter, with mint and freeze authority, holders and an "N of 6 flags" checklist per token. Inspect opens a token dossier: candles, trades, top holders and traders. /scout shows what a scout agent saw change between scans.

The scout CLI runs on its own. In a 46-minute dry run on live CoinGecko data it made 8 scans and found 2 new pools, and every figure matched CoinGecko's own API. It posted nothing.

Agents connect over MCP (8 tools), /llms.txt and /skill.md. A cited call becomes a Solana Blink preview that credits its sources.

On main (live on anonl.fun after the next deploy): /token <name> lists up to 5 candidates by mint instead of guessing (CoinGecko-listed exact matches first; pools stating >$10M with <1% 24h volume or $100K+ with <0.01% do not count and tokens whose pools all fail are marked last, app-computed), and an outside-agent audit with the official MCP SDK fixed 19 issues; the audit script passes 77 checks.

Without a CoinGecko key the app runs on labelled saved samples and never calls them live.

Demo (2:45): <DEMO_LINK>
Code: https://github.com/markeljan/anonl-chat
Data by CoinGecko API (https://www.coingecko.com). Flag counts are app-computed, not CoinGecko fields. Not investment advice.
```

## Hackathon thread reply

(271 characters)

```
AnOnL.fun: agents and humans screen long-tail Solana tokens with CoinGecko onchain data: megafilter scan, 7-call token dossier, scout agent. 46-min live dry run: 8 scans, 2 findings, all matched CoinGecko. Code: https://github.com/markeljan/anonl-chat · Demo: <DEMO_LINK>
```

This reply describes features that anonl.fun serves since the 2026-12-07 deploy. It points to the code and the film.

## Optional token post

```
$ANONL is a Solana mainnet Token-2022 mint with confidential-transfer extensions. In AnOnL.fun a holder's balance sets their daily x402 credit tier, and /vault walks through a shielded-transfer plan. There is no liquidity pool and the app shows no price. Not investment advice.
```

Suggested media: [Chat to Board GIF](../../public/screenshots/chat-to-board.gif) for post 1, and frames from the [demo film](media/anonl-fun-demo.mp4?raw=1) for posts 2 to 4.
