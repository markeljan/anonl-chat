# Launch buy path: what it says, and whether it is true

Walked 2026-12-08 on a keyless dev server (`COINGECKO_API_KEY= PORT=4161 bun --no-env-file dev`), signed out,
in headless Chrome at 1440 and 390 px with `scripts/qa/launch-path-walk.mjs`. No wallet was connected and
nothing was signed, paid or sent. Follows `docs/qa/PAY_DIALOG_CONFIGURED.md`, which found the two defects
this pass fixes.

## Fixes (before → after)

| # | Where | Before | After |
|---|---|---|---|
| 1 | Pay dialog from a launch card (`/launch <symbol>` reply and the `#launchpad` room card) | "Estimated trade value **$1.00**" for 0.1, 0.5 and 1 CRCL alike; subtitle "Target: /api/x402/swap". Cause: `amountUsd: Math.max(1, amount \|\| 10)` treated a quote-asset amount as dollars. | Amount × the launch pair's saved quote price: 0.5 CRCL → **$20.50**. Title "Preview buy · 0.5 CRCL of $CRCLGAP"; subtitle "0.5 CRCL × $41 = $20.50. Saved 2026-12-05 quote price: Data by CoinGecko API. App-computed — not a CoinGecko field." |
| 2 | `/launch` reply for a symbol with no saved plan (plain `/launch` → $CRCLAI) | Disabled "Unlisted launch preview", no reason; three amount presets that did nothing. | Same disabled button, described by: "No saved launch plan was found for $CRCLAI, so there is no buy flow to preview; open Launchpad → Launch Feed for the saved plans, or send /launch CRCLGAP." Presets hidden. |
| 3 | Pay dialog from the drawer's Launch Feed ("Preview $X purchase") | "Estimated trade value **$10.00**" for every launch, with no amount stated anywhere; subtitle "Token-2022 U8ik8WJS... • Curve 37.6%" (a derived preview mint presented as a Token-2022 mint). | Button names its amount ("Preview $X402 purchase · 0.5 USDC") and the dialog shows 0.5 × that pair's saved price, with the same title and subtitle shape as fix 1. |
| 4 | Launch card, under the buy button | No dollar figure until the dialog opened. | "Estimated value: 0.5 CRCL × $41 = $20.50 at the saved 2026-12-05 quote price." Updates with the preset. |
| 5 | Launch Feed cards | "Virtual MCap $71.6K" with nothing saying the launches are plans. | One line above the feed: "Saved launch plans, not live tokens: nothing here trades, and each curve figure is an illustrative example, not a market value." Figure relabelled "Curve example", matching the chat card. |
| 6 | Create form preview | "Live Bonding Curve & Blink Preview", "Grad target: $69,000 LP", "Virtual MCap". The overview tab's graduation figures are $51,000 of quote raised, so $69,000 read as a contradiction. | "Bonding Curve & Blink Preview", "Graduates at $51,000 raised ($69,000 curve liquidity incl. $18,000 virtual)", "Curve example mcap", plus "Recomputed from this form as you type, at the saved quote price. A plan preview: nothing is minted or traded." |
| 7 | Launch card rendered without a pay dialog handler | POSTed a placeholder account to `/api/actions/blink/<launchId>` and said "Blink buy preview staged" / "Staged Token-2022 launch buy preview" whatever the answer. | Sends nothing; says "Preview only: 0.5 CRCL × $41 = $20.50 at the saved quote price for $X. Nothing was bought or sent." |

A pair the app has no price for ($ANONL has no pool; any unknown asset) gets no dollar figure and no pay dialog:
the card button reads "Buy preview unavailable" and the drawer button is disabled, each with "The app has no
saved price for ANONL, so it shows no dollar estimate and no payment preview for this pair." No seeded launch
uses such a pair, so this state is covered by unit tests only.

Captures (all 1440 px unless named 390): `launch-path-truth/before-1440-chat-card-pay.png`,
`after-1440-chat-card-pay.png`, `after-390-chat-card-pay.png`, `before-1440-drawer-pay.png`,
`after-1440-drawer-pay.png`, `before-1440-chat-unlisted.png`, `after-390-chat-unlisted.png`,
`after-390-drawer-feed.png`.

## Pay dialog value for every seeded launch (after)

Saved quote prices are `referencePriceUsd` in `src/lib/launchpad/bonding-curve.ts`, credited as
"Saved 2026-12-05 quote price: Data by CoinGecko API" (`src/lib/launchpad/attribution.ts`). Each cell was read
from the open dialog at both widths; the drawer always uses 0.5.

| Launch | Pair | Saved price | 0.1 | 0.5 (card and drawer) | 1 |
|---|---|---|---|---|---|
| $CRCLGAP | CRCL | $41 | $4.10 | $20.50 | $41.00 |
| $TRENCH | SOL | $56 | $5.60 | $28.00 | $56.00 |
| $AHGPU | NVDA | $133 | $13.30 | $66.50 | $133.00 |
| $KEEPER | USDC | $1 | $0.100 | $0.500 | $1.00 |
| $0DTE | SPY | $725 | $72.50 | $362.50 | $725.00 |
| $X402 | USDC | $1 | $0.100 | $0.500 | $1.00 |

The dialog's own lines follow from that value: "Reference estimate" in SOL is value ÷ the saved $56 SOL price
(0.5 CRCL → 0.36607 SOL) and "Estimated trade fee (2.00%)" is 2% of it (~$0.4100). Both sit over the dialog
footer "Data by CoinGecko API" and "Quote/fee estimates: App-computed — not a CoinGecko field."

## State table (after)

