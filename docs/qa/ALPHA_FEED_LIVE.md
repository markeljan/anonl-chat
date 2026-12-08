# Alpha Feed Live & Keyless Truth Audit

Audited against live CoinGecko Pro (`https://pro-api.coingecko.com/api/v3` via `COINGECKO_API_KEY` on `PORT=4171 --no-env-file`) and keyless mode (`COINGECKO_API_KEY=` on `PORT=4172 --no-env-file`) from `origin/main` (`9f7e2f2`).

## Scope & Surfaces Checked

1. **`GET /api/alpha/feed`** ([`src/app/api/alpha/feed/route.ts`](../../src/app/api/alpha/feed/route.ts) → [`src/lib/alpha/news-feed.ts`](../../src/lib/alpha/news-feed.ts)) — unified JSON feed combining CoinGecko news, CoinGecko trending, CoinGecko 24h top gainers, app digest (`x_alpha`), and x4o2 pulses (`fomo`, `pump`, `stonkfun`, falling back to `saved_sample` fillers when upstream x4o2 returns 404).
2. **Chat `/alpha`, `/alpha CRCL Solana`, and `/news`** ([`src/lib/ai/data-sources.ts`](../../src/lib/ai/data-sources.ts) `fetchAlphaNews`, [`src/lib/ai/desk-lines.ts`](../../src/lib/ai/desk-lines.ts) `alphaDeskLine`, and [`src/components/cards/NewsTweetCard.tsx`](../../src/components/cards/NewsTweetCard.tsx)) — `NewsTweetCard` UI and deterministic desk prose.
3. **First-screen strip** (`GET /`): confirmed `ScoutTeaserStrip` ([`src/components/cards/ScoutTeaserStrip.tsx`](../../src/components/cards/ScoutTeaserStrip.tsx)) reads from the stored Scout log or saved sample (`loadScoutTeaser`); it does **not** call `/api/alpha/feed` or hit CoinGecko on page load.
4. **MCP tool on `/api/mcp`**: `tools/list` exposes `anonl_read_board` ([`src/lib/agents/mcp.ts`](../../src/lib/agents/mcp.ts)), which returns `{ feed, pulse, dataFreshness, asOf, freshnessBreakdown, attribution, computedDisclaimer, disclaimer, ... }` using `loadUnifiedAlphaFeed()`.

## Key Findings & Fixes

