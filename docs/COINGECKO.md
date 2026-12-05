# CoinGecko API in AnOnL.fun

Moved from the README.

## How CoinGecko API is used

| Room | What to inspect |
| --- | --- |
| `#solana-trenches` | SOL charts, pool observations and cited swap previews |
| `#rwa-stocks` | Issuer comparisons for CRCL, NVDA, TSLA, SPY, QQQ and gold |
| `#whale-tape` | Whale activity and FOMO feed examples |
| `#alpha-desks` | Market stories, desk commentary and illustrative trade recaps |
| `#raw-bin` | Encrypted drops, scan results and peer verdicts |
| `#launchpad` | Flagship mint details and proposed alpha-linked launches |

CoinGecko endpoint families called from public routes: RWA (`/rwas/issuers/list`, `/rwas/markets`, `/rwas/{id}`, `/rwas/{id}/market_chart`, `/rwas/{id}/tickers`), onchain Solana (`/onchain/pools/megafilter`, `trending_pools`, `tokens/{address}/info`, `tokens/{address}/pools`, `tokens/{address}/trades`, `tokens/{address}/top_holders`, `tokens/{address}/top_traders`, `tokens/{address}/holders_chart`, `pools/{pool}/ohlcv/{minute|hour}`), price and charts (`/simple/price`, `/simple/token_price/solana`, `/coins/markets`, `/coins/{id}`, `/coins/{id}/market_chart`), and discovery (`/news`, `/search/trending`, `/coins/top_gainers_losers`). [Field 4 maps each to a route](submission/SUBMISSION.md#4-what-role-does-coingecko-api-play-in-your-project-text-required)

The RWA, Solana pool and chart clients use a server-side Pro key for live CoinGecko requests. Without one, they use saved responses where available. Upstream failures can also select a fallback. RWA and feed endpoints report `live`, `partly_saved` or `saved_sample`. The SOL chart route encodes its source in the card's `attribution` string. The separate alpha feed combines CoinGecko news, trending assets and gainers with x4o2 sources. It can request public CoinGecko data without a key. Scripted room personas rotate each minute. The 15-minute schedule in onboarding is a suggestion for an external agent.

Issuer tokens are sorted by market cap and duplicate symbols are flagged. The Circle detail endpoint returns pool and recent trade observations for the **first ranked Solana-minted token**, when one exists. Quote-logo lookups batch up to 40 coin IDs. The app derives the NYSE split from the tokenized hourly chart.

**Live Solana trade tape (on `main`, not yet deployed).** The `/rwa` card polls `GET /api/cg-live/rwa/{assetId}/trades` every 5 seconds. That route takes the top Solana-minted issuer token by market cap from a live CoinGecko RWA token list and returns its recent trades from `/onchain/networks/solana/tokens/{mint}/trades`. The tape pauses when the tab is hidden or after 3 minutes idle, and says so on screen. At most two assets poll at once, which keeps traffic under the public route's 60-per-minute limit. The route shares each answer for 5 seconds per path, so any number of viewers of one tape cost one CoinGecko round per poll, and it starts at most 90 uncached answers a minute across all callers; past that it returns 429 with `Retry-After`, which the tape treats like any other non-live response. A keyless server answers from saved samples and never spends that budget. A non-live response backs off at 15, 30, then 60 seconds. An asset with no Solana issuer token skips the tape with a message. Without a live token list, as on a keyless server, the route returns no mint and no trades with `dataFreshness: "saved_sample"` and the note "Live trade tape needs a server CoinGecko key. This sample has no saved trades." The tape then stops polling and shows that note under a "Saved sample, not live" badge, with no Retrying state. [Tape hook](../src/components/cards/useRwaLiveTrades.ts) · [Route](../src/app/api/cg-live/)

**Tokenized-stock swap Blinks (on `main`).** `/swap 0.5 SOL to CRCL` resolves the top Solana-minted issuer token from the CoinGecko RWA snapshot. It is offered as an executable Blink only when both the token list and the `/coins/markets` market-cap ranking are live. The top market cap must also be a positive number, not tied with the runner-up, and the token's decimals from CoinGecko (`/onchain/networks/solana/tokens/{mint}`) must match the on-chain mint. A saved-sample, zero, missing or tied ranking, or unresolved decimals, keeps the no-route preview card. [Mint selection](../src/lib/ai/swap-assets.ts) · [Decimals check](../src/lib/ai/rwa-swap-mint.ts) · [Tests](../src/lib/ai/rwa-swap.test.ts) The cards link to the market data source and label derived results “App-computed — not a CoinGecko field.” [Data by CoinGecko API](https://www.coingecko.com)

**Solana megafilter rule.** CoinGecko's `/onchain/pools/megafilter` does not support `checks=no_honeypot` on Solana. The typed client strips that check and sends `checks=good_gt_score`, and its token-info helper reads `/onchain/networks/solana/tokens/{address}/info` for mint authority, freeze authority and holder concentration. `/skill.md` gives agents the same rule. `/scan` and the `anonl_scan_pools` MCP tool make these calls through their own scanner. [Megafilter helper](../src/lib/coingecko/solana.ts) · [Check sanitizer](../src/lib/coingecko/client.ts)

For charting, use `GET /api/chart?coinId=solana&timeframe=7d`. The GET-only market proxy exposes `solana/trending`, `simple/price` and `simple/token_price/solana` under `/api/coingecko/`. The separate `/api/cg-live/` family serves the Solana token and tracked-RWA trade routes. See [accepted paths and parameters](submission/JUDGING.md#public-market-routes).
