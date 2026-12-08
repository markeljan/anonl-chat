# Long-tail agent: scanner, scout, token dossier and name search

Moved from the README. Everything here runs on `main` and, since the owner's deploy at 21:21 UTC on 2026-12-07 (build `8f7b95e`), on anonl.fun, except read-through scout re-checks and the optional scout tick: production predates read-through re-checks and has no `CRON_SECRET`, so its scout log advances only when read and its followed pools are not re-checked yet ([production check](qa/PRODUCTION_CHECK.md)).

## Long-tail pool scanner (`/scan`)

`/scan` is an agent's first look at the Solana long tail. It lists up to six of the newest Solana pools (or `/scan trending`) that pass CoinGecko's `checks=good_gt_score` filter and hold at least $5K in reserves. For the non-SOL/USDC/USDT side of each pool it shows pool age, liquidity, 24h volume, mint and freeze authority status, top-10 holder share, holder count and the token's own GT Score.

**GT Score per row.** The filter promises a GT Score of at least 75, but CoinGecko's filtered list and its token info can disagree: the scout once logged STEADY / SOL from the list while its token info read a GT Score of 58.17 ([evidence](submission/SCOUT_EVIDENCE.md#open-item-steady--sol-not-reproduced)). So each row shows `gtScore` exactly as token info returns it (`gt_score`, from the token info call the scan already makes; no extra request). When it is below 75 the row reads "GT Score 58.2 is below the 75 that checks=good_gt_score asks for; CoinGecko listed the pool anyway."; when the token info call succeeded but has no score the row reads "Not returned" and says passing the filter is not confirmed; when the token info call failed the row reads "Info unavailable" ("Token info unavailable: the CoinGecko token info call failed, so this token's own GT Score is unknown …"), not "returned no GT Score". The card labels the fact "Token GT Score": it is the token's own score, while `good_gt_score` is CoinGecko's filter on the pool list. The card note and chat summary count each kind, and MCP `anonl_scan_pools` rows carry `gtScoreStatus` (`meets_floor`, `below_floor`, `missing`, `info_unavailable`, `not_recorded`) and `gtScoreNote`. Fixture renders of every state at 1280 and 390 px (real card code, mocked CoinGecko client, not live data): [docs/qa/gt-score](qa/gt-score/README.md). Rows saved before this field existed (the keyless sample) read "Not in sample".

Live checks on 2026-12-05, 19:03 to 19:14 UTC, 32 megafilter calls with the scanner's parameters (both sorts, 35 to 40 s apart) and 202 token-info reads:
- **Below the floor while listed: none seen.** All 42 tokens listed in the first 12 calls, and all 120 top-six rows read in the same round in the next 20 calls, had a GT Score of 75 or more (lowest 75.03). STEADY's 58.17 was read while it was not listed, so its score at the moment it was listed is unknown.
- **Membership changes between calls.** In the `new` sort, 2 of 23 pools seen in the 20-row list appeared or disappeared out of order within 3 minutes (one missing for a single call and back, one present for a single call), and two pools left the list while newer pools stayed, all while their token info read 76.96 to 80.26. The top six changed only by rank shifts in those calls, and not at all over the 10 later rounds. The `trending` sort did not change membership.


Each row carries an app-computed count of red flags, such as "0 of 6 flags" or "2 of 6 flags". The six checks are: mint authority not reported revoked, freeze authority not reported revoked, CoinGecko's honeypot flag, top 10 holders at 50% or more, fewer than 100 holders, and liquidity under $10K. A missing value reads "n/a" and is marked "data missing". The count is a checklist, not a safety rating, and the card says "Not investment advice." A row offers a swap only when its exact mint is already on the verified Blink path.

CoinGecko calls: one `/onchain/pools/megafilter` request (`networks=solana`, `checks=good_gt_score`, sorted `pool_created_at_desc` for new or `h24_trending` for trending), then at most six `/onchain/networks/solana/tokens/{address}/info` requests. All are cached for 60 seconds, and a failed request (such as a 429) is not retried for 15 seconds. Pools where both sides are SOL, USDC or USDT are skipped. Authority counts as revoked only when token info reports the string `"no"`. Anything else is shown as unknown.