1. **Repeated-title summaries & raw coin IDs on `coingecko_news`:** CoinGecko Pro `GET /news` omits `description` and `content`. Previously, items with empty `related_coin_ids` fell back to `<source_name> (news) — <title>` (repeating the headline verbatim), items with `author: "news"` emitted `"news"`, and known IDs such as `avalanche-2` / `circle-internet-group` printed raw slugs. Fixed `parseNews` to build factual metadata summaries (`"<Source> · by <Author> · Related: <Coin Name> · Headline and link only from CoinGecko."`), omit redundant generic `"news"` author on named outlets, and map coin IDs through [`src/lib/alpha/coin-names.ts`](../../src/lib/alpha/coin-names.ts) plus names from the same trending/gainers fetch batch (0 extra calls).
2. **Dishonest constant `45` conviction score on plain news:** Previously `parseNews` called `convictionFromChange(null, null)` which returned a constant `45` for every news article, even though plain news has no price or rank input. Showing a constant `45/100` alongside `"App-computed"` implied signal where none existed; plain news items now omit `convictionScore` (and `NewsTweetCard` hides the score pill and `"App-computed — not a CoinGecko field."` box when no score exists, while keeping `"App-computed — not a CoinGecko field."` wherever a derived score is shown).
3. **Untrue trending/gainer wording & raw precision:** `parseTrending` previously wrote `"around rank <market_cap_rank>"` (confusing market-cap rank with trending position) and unrounded 16-digit floats; `parseGainers` claimed every coin #1–#5 `"leads the CoinGecko 24h gainer list"` and referenced `"score below"`. Fixed to state exact trending position `#1..#5`, market cap rank `#N`, and rounded `(24h)` percentage change; `NewsTweetCard` labels these `(24h)` rather than `since post`.
4. **Chat `/alpha` and `/news` prop fabrication & missing article link:** Previously `fetchAlphaNews` picked `feed.items[0]` (`x_alpha` synthesis) for both `/alpha` and `/news`, forced `symbol: "CRCL"` / `"SOL"`, injected `priceDeltaSincePostPct: 4.2` when null, injected `convictionScore: 82`, dropped `url`, and in fallback stamped `new Date().toISOString()` on saved samples. Fixed to route `/news` to live/saved `coingecko_news` and `/alpha` to live/saved market items (`coingecko_trending`) or explicitly requested coin matches, forward `top.url` safely via `attachSourceUrl` / `extractSourceUrl` (`Read article` for live news articles, `View coin page` for CoinGecko coins, omitted on saved samples and bare CoinGecko homepages), preserve real timestamps, never invent symbols/deltas/scores, and display `FreshnessBadge` (`LIVE` vs `SAVED SAMPLE · NOT LIVE`) in the card header.
5. **Digest title, truncation & attribution:** `synthesizeNarrative` previously claimed `"News and X synthesis"` (no X/Twitter source exists in the feed), omitted CoinGecko attribution, and clipped long live headlines past 400 characters mid-word. Renamed to `"CoinGecko feed digest"`, capped headline snippets at 68 chars so the app-computed note is never clipped, averaged only scored market items, and attributed CoinGecko (`"Data by CoinGecko API (https://www.coingecko.com)"`).
6. **Keyless determinism:** Without `COINGECKO_API_KEY`, `news-feed.ts` previously attempted unauthenticated calls to `api.coingecko.com`. It now returns `savedUnifiedAlphaFeed("2026-12-04T15:00:00.000Z")` immediately (`0` network calls, `dataFreshness: "saved_sample"`), and `sample:cg-news:circle` removes raw `circle-internet-group`, its fake `62` score, and its CoinGecko homepage link.

---

## Before & After Item Comparison (Keyed `PORT=4171`)

All live CoinGecko requests were run on `2026-12-08` (around `18:13–18:20 UTC`). `GET /api/alpha/feed` and MCP `anonl_read_board` share the exact same `feed.items[]` array; MCP `anonl_read_board` additionally surfaces top-level `dataFreshness: "partly_saved"`, `freshnessBreakdown: { liveSources: ["x_alpha", "coingecko_trending", "coingecko_news"], sampleSources: ["fomo", "pump", "stonkfun"] }`, `attribution.label: "Data by CoinGecko API"`, `computedDisclaimer: "App-computed — not a CoinGecko field."`, and six room `pulse[]` lines.

### 1. CoinGecko News (`coingecko_news` — first 3 live items)

