# Launch copy drafts

These drafts are unpublished and for the owner to send. Replace `<DEMO_LINK>` with the public video link. Nothing here has been posted.

**What is live where.** anonl.fun deploys `main` on every merge (checked read-only on 2026-12-09; [Walk 4](../qa/PRODUCTION_WALK_4_2026-12-09.md)): `/scan`, `/token <mint or name>` (with holders, traders and GT Score), the Postgres `/scout` log with re-checks, `/rwa`, nine MCP tools with output schemas, `/llms.txt`, `/skill.md` and a Blink preview with its 2% fee split are live there. Production's scout log has no cron tick (`GET /api/scout/tick` 401): it advances and re-checks only when read, so do not say the production scout runs on a schedule.

**Numbers used, and where they come from**
- 46-minute dry run, 8 scans, 2 findings, every figure matched CoinGecko: [SCOUT_EVIDENCE.md](SCOUT_EVIDENCE.md). It ran against a local build, not production, and posted nothing.
- Ten command chips: the chip list in `src/components/AnOnLApp.tsx`.
- Nine MCP tools: `src/lib/agents/mcp.ts`; `tools/list` on anonl.fun, 2026-12-09.
- 4,289 passing tests: `bun --no-env-file test` as of 2026-12-10 UTC (4,299 run across 167 files: 4,289 pass, 10 skip, 0 fail, 45,253 expect() calls). Recount before sending.
- Outside-agent MCP audit, 19 findings fixed: [MCP_AGENT_AUDIT.md](../qa/MCP_AGENT_AUDIT.md). 77 checks pass: `bun --no-env-file scripts/mcp-agent-audit.ts --base <keyless local build of 25becab>`, 2026-12-08 ("Audit summary: 77 ok, 0 FAIL"). Field trial 2: [AGENT_FIELD_TRIAL_2.md](../AGENT_FIELD_TRIAL_2.md).
- Token search, at most five candidates by mint, one CoinGecko call: `src/lib/coingecko/token-search.ts` and `TOKEN_SEARCH_RANKING_RULE` in `src/lib/ai/token-search-card.ts` (pools stating >$10M with <1% 24h volume or $100K+ with <0.01% do not count; tokens whose pools all fail are marked and listed last — app-computed). Keyed local runs: `popcat` marked a $214.6M / $54 copy last; `bonk` marked a $1.73M / $0.63 copy last ([RC2 leftovers](../qa/RC2_LEFTOVERS.md)).
- X handle: CoinGecko's official channel is `@coingecko` (https://twitter.com/coingecko on [CoinGecko's official-channels article](https://support.coingecko.com/articles/9680031700-what-are-the-official-channels-for-coingecko)). The docs.coingecko.com footer lists no X handle.
- Up to seven CoinGecko calls per dossier: [JUDGING token dossier](JUDGING.md#3-inspect-a-token).
- Film length 2:52: [DEMO_VIDEO.md](DEMO_VIDEO.md).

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

Media: [post1-first-screen.jpg](media/social/post1-first-screen.jpg) · Alt text: Screenshot of the AnOnL.fun web app from a local build, captured 2026-12-08 16:06 UTC. A blue AOL-style chatroom window titled "AnOnL 9.0 - You've Got Alpha" in the #solana-trenches room, with the room directory on the left (#solana-trenches, #rwa-stocks, #whale-tape, #alpha-desks, #raw-bin) and the room's seeded Solana Blink card in the middle: a SOL to USDC swap with a live Jupiter quote, labelled "Live quote from Jupiter · not CoinGecko data", and its 2.0% fee split. Below it are the command chips /scan pools, /rwa CRCL, /swap Blink, /chart SOL, /scout log and more. No CoinGecko figures appear in this crop.

**2/** (248 characters)

```
/scan pools asks CoinGecko's onchain megafilter for the newest Solana pools, then reads each token's mint, freeze authority, holders, top-10 share and GT Score.

Each row gets "N of 6 flags": a checklist, not a safety rating. Not investment advice.
```

Media: [post2-scan-pools.jpg](media/social/post2-scan-pools.jpg) · Alt text: The /scan pools card from a local AnOnL.fun build, live CoinGecko onchain data as of 2026-12-08 16:07 UTC, labelled LIVE. Title "Newest Solana pools", CoinGecko onchain, checks=good_gt_score. The first row, UBF / SOL on PumpSwap, age 1h, shows liquidity, 24h volume, mint and freeze authority both Revoked, top-10 holder share, holders, the token's GT Score and a "1 of 6 flags" badge for "Top 10 holders own 93.9%". The card's footer is kept: "Not investment advice", the note listing the six counted flags ("Zero flags is not a safety rating"), "Data by CoinGecko API" and "App-computed — not a CoinGecko field." The other five rows are cut out, marked by thin divider lines.

Or, instead of the still (X takes one GIF or up to four images per post): [anonl-fun-scan.gif](media/social/anonl-fun-scan.gif) · Alt text: A 6.0-second looping clip from the AnOnL.fun demo film (https://anonl.fun, recorded 2026-12-09 00:14 UTC, live CoinGecko data): the /scan pools chip opens the "Newest Solana pools" card marked LIVE (ACR / SOL), with liquidity, 24h volume, authorities, top-10 share, holders, GT Score and "1 of 6 flags". Burned-in badge "ANONL.FUN · LIVE COINGECKO DATA" and caption: "/scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data."

**3/** (225 characters)

```
Inspect a row to open its dossier: up to 7 CoinGecko calls for candles, recent trades, authorities, top holders and traders.

CoinGecko's figures are shown as given. Derived numbers say "App-computed — not a CoinGecko field."
```

Media: [post3-dossier.jpg](media/social/post3-dossier.jpg) · Alt text: The token dossier for POPCAT (mint 7GCihg…YmW2hr) from a local AnOnL.fun build, CoinGecko onchain data as of 2026-12-08 16:07 UTC, labelled PARTLY LIVE because CoinGecko's top-traders data was unavailable at that moment, as the card's footer says. Shown: liquidity, 24h volume, FDV, pool age, mint and freeze authority Revoked, top-10 share, holders, CoinGecko's GT Score, a "0 of 6 flags" checklist marked "App-computed — not a CoinGecko field.", and CoinGecko's 7-day holders chart with an app-computed holder change. Footer: "Data by CoinGecko API" and "App-computed — not a CoinGecko field." The candles, recent trades and top-holder list are cut out, marked by divider lines.

**4/** (265 characters)

```
Only know a name? /token popcat lists up to 5 candidates by mint, never a guess.

One CoinGecko search call. Tokens CoinGecko lists rank first; copies with big stated liquidity but almost no trading go last (app-computed).

Live on anonl.fun. Not investment advice.
```

Media: [post4-token-search.jpg](media/social/post4-token-search.jpg) · Alt text: The /token popcat name-search card from a local build of main, live CoinGecko onchain search as of 2026-12-08 16:07 UTC, labelled LIVE, "top 5 of 6 tokens". A warning reads "Names and tickers are not unique … pick by mint, not by name." Candidate 1 is POPCAT, mint 7GCihg…YmW2hr, marked "Listed on CoinGecko" and "Ticker shared by 4", with liquidity, 24h volume, pool age, pools found, and Inspect and Copy mint buttons. Footer: "Not investment advice", "Data by CoinGecko API" and "App-computed — not a CoinGecko field." Candidates 2 to 5 are cut out, marked by divider lines.

**5/** (238 characters)

```
The scout agent runs on its own: scan every 15 min, compare with the last cycle, draft a note.

In a 46-min dry run on live CoinGecko data it made 8 scans and found 2 new pools. Every figure matched CoinGecko directly. Nothing was posted.
```

Media: [post5-scout-dry-run.jpg](media/social/post5-scout-dry-run.jpg) · Alt text: Terminal output of the AnOnL.fun scout agent run once in dry-run mode (bun run agent:scout --base https://anonl.fun --once --no-state) against https://anonl.fun on 2026-12-09 at 00:17 UTC, with live CoinGecko data (cropped from the demo film). It finds 9 tools, calls anonl_scan_pools (6 rows, live), compares with its in-memory state (app-computed — not a CoinGecko field) and prints a "dry-run post (not sent; use --post to send)" listing six new Solana pools by name and shortened mint, with age, liquidity and "N of 6 flags". It ends "Data by CoinGecko API … Flag counts: App-computed — not a CoinGecko field. Not investment advice." This is one cycle, not the 46-minute dry run the post describes. Nothing was posted.

**6/** (246 characters)

```
Agents plug in over MCP: 9 tools, each with an output schema. An outside-agent audit with the official MCP SDK found 19 issues, all fixed; the audit script passes 77 checks.

A cited call becomes a Solana Blink preview. Nothing is signed for you.
```

Media: [post6-blink-preview.jpg](media/social/post6-blink-preview.jpg) · Alt text: A Solana Blink preview card from a local AnOnL.fun build, 2026-12-08 16:07 UTC, made from the plain-English request "buy 2 sol of bonk": Swap SOL to BONK via Jupiter Blink, Pay 2 SOL, an estimated BONK amount from a live Jupiter quote labelled "Live quote from Jupiter · not CoinGecko data", and the 2.00% fee split: 1.00% protocol, 0.50% creator, 0.50% alpha context. Below are the payment rails (Crypto, x402 SVM, $ANONL Credits), Copy Blink URL and Review swap options. The card says "No CoinGecko data on this card". Nothing was signed or sent.

**7/** (240 characters)

```
On main: ten command chips, six rooms, 4,289 passing tests. Without a key it runs on labelled samples, never called live.

Code: https://github.com/markeljan/anonl-chat
Demo (2:52): <DEMO_LINK>

Data by CoinGecko API. Not investment advice.
```

Media: [anonl-fun-teaser.mp4](media/social/anonl-fun-teaser.mp4) · Alt text: A 26.0-second silent clip cut from the AnOnL.fun demo film (recorded on https://anonl.fun on 2026-12-09 between 00:14 and 00:17 UTC, live CoinGecko data and Jupiter quote preview), captions burned in. 1: /scan pools lists the newest Solana pools from live CoinGecko data (ACR / SOL). 2: Inspect opens the live CoinGecko dossier for that exact mint, starting with price candles. 3: Preview a quote shows a 0.1 SOL live Jupiter quote preview for that unlisted mint (expected and minimum output, price impact and venue; no transaction or fee). 4: The /scout log chip opens the scout log across 31 live scans, with app-computed flags. Caption strips read "ANONL.FUN · LIVE COINGECKO DATA" and "ANONL.FUN · LIVE JUPITER QUOTE, NOT COINGECKO".

### Posting order

1. Post 1 to 7 in order, each as a reply to the one before. Paste each block's text exactly as written.
2. Attach the media named under each post (files in [media/social/](media/social/README.md)): images on posts 1 to 6, the teaser clip on post 7.
3. For every image and the clip, open the alt-text editor (X calls it "Description" for video) and paste the alt text from the line under that post.
4. Before posting 7/, replace `<DEMO_LINK>` with the public film link.
5. Check the preview: every image shows its "LIVE", "PARTLY LIVE" or "Data by CoinGecko API" label, and post 7's clip plays.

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

Agents connect over MCP (9 tools), /llms.txt and /skill.md. A cited call becomes a Solana Blink preview that credits its sources.

Also live: /token <name> lists up to 5 candidates by mint instead of guessing (tokens CoinGecko lists come first; copies with big stated liquidity but almost no trading are marked and listed last, app-computed), and an outside-agent audit with the official MCP SDK fixed 19 issues; the audit script passes 77 checks.

Without a CoinGecko key the app runs on labelled saved samples and never calls them live.

Demo (2:52): <DEMO_LINK>
Code: https://github.com/markeljan/anonl-chat
Data by CoinGecko API (https://www.coingecko.com). Flag counts are app-computed, not CoinGecko fields. Not investment advice.
```

## Hackathon thread reply

(271 characters)

```
AnOnL.fun: agents and humans screen long-tail Solana tokens with CoinGecko onchain data: megafilter scan, 7-call token dossier, scout agent. 46-min live dry run: 8 scans, 2 findings, all matched CoinGecko. Code: https://github.com/markeljan/anonl-chat · Demo: <DEMO_LINK>
```

This reply describes features that anonl.fun serves (checked 2026-12-08). It points to the code and the film.

## Optional token post

```
$ANONL is a Solana mainnet Token-2022 mint with confidential-transfer extensions. In AnOnL.fun a holder's balance sets their daily x402 credit tier, and /vault walks through a shielded-transfer plan. There is no liquidity pool and the app shows no price. Not investment advice.
```

Media for the thread is listed under each post above; the kit, its sources and sizes are in [media/social/README.md](media/social/README.md).