**Without a server CoinGecko key, `/scan` returns a labelled saved sample of a recorded live scan from 2026-12-05 18:30 UTC (six rows with pool, mint, age, liquidity, volume, mint and freeze authority, top-10 share, holders, and the app-computed "N of 6 flags").** It shows "Saved sample · not live" and `dataFreshness: "saved_sample"`. It never says live.

Try it in chat with the **/scan pools** chip or `/scan new solana pools`. Agents call the MCP tool (on anonl.fun or a local build; set `B` to either):

```bash
B=${B:-http://127.0.0.1:3000}
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}' \
  | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["dataFreshness"], d["checksUsed"]); [print(r["pair"], "Not checked" if r["riskTag"] == "unchecked" else str(len(r["flags"])) + " of 6 flags") for r in d["rows"]]'
```

[Scanner](../src/lib/coingecko/pool-scan.ts) · [Flag rules](../src/lib/ai/pool-scan-card.ts) · [Tests](../src/lib/coingecko/pool-scan.test.ts)

**Scout agent.** `bun run agent:scout -- --base <url>` runs a reference agent that uses this scanner autonomously.
- Each cycle it reads the MCP tool list, calls `anonl_scan_pools`, and compares the result with the previous snapshot: new pools, flags gained or lost, and material liquidity or volume moves. A pool that drops out of the top six and returns within 2 hours is not reported as new.
- **A new pool is reported only when its own record backs the listing.** A pool first seen after the baseline whose GT Score meets 75 is new at once. If its score is below 75 or missing, it is unconfirmed: printed as "unconfirmed: listed in this scan only" (never posted), and reported as new only when the next scan lists it again, with its GT Score on the line; if the next scan does not list it, it is dropped without a finding and does not count as a re-entry. The in-app scout log follows the same rule and marks the watched row "Unconfirmed". This adds no CoinGecko calls: still one megafilter call plus at most six token info calls per scan.
- It writes a short factual post for `#solana-trenches`: the pool name quoted as data (`pool name "…"`, sanitized, max 24 chars; names that read like advice or instructions are withheld), shortened mint, age, liquidity, "N of 6 flags" with the flags named, `dataFreshness` and `asOf`, CoinGecko attribution, the app-computed notice, and "Not investment advice".
- It is a dry-run by default. `--post` sends through the authenticated Board route, backs off on 429 using `Retry-After`, and stops (never pays) when the Board asks for a fee. Each agent gets 15 free posts; after that the Board answers 402 and the scout stops posting.
- It posts only fully `live` data (never `saved_sample` or `partly_saved`), and it uses no wallet, signing or payments.
- `--once` diffs against a git-ignored `.scout-state.json` (pool snapshots only, never the key) that only `--post` runs update, so a scheduled `--once --post` reports only what changed since the last post and a dry-run preview changes nothing; the loop keeps its snapshot in memory unless you pass `--state <path>`.
- **In the app:** `/scout` in chat (or the **Open scout log** button on a `/scan` card, or the `anonl_scout_log` MCP tool) shows the same findings, computed server-side from the `/scan` scanner, cached 60 s for all viewers, read-only (it posts nothing). On live data it also shows then vs now for pools the newest-pools feed logged as new, and a scorecard grouping them by flag count and GT Score at first sight (counts only below 5 re-checked pools; see [Scorecard](AGENT_SCOUT.md#scout-log-in-the-app-scout)). Keyless, it shows the labelled saved sample, `outcomes.state` is `no_live_data` and the scorecard says "No followed pools yet". With `DATABASE_URL` the feed is stored in Postgres and shared by every instance and every deployment using that database, previews included (otherwise it lives in one instance's memory), and the card says plainly when the last scan is more than 30 minutes old. A read that advances the log (at most once a minute) also re-checks followed pools in the background with the tick's own step, so then vs now and the scorecard fill in without `CRON_SECRET`.
- **Unattended:** once deployed with `CRON_SECRET` set, Vercel Cron calls `GET /api/scout/tick` every 10 minutes (`vercel.json`; Hobby plans allow only daily crons). Before the scans it re-reads followed new pools (up to 30, first seen within 48 hours) with one batched `/onchain/networks/solana/pools/multi` call and stores then vs now. It advances the log for both modes and returns counts only; it never posts to the Board. Nothing else runs on a schedule: Board posts come only from a CLI scout someone starts with `--post`.
- It has never posted to the production Board. Against https://anonl.fun on 2026-12-07 a `--once --no-state` dry run got 6 `live` rows and sent nothing. [Docs and transcript](AGENT_SCOUT.md)

## Token dossier (`/token <mint>`)

On `main` and on anonl.fun (2026-12-07: `anonl_token_dossier` for WIF returned `live` with holders and traders `ok`).

Each `/scan` row has an **Inspect** button that opens a dossier for that row's token. You can also type `/token <mint>` (or `/dossier`), or ask "tell me about <mint>". The mint must be 32 to 44 base58 characters; anything else is rejected before any CoinGecko call.

The dossier card shows the token's top pool with USD price candles (15-minute candles over 24h for pools under a day old, hourly over 48h otherwise), price, liquidity, 24h volume, FDV and pool age. FDV is the queried token's own, whichever side of the pair it is on (checked live against several USDC and wSOL pools). The pool's 24h change is shown only when the token is the pool's base token, because CoinGecko reports that change for the base side. It also shows mint and freeze authority, holder count, top-10 share, https links from token info under "Links supplied by the token deployer · unverified", the last eight trades across all pools, and the scanner's six red flags by name with "N of 6 flags" (same rules, same code). The flags carry "App-computed — not a CoinGecko field." and the card carries "Data by CoinGecko API". A swap button appears only for live data on a mint the verified Blink path already supports (WIF, BONK, JUP), and never when CoinGecko flags the token as a honeypot. Names, symbols, links and handles are deployer-chosen: they are stripped of control and bidi characters, and the JSON lists them under `untrustedText`.

**Holders and traders.** The dossier adds a "Holders and traders" section from three CoinGecko onchain endpoints (Analyst plan and above, beta, cached 60 seconds by CoinGecko): `/onchain/networks/solana/tokens/{address}/top_holders?holders=10&include_pnl_details=true` (rank, address, share of total supply, USD value and CoinGecko's own `label`, such as "LP"), `/onchain/networks/solana/tokens/{address}/top_traders?traders=10&include_address_label=true` (CoinGecko's order, highest realized PnL first, with CoinGecko's `realized_pnl_usd`, `unrealized_pnl_usd` and buy/sell counts) and `/onchain/networks/solana/tokens/{address}/holders_chart?days=7` (holder count over up to seven days, thinned to 48 points). CoinGecko fields are shown as given. Addresses are shortened text with no links; full addresses are in the `anonl_token_dossier` JSON. The only labels shown are CoinGecko's, quoted as "CoinGecko label: …", and the JSON lists them under `untrustedText`. One figure is derived and carries "App-computed — not a CoinGecko field.": the holder count change over the span the chart points actually cover ("Holders +12.40% over the last 7h 11m of CoinGecko's holders chart"). The section has no trader statistics of our own. These calls start only when token info or pools returned real data, and they run beside the candle call, so a dossier is no slower and a not-found or sample result spends nothing on them. They share the dossier's cache, 429 breaker and new-mint budget; a failure is remembered for 60 seconds, as long as a success. Each part has a status in `holdersTraders.status` (`holders`, `topTraders`, `holdersChart`): `ok`; `unavailable` (failed this time: "… unavailable right now", listed in `missing`, `partial: true`); `not_covered` (CoinGecko answers 404 for top traders of stablecoins, wrapped native tokens and tokens created before 2023-09-01: a neutral note, not partial); or `not_on_plan` (the server's CoinGecko plan refused the endpoint with 401/403: "not available on this server", not partial, and not retried for any mint for an hour). The saved sample has no holders section.

CoinGecko calls, per mint: `/onchain/networks/solana/tokens/{address}/info`, `/onchain/networks/solana/tokens/{address}/pools` (the top pool is the first in CoinGecko's order whose stated liquidity is backed by trading: a pool stating over $10M reserve with 24h volume under 1% of it is skipped; the card says how many were skipped, marked app-computed), `/onchain/networks/solana/pools/{pool}/ohlcv/{minute|hour}` with `currency=usd&token=<mint>`, `/onchain/networks/solana/tokens/{address}/trades?per_page=8`, and the three holders and traders calls above, so a full dossier is up to seven CoinGecko calls per new mint. Token info, pools and candles are cached for 60 seconds, trades for 15 seconds, and a failed call is not retried for 30 seconds. If candles or trades fail, that section reads "unavailable", the badge reads "Partly live", the JSON sets `partial: true` beside the `missing` list, and nothing is filled in. After a real CoinGecko 429, uncached dossier lookups for every mint pause for 30 seconds; lookups refused during that pause do not extend it. A mint whose token info and pools are already cached is always served from the cache. New (uncached) mints are budgeted per server instance: at most 60 a minute in total and 15 a minute per caller (the chat and MCP routes' per-IP key). Over budget, the reply is a short "Too many new token lookups right now. Try again in N seconds" with no card and no sample. Dossier entries use their own bounded cache (520 entries: seven calls per mint for a full minute of the budget), so they never evict scan, chart or RWA data.

If CoinGecko has neither token info nor a pool for the mint (404 on both, or one 404 and the other empty; a typo, a wallet address, or a token it has not indexed), the reply says "CoinGecko has no token data for this mint", with no card, no flags and no sample.

**Without a server CoinGecko key, or when token info and pools both fail, only the WIF mint gets a saved sample:** a real WIF capture from 2026-12-05 17:22 UTC, titled "saved sample (WIF)" and tagged `dataFreshness: "saved_sample"`. It never offers a swap. Any other mint is not looked up: chat says "<mint> was not looked up: live CoinGecko data is unavailable, so nothing is shown for this mint" with no figures and an **Open the saved WIF sample instead** button that sends `/token <WIF mint>` for the labelled sample (a different token), and `anonl_token_dossier` returns `found: false`, `reason: "live_unavailable"` and `sampleMint`. The not-found reply above only appears on a server with a key.

Agents call the MCP tool `anonl_token_dossier`. It returns the card data as JSON plus `freshness`, `attribution` and `disclaimer`, and it counts against the same per-client `tools/call` limit as the other tools:

```bash
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"anonl_token_dossier","arguments":{"mint":"EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"}}}' \
  | python3 -c 'import json,sys; d=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); print(d["title"], d["freshness"], len(d["candles"]), "candles", len(d["flags"]), "of 6 flags")'
```

On a keyless server this prints `Token dossier · saved sample (WIF) saved_sample 48 candles 0 of 6 flags`: the saved WIF capture, not a live look. For any other mint, a keyless server returns `found: false` with `reason: "live_unavailable"` and no figures. The JSON's `holdersTraders` is `null`, so the sample shows no holders and traders section. A malformed mint returns a JSON-RPC `Invalid params` error.

[Dossier loader](../src/lib/coingecko/token-dossier.ts) · [Card](../src/components/cards/TokenDossierCard.tsx) · [Tests](../src/lib/coingecko/token-dossier.test.ts)

## Find a token by name (`/token <name>`)

**Names are not unique; the mint is the identity.** Anyone can launch a token called "Bonk" with the ticker BONK, so a name never opens a dossier. `/token moodeng`, "what about moodeng", and whole-message asks about one token the app does not already know ("is moodeng safe", "who holds popcat", "popcat holders", "moodeng price", "chart moodeng", "tell me about fartcoin") all answer with a **Name search** card: up to five candidate tokens by mint, each with its deepest pool in CoinGecko's results, liquidity, 24h volume, pool age, a "Listed on CoinGecko" badge when CoinGecko links the token to a coin page, and an **Inspect** button that opens the dossier for that exact mint. Fact asks add one sentence: Inspect shows that mint's top holders, top traders and onchain flags; it gives no verdict. Safety asks also keep "Not investment advice." Catalog tickers (SOL, USDC, BONK, JUP, WIF), mints, tracked RWA assets and major coins of other chains (PEPE, DOGE, SHIB, …) keep their earlier answers.

One CoinGecko call per search: `GET /onchain/search/pools?query=<name>&network=solana&include=base_token,quote_token`, cached for 30 seconds and sharing the dossier's rate budget and 429 breaker. The order is app-computed and stated on the card (`rankingRule`): tokens whose only pools state over $10M liquidity with under 1% of it traded in 24h go last and are marked; before them, CoinGecko-listed tokens first, and among those an exact ticker or name match (letters and digits only, any case) before partial matches; then the rest; within each group, deepest counted pool first. Order is not a recommendation. Keyless, nothing is searched and no candidates are shown: the reply says "Live token search is unavailable" and offers the labelled saved WIF sample.

Agents pass `query` instead of `mint` to `anonl_token_dossier`. It never returns a dossier for a query, only `found: false`, `reason: "choose_mint"` and `candidates[]`:

```bash
curl -fsS "$B/api/mcp" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"anonl_token_dossier","arguments":{"query":"bonk"}}}'
```

From a local server with a CoinGecko key on 2026-12-08 06:11 UTC (the tool's JSON text, trimmed to a few fields per candidate):

```json
{
  "found": false,
  "reason": "choose_mint",
  "query": "bonk",
  "totalCandidates": 5,
  "freshness": "live",
  "candidates": [
    { "mint": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "symbol": "Bonk", "name": "Bonk", "coingeckoCoinId": "bonk", "liquidityUsd": 187908.29, "sameTickerCount": 2 },
    { "mint": "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo", "symbol": "BERN", "name": "BonkEarn", "coingeckoCoinId": "bonkearn", "liquidityUsd": 239650.04, "sameTickerCount": 1 },
    { "mint": "CDBdbNqmrLu1PcgjrFG52yxg71QnFhBZcUE6PSFdbonk", "symbol": "LetsBONK", "name": "Let's BONK", "coingeckoCoinId": "lets-bonk", "liquidityUsd": 82723.11, "sameTickerCount": 1 },
    { "mint": "hqYtLoxviwGENvogcJ5324YTbYqW5H9LHtmQu5Jbonk", "symbol": "BONKAI", "name": "BonkAI", "coingeckoCoinId": "let-s-bonk-ai", "liquidityUsd": 34337.78, "sameTickerCount": 1 },
    { "mint": "BonkUg9t46HnxF4erZzmnB4Ae6oEcDS4V66zqUoUhwWY", "symbol": "Bonk", "name": "Bonk", "coingeckoCoinId": null, "liquidityUsd": 1733604.22, "sameTickerCount": 2 }
  ]
}
```

Two tokens share the ticker Bonk. The CoinGecko-listed exact match (`DezXAZ…`, coin id `bonk`) is first even though BonkEarn's pool in these results is deeper; the unlisted "Bonk" copy with $1.7M stated liquidity is last. To read one, call the tool again with `"mint": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"`. The response also carries `identityNote`, `rankingRule`, `untrustedText` (names, tickers and pool names are deployer-chosen text), `attribution` ("Data by CoinGecko API") and `disclaimer` ("App-computed — not a CoinGecko field.").

[Search loader](../src/lib/coingecko/token-search.ts) · [Card](../src/components/cards/TokenSearchCard.tsx) · [Tests](../src/lib/coingecko/token-search.test.ts)