| # | Field | Before | After |
| --- | --- | --- | --- |
| 1 | **Title** | `THE BLOCK: Solana-based prediction markets platform Proto raises $5 million to offer up to 10x leverage` | `THE BLOCK: Solana-based prediction markets platform Proto raises $5 million to offer up to 10x leverage` |
| | **Summary** | `Tree News (news) — solana` | `Tree News · by theblock · Related: Solana · Headline and link only from CoinGecko.` |
| | **Handle** | `theblock` | `theblock` |
| | **Time shown** | `2026-12-08T18:08:25.000Z` (`2026-12-08 18:08 UTC`) | `2026-12-08T18:08:25.000Z` (`2026-12-08 18:08 UTC`) |
| | **Link** | `https://www.theblock.co/news/deals/...` *(not shown on chat card)* | `https://www.theblock.co/news/deals/...` (`Read article` button on chat card) |
| | **Freshness** | Feed: `partly_saved` (`coingecko_news` live); Card: none | Feed: `partly_saved` (`coingecko_news` live); Card: `LIVE` badge |
| | **Credit / Score** | `Powered by CoinGecko API (https://www.coingecko.com). Conviction score: App-computed — not a CoinGecko field` · Score `45` (constant) | `Data by CoinGecko API (https://www.coingecko.com)` · No score (`undefined`), no `App-computed` banner |
| 2 | **Title** | `BLOOMBERG LAW: Blockchain Group's Chief Sees Long Odds for Crypto Legislation` | `BLOOMBERG LAW: Blockchain Group's Chief Sees Long Odds for Crypto Legislation` |
| | **Summary** | `Tree News (news) — BLOOMBERG LAW: Blockchain Group's Chief Sees Long Odds for Crypto Legislation` *(repeats title)* | `Tree News · Headline and link only from CoinGecko.` |
| | **Handle** | `news` | `Tree News` |
| | **Time shown** | `2026-12-08T18:07:43.000Z` | `2026-12-08T18:07:43.000Z` |
| | **Link** | `https://news.bloomberglaw.com/...` | `https://news.bloomberglaw.com/...` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + Conviction score `45` | `partly_saved` / `Data by CoinGecko API (https://www.coingecko.com)` / No score |
| 3 | **Title** | `Applied Aerospace & Defense (AADX) Stock: Rise as New COO Appointment Fuels Growth Ambitions` | `Applied Aerospace & Defense (AADX) Stock: Rise as New COO Appointment Fuels Growth Ambitions` |
| | **Summary** | `Blockonomi (news) — Applied Aerospace & Defense (AADX) Stock: Rise as New COO Appointment Fuels Growth Ambitions` *(repeats title)* | `Blockonomi · by Yasmin Werner · Headline and link only from CoinGecko.` |
| | **Handle** | `Yasmin Werner` | `Yasmin Werner` |
| | **Time shown** | `2026-12-08T18:05:47.000Z` | `2026-12-08T18:05:47.000Z` |
| | **Link** | `https://blockonomi.com/...` | `https://blockonomi.com/...` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + Conviction score `45` | `partly_saved` / `Data by CoinGecko API (https://www.coingecko.com)` / No score |

