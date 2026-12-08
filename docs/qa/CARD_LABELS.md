# Card labels: freshness and CoinGecko credit on every chat card

Follow-up to [JUDGE_REHEARSAL_FINAL.md](JUDGE_REHEARSAL_FINAL.md), findings F6 and F7. Date: 2026-12-08. Sweep and screenshots ran on `main` at #122; the branch was then rebased onto #121, #123 and #120 (none touch the cards) and every gate was rerun there.

## Result

- **F7 fixed.** The `/chart` card now shows its freshness in the card header in both modes: a green **LIVE** badge on a keyed server, an amber **SAVED SAMPLE · NOT LIVE** badge keyless. The wording, colours and placement match the scan and dossier cards.
- **F6 fixed.** The swap card now shows a CoinGecko credit only when it carries CoinGecko data, and the credit says what it covers: **"Cited context: Data by CoinGecko API"**. A plain `/swap 0.5 SOL to USDC` holds no CoinGecko figure (the quote is Jupiter's and the fee split is app-computed), so the footer now reads **"No CoinGecko data on this card"** with the App-computed disclaimer. Before, it showed an unscoped "Data by CoinGecko API" next to "Live quote from Jupiter · not CoinGecko data".
- **Sweep fix: the illustrative `/recap` card** had the same defect as F6: an unscoped CoinGecko credit on fixed example figures (SOL at a saved Jupiter price). It now reads "No CoinGecko data on this card". A recap with a real transaction signature keeps its credit.
- I checked the other cards keyless and keyed at 1440 and 390 px and left them as they were. Their labels match their data and none is clipped.

## Sweep

Captured with [`scripts/qa/card-sweep.mjs`](../../scripts/qa/card-sweep.mjs) against `bun --no-env-file dev`: keyless with `COINGECKO_API_KEY=` and keyed with the real key, at 1440×900 and 390×844 (Chrome, mobile emulation at 390). For every card the script records three things: lines with a freshness word, each CoinGecko link with its href, and whether "App-computed — not a CoinGecko field." is present. It also flags any label cut by an overflow box or running past the card's edge. **Both widths gave identical labels and no clipping on any card**, so each row below covers 1440 and 390. Every CoinGecko link points to `https://www.coingecko.com`.

| Card | Keyless: freshness shown | Keyed: freshness shown | CoinGecko credit | App-computed | Verdict |
| --- | --- | --- | --- | --- | --- |
| Seeded first-screen swap | "Live quote from Jupiter · not CoinGecko data" (sample pill until the live quote lands) | Same | **After:** "Cited context: Data by CoinGecko API" (cites a CoinGecko-tagged pulse). Before: unscoped | Yes (fee split) | **Changed (F6)** |
| `/scan` | SAVED SAMPLE · NOT LIVE + capture time | LIVE | Yes | Yes | Correct, unchanged |
| Inspect (scan row 1) | Text reply "Not looked up: live CoinGecko data is unavailable", no figures | LIVE | Keyless: none (no figure). Keyed: yes | Keyed: yes | Correct, unchanged |
| `/token moodeng` | Text reply "Not searched: live CoinGecko data is unavailable", no figures | LIVE | Keyless: none. Keyed: yes | Keyed: yes | Correct, unchanged |
| `/token WIF` | SAVED SAMPLE · NOT LIVE (saved WIF capture) | PARTLY LIVE (top traders unavailable) | Yes | Yes | Correct, unchanged |
| `/scout` | SAVED SAMPLE · NOT LIVE + note | LIVE | Yes (2: log + scorecard) | Yes | Correct, unchanged |
| `/rwa CRCL` | "Saved sample, not live" + tape note | "Live Solana tape · top issuer mint" | Yes (2: card + tape) | Yes | Correct, unchanged |
| `/swap 0.5 SOL to USDC` | "Live quote from Jupiter · not CoinGecko data" (Jupiter needs no key) | Same | **After:** none, footer says "No CoinGecko data on this card". Before: unscoped credit | Yes (fee split) | **Changed (F6)** |
| `/chart SOL 7d` | **After:** SAVED SAMPLE · NOT LIVE badge + existing note. Before: note only | **After:** LIVE badge. Before: **nothing** | Yes | Yes | **Changed (F7)** |
| `/vault` | "Saved sample balances" (subtitle) | Same | None (no CoinGecko data) | None (no derived figure) | Correct, unchanged |
| `/recap` (illustrative) | "Illustrative sample" badge + note | Same | **After:** none, "No CoinGecko data on this card". Before: unscoped credit | Yes | **Changed (sweep)** |
| Raw Bin drop (`/bin`) | "Saved Solana orderflow sample", "Sample drop" | Same | None (no CoinGecko data) | Yes | Correct, unchanged |
| Launch (`/launch`) | "Sample launch · preview" | Same | Yes | Yes | Left (see below) |

The raw per-card JSON from the sweep is not committed. Rerun it with `node scripts/qa/card-sweep.mjs <base> <outdir> <label> [WxH]`.

## What changed and why

### Chart freshness (F7)

- **Where the freshness comes from.** `fetchChartCardProps` in [`data-sources.ts`](../../src/lib/ai/data-sources.ts) already marks each series in the `attribution` prop: `CHART_LIVE_ATTRIBUTION` for the live CoinGecko `market_chart` series and `CHART_SAMPLE_ATTRIBUTION` ("Saved sample, not live · …") for the recorded one. `/api/chart` (timeframe tabs) returns the same field. `ChartCardProps` in `src/contracts/cards.ts` has no freshness field and the contract is frozen, so I read the marker the server already sends rather than adding a field. This is how the other cards carry freshness through the existing schemas (see the header of [`sample-labels.ts`](../../src/lib/ai/sample-labels.ts)). No new CoinGecko call.
- **New `chartFreshness()`** in [`sample-labels.ts`](../../src/lib/ai/sample-labels.ts). It returns `"saved_sample"` for the sample marker, `"live"` only for an exact `CHART_LIVE_ATTRIBUTION`, and `null` for anything else. With `null` the card shows no badge rather than guess.
- **New `FreshnessBadge`** in [`CardChrome.tsx`](../../src/components/cards/CardChrome.tsx), with the same classes and wording as the scan and dossier pills. [`ChartCard.tsx`](../../src/components/cards/ChartCard.tsx) places it in the header next to the price. A timeframe switch takes `/api/chart`'s attribution, so the badge follows the series on screen. The existing amber sample note stays.

### Swap credit (F6)

- **What on the card is CoinGecko data.** The swap card shows its own quote and its own fee split. It never shows a CoinGecko figure for those. The quote comes from Jupiter, or from a saved sample priced from a Jupiter quote (`SOL_SAMPLE_USD` in `swap-assets.ts`). The fee split is app-computed. Only two things on it can be CoinGecko data:
  1. a cited contributor tagged `coingecko` (the seeded card cites the room's megafilter pulse), and
  2. an RWA leg's Solana mint, which `pickTopSolanaIssuerToken` picks from live CoinGecko RWA data.
- **`swapCoinGeckoCreditScope()`** in [`BlinkSwapCard.tsx`](../../src/components/cards/BlinkSwapCard.tsx) returns "Cited context", "RWA token mint", "Cited context and RWA token mint", or `null`.
  - With a scope, the footer reads "*scope*: Data by CoinGecko API ↗", linked to `https://www.coingecko.com`.
  - With `null`, the new `NoCoinGeckoFooter` reads "No CoinGecko data on this card" and keeps "App-computed — not a CoinGecko field." for the fee split.
- **Untouched:** the "SWAP PREVIEW / Swap details unavailable" RWA branch and the $ANONL no-liquidity card.
- `CoinGeckoAttributionFooter` takes an optional `scope`. Every other caller renders exactly as before.

### Illustrative recap (sweep)

- [`TradeRecapCard.tsx`](../../src/components/cards/TradeRecapCard.tsx): when `isIllustrativeTradeRecap` is true, the card uses `NoCoinGeckoFooter`. The figures are the fixed `ILLUSTRATIVE_RECAP_FIGURES`, so there is nothing from CoinGecko to credit. A recap with a real signature keeps `CoinGeckoAttributionFooter`.
- This change is in its own commit, so the owner can drop it if they prefer.

### Left alone

- **Launch card.** It shows a USD "Curve example" figure. Launchpad curve pricing uses paired markets whose attribution names CoinGecko (`/api/launchpad` `attribution.sourceLabel`). I did not trace the stored launch's market cap to its source, so I kept the credit rather than remove it on a guess. *(Updated later by #126 and #127: launch card, `/api/launchpad` and the launchpad drawer now read `"Saved 2026-12-05 quote price: Data by CoinGecko API"` — see [GATEWAY_GROUNDING.md](GATEWAY_GROUNDING.md#tokenlaunchcard-usd-figure) and [GATEWAY_LEFTOVERS.md](GATEWAY_LEFTOVERS.md#3-apilaunchpad-credit).)*
- **Vault.** It shows sample $ANONL balances and ciphertext only: no CoinGecko figure and no derived figure. It has no credit and no disclaimer, which is correct.

## Tests

- [`chart-card-ssr.test.ts`](../../src/components/cards/chart-card-ssr.test.ts), 3 new cases:
  - keyed (mocked live `market_chart` through the real `fetchChartCardProps`): green "Live" badge, no sample text, credit and disclaimer present;
  - keyless: amber "Saved sample · not live" badge plus the existing note;
  - unknown attribution: no badge.
- [`swap-card-credit-ssr.test.ts`](../../src/components/cards/swap-card-credit-ssr.test.ts), 5 new cases:
  - plain swap: no CoinGecko link, the note, and App-computed;
  - cited `coingecko` source: scoped, linked credit next to the Jupiter pill;
  - `alpha` and `tweet` citations: no credit;
  - saved-sample estimate: no credit;
  - RWA mint scope.
- [`sample-labels.test.ts`](../../src/lib/ai/sample-labels.test.ts), 1 new case: the illustrative recap has no CoinGecko link; a real recap keeps it.
- Browser QA in [`chat.mjs`](../../scripts/qa/chat.mjs), part of `bun run qa`:
  - The old swap and recap checks asserted a "Data by CoinGecko API" link on every swap and recap card. They now assert that the credit matches the data. The seeded card must show exactly "Cited context: Data by CoinGecko API", linked to coingecko.com.
  - `/swap Blink`, the news-cited Blink and the illustrative recap must show no CoinGecko link, the "No CoinGecko data on this card" note, and "App-computed — not a CoinGecko field.".
  - Every App-computed and href check stays. The only check that flips is the one that required a credit on cards with no CoinGecko data, which was the defect. I added one new check, on the news-cited Blink.
- No `qa:freetext` or `qa:grounding` case was touched.

## Screenshots

All PNG, under 400 KB, card only.

| | Before | After |
| --- | --- | --- |
| `/chart SOL 7d` keyed, 1440 | [before](card-labels/chart-keyed-1440-before.png) | [after](card-labels/chart-keyed-1440-after.png) |
| `/chart SOL 7d` keyed, 390 | [before](card-labels/chart-keyed-390-before.png) | [after](card-labels/chart-keyed-390-after.png) |
| `/chart SOL 7d` keyless | — | [1440](card-labels/chart-keyless-1440-after.png) · [390](card-labels/chart-keyless-390-after.png) |
| `/swap 0.5 SOL to USDC` keyed, 1440 | [before](card-labels/swap-keyed-1440-before.png) | [after](card-labels/swap-keyed-1440-after.png) |
| `/swap 0.5 SOL to USDC` keyed, 390 | [before](card-labels/swap-keyed-390-before.png) | [after](card-labels/swap-keyed-390-after.png) |
| Seeded swap card (cited CoinGecko context), 1440 | — | [after](card-labels/seeded-swap-keyed-1440-after.png) |
| `/recap`, 1440 | [before](card-labels/recap-1440-before.png) | [after](card-labels/recap-1440-after.png) |

## Not verified

- **Gateway (LLM) mode.** I swept the deterministic path only: there are no gateway credentials here. A model-written ChartCard spec that copied the catalog example's attribution verbatim would show "Live". That is the same trust the card already gave that string for its CoinGecko credit. Chart specs have no server-attested data part like the scan and dossier cards do. *(Closed later on `main` by #126 and #127 using a mock model — no real gateway model called; see [GATEWAY_GROUNDING.md](GATEWAY_GROUNDING.md) and [GATEWAY_LEFTOVERS.md](GATEWAY_LEFTOVERS.md).)*
- **RWA swap with a live Solana issuer mint.** `/swap SOL to CRCL` keyed would show "RWA token mint: Data by CoinGecko API". This is covered by a unit test of the scope function, not a browser capture.
- **WebKit.** Not run. The sweep used Chrome only.