| Surface | Numbers and labels | True and explained? |
|---|---|---|
| Drawer header | "local_store" chip | True keyless (file store). Not explained to a visitor; left as is. |
| Drawer · $ANONL Tokenomics | Mint, total supply 1,000,000,000, "No liquidity pool yet", 200 bps split 1.0 / 0.5 / 0.5, credit tiers $0.05 / $0.25 / $10 / $100 per day, no-pool note | Match `FLAGSHIP_ANONL_TOKENOMICS`, `DEFAULT_FEE_CONFIG`, `ANONL_CREDIT_SCHEDULE`. Yes. |
| Drawer · paired markets | Ref $56 / $1 / $41 / $133 / $725, Grad 910.71 SOL / 51K USDC / 1,243.9 CRCL / 383.46 NVDA / 70.34 SPY, plan counts 1/2/1/1/1/0 | Grad = $51,000 ÷ Ref, checked. "Launch estimates use the fixed planning prices shown below." Yes. |
| Drawer · "/ ANONL" tile | Disabled | Explained on the tile: "No liquidity pool yet". Yes. |
| Drawer · Launch Feed | Six plans; curve example $71.6K / $94.2K / $98.5K / $100.5K / $46.7K / $41.1K; curve 37.6 / 48.3 / 50.2 / 51.1 / 23.6 / 19.9 %; fee 2.00% (1.50% $0DTE, 2.50% $AHGPU) | App-computed from seeded raise amounts; now labelled as plans and curve examples (fix 5). Footer credit and disclaimer present. Yes. |
| Drawer · Copy Blink URL | Copies `/api/actions/swap?launchId=…` on this origin | The action answers `disabled: true`, "This launch is a curve preview. Trading requires a deployed mint and liquidity." Yes. |
| Drawer · purchase preview | See table above | Yes (fix 3). |
| Drawer · create form | Fee 200 bps (2.00%); seed tokens out, curve progress, curve example mcap, spot price for each of the five pairs and for seed 0 and 5 | Recomputed by `computeLaunchQuote`; labelled a plan preview (fix 6). Yes. No disabled controls. |
| Drawer · save plan | "Saved launch plan for $WALKQA", "Preview mint", Blink path | True: one row written to the local store, nothing minted. Yes. (Test rows removed afterwards.) |
| Chat `/launch`, `/launch NOSUCH` | Illustrative card, 68.4%, curve example $47.3K, disabled "Unlisted launch preview" | Fixed sample figures, labelled "Illustrative launch preview, not a live token" and "Sample launch · preview"; disabled button now explained (fix 2). Yes. |
| Chat `/launch <seeded>` ×6 | Curve %, curve example, presets, estimate line, buy button | Yes (fixes 1 and 4). Card footer keeps the saved-price credit and "App-computed — not a CoinGecko field." |
| Pay dialog · Crypto | Value, reference estimate, fee, disabled "Preview only — settlement disabled" | Yes; explained by "Saved sample · payment preview only." |
| Pay dialog · x402 | Disabled "Refresh 402 Challenge", "Preview only — x402 settlement disabled", "Settle Header" | Explained in place ("saved launch samples do not return live settlement addresses", "do not settle headers"). Yes. |
| Pay dialog · Credits | Tiers, reset countdown, disabled "Preview only — credits disabled" | Explained in place. Yes. |
| `#launchpad` room card ($CRCLAI) | 68.4%, curve example $47.3K, buy preview $4.10 / $20.50 / $41.00 | Dollar values now true. **Two things are not, see below.** |

No horizontal overflow and no page errors at either width.

## Not fixed: outside this lane's files

1. **`#launchpad` room card "Copy Blink" copies a dead link.** It copies `https://anonl.fun/blink/launch-crcl-alpha-1`;
   `GET /api/actions/blink/launch-crcl-alpha-1` answers 404 "Blink not found" locally and on production (one
   read-only GET). The same room card offers a buy preview for $CRCLAI while `/launch CRCLAI` says no saved plan
   exists for it. Cause: the hard-coded seed in `src/components/AnOnLApp.tsx` (`case "launchpad"`, around line 110).
   Fix: seed that card from a saved launch (`launch-crcl-gap`, with its real `blinkUrl`), or set `blinkUrl: ""` so
   it shows the explained unlisted state.
2. **The CoinGecko credit inside the pay dialog subtitle is plain text.** The subtitle is a string prop of
   `UniversalPayModal` (`src/components/payments/**`). The dialog footer already carries the linked
   "Data by CoinGecko API", so the credit is linked once in the dialog, but not next to the saved-price sentence.
3. **The dialog label stays "Estimated trade value".** It is the modal's own label. It is accurate for the new
   figure; the subtitle above it carries the arithmetic.
4. **Desk line rounding.** `/launch CRCLGAP` writes "sits at 19.9373% … its $41,080.89 virtual mcap" while the
   card shows 19.9% and $41.1K (`src/lib/ai/desk-lines.ts`). Same numbers, unrounded.

## Not checked

- Production (`https://anonl.fun`) was not walked; only the one read-only GET above touched it.
- A keyed server, a Postgres-backed launch store, and a signed-in or wallet-connected session.
- The LLM (gateway) path for launch cards; keyless replies come from the deterministic fallback.
- Browsers other than headless Chrome; widths other than 1440 and 390.
- Whether the saved quote prices still resemble today's prices. They are labelled as saved on 2026-12-05.
- Blink clients (the copied action URL was fetched with curl, not opened in a wallet).
- At 390 px the drawer's first tab keeps a focus underline while another tab is selected; cosmetic, not changed.

## Tests

- `src/lib/launchpad/buy-preview.test.ts`: value = amount × saved price for every seeded launch and preset; no
  price → no figure; dialog title and subtitle text.
- `src/components/launchpad/launch-buy-truth.test.ts`: feed intent per seeded launch; unlisted and unpriced card
  states; feed and graduation notes.