*(Items #4 `avalanche-2` and #5 `zcash` also now format as `Related: Avalanche` and `Related: Zcash` instead of raw IDs.)*

### 2. CoinGecko Trending (`cg-trending:*` — first 3 live items)

| # | Field | Before | After |
| --- | --- | --- | --- |
| 1 | **Title** | `Official Trump is trending` | `Official Trump is trending` |
| | **Summary** | `Official Trump (TRUMP) is on the CoinGecko trending board around rank 131.` | `Official Trump (TRUMP) is #1 on CoinGecko trending, market cap rank #131, +1.85% (24h).` |
| | **Handle** | *(none on feed item; `@anonl_alpha` on card fallback)* | *(none on feed item; `CoinGecko` on card)* |
| | **Time shown** | Request `generatedAt` (`2026-12-08T18:13:59.873Z`) | Request `generatedAt` (`2026-12-08T18:20:56.957Z`) |
| | **Link** | `https://www.coingecko.com/en/coins/official-trump` | `https://www.coingecko.com/en/coins/official-trump` (`View coin page` on card) |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · Delta `2.9000991894543637`, Score `54` | `partly_saved` (`LIVE` on card) / `Data by CoinGecko API` + `App-computed — not a CoinGecko field.` · `+1.85% (24h)`, Score `61` |
| 2 | **Title** | `Bitcoin is trending` | `Bitcoin is trending` |
| | **Summary** | `Bitcoin (BTC) is on the CoinGecko trending board around rank 1.` | `Bitcoin (BTC) is #2 on CoinGecko trending, market cap rank #1, -0.74% (24h).` |
| | **Handle / Time / Link** | — / `generatedAt` / `.../coins/bitcoin` | — / `generatedAt` / `.../coins/bitcoin` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · `-0.703124...`, Score `56` | `partly_saved` / `Data by CoinGecko API` + `App-computed` · `-0.74`, Score `56` |
| 3 | **Title** | `ZetaChain is trending` | `ZetaChain is trending` |
| | **Summary** | `ZetaChain (ZETA) is on the CoinGecko trending board around rank 221.` | `ZetaChain (ZETA) is #3 on CoinGecko trending, market cap rank #222, +10.93% (24h).` |
| | **Handle / Time / Link** | — / `generatedAt` / `.../coins/zetachain` | — / `generatedAt` / `.../coins/zetachain` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · `17.501912...`, Score `76` | `partly_saved` / `Data by CoinGecko API` + `App-computed` · `+10.93`, Score `72` |

### 3. CoinGecko 24h Top Gainers (`cg-gainer:*` — first 3 live items)

| # | Field | Before | After |
| --- | --- | --- | --- |
| 1 | **Title** | `OpenEden is a top gainer` | `OpenEden is #1 among 24h top gainers` |
| | **Summary** | `OpenEden leads the CoinGecko 24h gainer list with a 131.48% change. The follow-through score below is computed in AnOnL.` | `OpenEden (EDEN) is #1 on CoinGecko 24h top gainers (+125.30% in 24h), market cap rank #468.` |
| | **Handle / Time / Link** | — / `generatedAt` / `.../coins/openeden` | — / `generatedAt` / `.../coins/openeden` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · `131.479...`, Score `100` | `partly_saved` / `Data by CoinGecko API` + `App-computed` · `125.3`, Score `100` |
| 2 | **Title** | `Portal is a top gainer` | `Portal is #2 among 24h top gainers` |
| | **Summary** | `Portal leads the CoinGecko 24h gainer list with a 79.86% change. The follow-through score below is computed in AnOnL.` *(false "leads")* | `Portal (PORTAL) is #2 on CoinGecko 24h top gainers (+75.83% in 24h), market cap rank #836.` |
| | **Handle / Time / Link** | — / `generatedAt` / `.../coins/portal-2` | — / `generatedAt` / `.../coins/portal-2` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · `79.863...`, Score `100` | `partly_saved` / `Data by CoinGecko API` + `App-computed` · `75.83`, Score `100` |
| 3 | **Title** | `Intuition is a top gainer` | `Intuition is #3 among 24h top gainers` |
| | **Summary** | `Intuition leads the CoinGecko 24h gainer list with a 60.99% change. The follow-through score below is computed in AnOnL.` *(false "leads")* | `Intuition (TRUST) is #3 on CoinGecko 24h top gainers (+62.48% in 24h), market cap rank #905.` |
| | **Handle / Time / Link** | — / `generatedAt` / `.../coins/intuition` | — / `generatedAt` / `.../coins/intuition` |
| | **Freshness / Credit / Score** | `partly_saved` / CoinGecko + `App-computed` · `60.988...`, Score `100` | `partly_saved` / `Data by CoinGecko API` + `App-computed` · `62.48`, Score `100` |

### 4. App Digest (`x_alpha`) & x4o2 Pulses (`fomo`, `pump`, `stonkfun`)

Upstream `fomo.x4o2.com/api/pulse`, `pump.x4o2.com/api/pulse`, and `stonkfun.x4o2.com/api/pulse` all returned HTTP `404`, so all three pulses appeared as `sample:*` fillers.

| Source | Field | Before | After |
| --- | --- | --- | --- |
| **`x_alpha` (live digest)** | Title / Summary | `News and X synthesis` / `anon#3133 stitched <full headlines>. The sentiment on this line is computed in AnOnL from those headlines.` | `CoinGecko feed digest` / `anon#3133 digest of live CoinGecko items: <clipped 68-char headlines>. Score averages AnOnL's app-computed scores across 10 market items — not headline sentiment, not a CoinGecko field.` |
| | Handle / Time / Link | `anon#3133` / `generatedAt` / none | `anon#3133` / `generatedAt` / none |
| | Freshness / Credit | `partly_saved` / `AnOnL news/X synthesis...` *(no CoinGecko credit)* | `partly_saved` / `Data by CoinGecko API (https://www.coingecko.com). Conviction score: App-computed — not a CoinGecko field.` |
| **`fomo` (saved filler)** | Title / Summary | `Saved sample: FOMO whale tape` / `Saved sample of the fomo.x4o2.com leader tape...` | Unchanged (`Saved sample: FOMO whale tape`) |
| | Time / Link / Credit | `2026-12-04T15:00:00.000Z` / `https://fomo.x4o2.com/` / `x4o2 FOMO pulse...` + `App-computed` | Same (`App-computed — not a CoinGecko field.` with period) |
| **`pump` (saved filler)** | Title / Summary | `Saved sample: Pump migration` / `Saved sample of a pump.x4o2.com migration...` | Unchanged (`Saved sample: Pump migration`) |
| | Time / Link / Credit | `2026-12-04T15:00:00.000Z` / `https://pump.x4o2.com/` / `x4o2 Pump pulse...` + `App-computed` | Same (`App-computed — not a CoinGecko field.` with period) |
| **`stonkfun` (saved filler)** | Title / Summary | `Saved sample: StonkFun launch` / `Saved sample of a stonkfun.x4o2.com launch...` | Unchanged (`Saved sample: StonkFun launch`) |
| | Time / Link / Credit | `2026-12-04T15:00:00.000Z` / `https://stonkfun.x4o2.com/` / `x4o2 StonkFun pulse...` + `App-computed` | Same (`App-computed — not a CoinGecko field.` with period) |

### 5. Chat Surfaces (`/alpha`, `/alpha CRCL Solana`, `/news` → `NewsTweetCard`)

| Surface & Mode | Before | After |
| --- | --- | --- |
| **Keyed `/news`** | Returned `x_alpha` (`News and X synthesis`), `handle: anon#3133`, forced `$SOL`, fabricated `+4.20% since post`, `Conviction 67/100`, no `LIVE` badge, no article link, footer `Market deltas by CoinGecko API` | Returns live #1 `coingecko_news` (`THE BLOCK: ...`), `handle: theblock`, real `2026-12-08 18:08 UTC`, `LIVE` badge, `Solana` chip, `Read article` link to `theblock.co`, **no** score/delta/`App-computed`, `Data by CoinGecko API` |
| **Keyed `/alpha` & `/alpha CRCL Solana`** | Returned `x_alpha`, forced `$SOL`/`$CRCL`, fabricated `+4.20% since post`, raw `#official-trump`, no freshness badge, no coin link | Returns live #1 `coingecko_trending` (`Official Trump is trending`), `CoinGecko · 2026-12-08 18:20 UTC`, `LIVE` badge, `$TRUMP`, `Official Trump` chip, `+1.85% (24h)`, `Conviction 61/100`, `View coin page` link, `App-computed — not a CoinGecko field.`, `Data by CoinGecko API` |
| **Keyless `/alpha` (`PORT=4172`)** | Attempted public `api.coingecko.com` fetches; when sample hit, showed `sample:cg-news:circle` with `circle-internet-group` and `Conviction 62` or fallback `date=now` | **0 network calls**; returns `sample:cg-trending:solana` (`SAVED SAMPLE · NOT LIVE`, `CoinGecko · 2026-12-04 15:00 UTC`, `$SOL`, `Mint So1111…1112`, `Solana`, `Conviction 58/100`, `App-computed — not a CoinGecko field.`, `Data by CoinGecko API · Saved sample`, no external article button) |
| **Keyless `/news` (`PORT=4172`)** | Same `x_alpha` or `sample:cg-news:circle` with raw `circle-internet-group`, `Conviction 62/100`, homepage `url` | Returns `sample:cg-news:circle` (`SAVED SAMPLE · NOT LIVE`, `2026-12-04 15:00 UTC`, `$CRCL`, `Circle`, no conviction score, no fake delta, no `Read article` link, `Data by CoinGecko API · Saved sample`) |

---

## CoinGecko Call Counts

- **Per page load (`/`):** `0` before → `0` after (first-screen strip reads `ScoutTeaserStrip` from stored log / sample).
- **Per `NewsTweetCard` render / user interaction:** `0` before → `0` after.
- **Per cold `GET /api/alpha/feed` or MCP `anonl_read_board` round (`45s` TTL cache):**
  - Keyed: `3` before → `3` after (`/news`, `/search/trending`, `/coins/top_gainers_losers?vs_currency=usd&duration=24h`).
  - Keyless: `3` unauthenticated `api.coingecko.com` attempts before → **`0` after** (immediate `saved_sample`).
- **Per chat `/alpha` or `/news` reply:** `3` cold / `0` warm (`+1` extra `/search/trending` fallback when `origin` omitted) → **`3` cold / `0` warm** (shares the 45s `loadUnifiedAlphaFeed` cache; redundant `fetchCoinGeckoPro("/search/trending")` removed).
- **Total CoinGecko API calls made across this entire task (budget: 60):** **15 exact** (`3` planning raw endpoint probe + `3` keyed before-fix baseline burst on port 4171 + `3` initial keyed after-fix probe on port 4171 + `3` initial keyed browser capture burst + `3` refreshed keyed probe + stitched browser capture burst on port 4171). Keyless runs on port 4172 made **0** calls.

---

## Visual Verification (6 Captures, 1440×900 & 390×844)

All 6 PNGs were captured from the real Chrome-rendered app on ports 4171 (keyed) and 4172 (keyless) and visually inspected: zero `pageerror`, zero horizontal overflow (`scrollWidth <= innerWidth`), zero clipped buttons/badges, and `≥ 40 px` tap targets on every link and action button.

| Capture | Viewport & Mode | Link |
| --- | --- | --- |
| Live `/news` card (The Block / Solana, `LIVE`, `Read article`, no score) | 1440×900 keyed | [`news-keyed-1440.png`](alpha-feed-live/news-keyed-1440.png) |
| Live `/news` card (full card + footer stitched, 0 overflow) | 390×844 keyed | [`news-keyed-390.png`](alpha-feed-live/news-keyed-390.png) |
| Live `/alpha` card (Official Trump trending, `+1.85% (24h)`, `Conviction 61/100`, `View coin page`) | 1440×900 keyed | [`alpha-keyed-1440.png`](alpha-feed-live/alpha-keyed-1440.png) |
| Live `/alpha` card (full card + `App-computed` + footer stitched, 0 overflow) | 390×844 keyed | [`alpha-keyed-390.png`](alpha-feed-live/alpha-keyed-390.png) |
| Keyless `/alpha` card (`SAVED SAMPLE · NOT LIVE`, `2026-12-04 15:00 UTC`, `$SOL`, `Conviction 58/100`) | 1440×900 keyless | [`alpha-keyless-1440.png`](alpha-feed-live/alpha-keyless-1440.png) |
| Keyless `/news` card (`SAVED SAMPLE · NOT LIVE`, `2026-12-04 15:00 UTC`, `Circle`, no score/article link) | 390×844 keyless | [`news-keyless-390.png`](alpha-feed-live/news-keyless-390.png) |

---

## What Was Not Checked

- **Live HTTP 200 x4o2 pulse payloads:** `fomo.x4o2.com/api/pulse`, `pump.x4o2.com/api/pulse`, and `stonkfun.x4o2.com/api/pulse` all returned HTTP `404` during live probing, so live non-sample x4o2 items were not observed in production responses (the `convictionScore` omission when change is absent is covered by unit tests in [`src/lib/alpha/news-feed.test.ts`](../../src/lib/alpha/news-feed.test.ts)).
- **AI Gateway model-generated prose path:** `/alpha` and `/news` slash commands take the deterministic path in [`src/app/api/chat/route.ts`](../../src/app/api/chat/route.ts); unslashed free-text gateway prose with live `AI_GATEWAY_API_KEY` credentials was not exercised.
- **Secondary non-owned feed route & static room card:** `GET /api/feeds/unified` ([`src/lib/coingecko/client.ts`](../../src/lib/coingecko/client.ts)) and the static `#whale-tape` room seed (`alpha-crcl-whale-01` in [`src/components/AnOnLApp.tsx`](../../src/components/AnOnLApp.tsx)) sit outside this lane's owned files and were not modified.
- **WebKit/Safari and Postgres:** Browser checks ran in headless Chromium; `DATABASE_URL` was unset so the 10 Postgres-only tests in `bun test` were skipped.
