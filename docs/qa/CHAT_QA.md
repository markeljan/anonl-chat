# Rooms, chat and cards

Chromium passed the local interaction sweep at **1280 × 844** and **390 × 844**. The run used the app’s standard chat transport and local API routes, with specific failure and provider fixtures identified below. It stopped at review or an unpaid challenge for every payment flow.

| Surface | Actions and observed results at both widths |
| --- | --- |
| Room directory | Opened all six rooms through the directory, using the Rooms tab on mobile. Each showed its own heading. Returning to Solana Trenches restored its conversation. Whale Tape did not receive that history. |
| Conversation | Clicked all command chips (eight at that run; `main` now has ten, including `/scout log`) and waited for each corresponding card. Sent a 30-day SOL price question with Enter and received the 30-day chart. A combined chart-and-swap request rendered both children of a card stack. |
| Swap Blink | Clicked all four amount presets, cleared the amount and verified the review button disabled, then changed all three payment rails. Each review dialog opened on the selected rail. Copied a share URL and followed it to SOL/USDC Actions metadata. Denied clipboard permission in a separate check and verified a selectable URL appeared. |
| RWA and chart | Selected all six underlying assets and all four chart timeframes. The selected tab and displayed asset or chart changed. Simulated an unavailable endpoint for each picker and verified the previous selection survived with a retry message. The SOL chart produced a USDC-to-SOL Blink. |
| Alpha | Cited a room pulse and a news card, sent the suggested SOL/USDC order, followed its shared Blink, checked the named contributor and cleared the citations. |
| Raw Bin | Copied the CID, selected ratings 1–5, entered a moderation note, and submitted Fail and Pass against the local sample. A simulated 503 preserved the last saved verdict. All three unlock rails reached payment review with the payload still locked. |
| Vault | Entered an amount and recipient, then opened deposit, pending balance, claim and private tip for review. The drawer reflected the operation and its input. Closing it did not change the card’s balances. |
| Launch | The launch chip returned the requested CRCLGAP sample. Copied its launch-specific Action URL, selected each CRCL preset, and opened the purchase preview for the selected token. |
| Recap | Verified the illustrative badge and example fee distribution on the featured and streamed SOL/USDC recap. The fixed example has no transaction signature or explorer link. |
| Layout and attribution | No page-wide horizontal overflow or uncaught page error in either run. Checked linked CoinGecko attribution and the computed disclaimer on RWA, chart, news, Blink and launch cards. |

## Fixed findings

| Severity | Finding | Resolution |
| --- | --- | --- |
| High | The phrase “I want to swap 1 SOL for BONK” treated WANT and SWAP as the trading pair. | The parser reads operands after the trade verb. Regression cases cover natural-language orders, buy-with phrasing and slash commands. |
| High | Unrecognized swap symbols could resolve to SOL or USDC while keeping the requested symbol on the card. | Only supported symbol/mint pairs can share or open payment review. Missing, mismatched and demo mints produce an explicit preview. The browser checked an unlisted output symbol and confirmed that the preview offered no payment or share action. |
| High | The Raw Bin card displayed invented decrypted data after an unsuccessful response and promoted a verdict after a failed review. | Decryption requires a successful payload response. Unpaid requests open the selected payment rail. The card reads the server’s status and rating, and preserves state when moderation fails. Featured and empty-list cards refer to a real encrypted sample. |
| High | Changing rooms exposed the previous room’s messages under the new room name. | Each room owns a chat session. Room navigation clears pending citations and preserves existing conversations. |
| High | Vault, swap and launch cards claimed an operation had completed immediately after opening a dialog. The vault also changed balances locally. | Card actions open review with the chosen parameters. Closing review leaves balances unchanged. |
| Medium | More than four cited sources left some of the displayed contributor weight unallocated. | The retained four divide the full weight equally. A six-source regression checks their IDs and weights. |
| Medium | Swap review lost the selected rail. Clearing a swap amount silently entered a different amount. | Review receives the chosen rail, input amount and mint. Empty and invalid amounts disable review. |
| Medium | Chart and RWA pickers hit missing routes and substituted locally generated results. Chart-to-Blink could request SOL for SOL. | Pickers now use chart and per-asset detail routes. Fetch errors retain the previous result. The chart CTA uses a different input asset. |
| Medium | Some share buttons copied a broken or relative URL. Denied clipboard access produced no feedback. | Copied URLs resolve against the app origin. Shared Blinks reach Action metadata. Failed clipboard access exposes the value for manual copying. |
| Medium | The launch chip could display the first launch in storage regardless of which symbol was requested. Some generated cards lost their selections after subsequent messages. | The launch lookup matches the requested symbol. Sending another message preserves mounted card state. |
| Low | News and RWA cards used noncanonical attribution and the Raw Bin rating lacked the computed disclaimer. | Cards use the contract wording and link. The featured room snapshot and saved or partly saved RWA values carry a freshness label. |

Reproduce with a local server running and `node scripts/qa/chat.mjs`. Failure checks deliberately intercept the chart, RWA and moderation requests. The separate quote-provenance suite drives the real chat route with a controlled Jupiter HTTP response and an unavailable response. It also checks a changed input amount and the unsigned swap review. Successful paid decryption, wallet signatures and transaction settlement were outside the run.

## First screen and UTC times (2026-12-05)

- **First card.** The seeded Blink swap card at the bottom of #solana-trenches loads as a labelled saved sample: 0.5 SOL → 27.24 USDC, from SOL's saved price of $55.60 taken from a live Jupiter quote that day. Once the card mounts it asks `GET /api/quote/seed` for a live Jupiter quote. That quote is cached 30 s per fee tier and makes no CoinGecko call, so keyless servers behave the same.
- **When a quote arrives.** The amount, the source line and the origin pill switch together to "Live Jupiter quote at card creation" and "Live quote from Jupiter · not CoinGecko data".
- **When there is no quote.** The sample labels stay exactly as before.
- **Local runs.** On local `next start`, keyless (3019) and keyed (3021), the page loaded in 128 to 343 ms and the live quote arrived 147 to 782 ms after navigation, at both 390 and 1280 px. There was no overflow and no console error. Screenshots: [keyless 390](first-screen/keyless-390.png) · [keyless 1280](first-screen/keyless-1280.png) · [keyed 390](first-screen/keyed-390.png) · [keyed 1280](first-screen/keyed-1280.png).
- **QA coverage.** `scripts/qa/chat.mjs` pins both branches at 1280: a mocked `{ live: false }` must show the sample labels, and a mocked live quote must show its amount with the live labels. At every width, the real response must match what the card shows.
- **UTC times.** Rows on the RWA live tape now read "17:11:54 UTC" instead of the viewer's local clock ([keyed 390](first-screen/keyed-rwa-390.png) · [keyed 1280](first-screen/keyed-rwa-1280.png)). The same change covers the dossier's trades, the chart hover, the news card and the Board's agent threads (`src/lib/utc-time.ts`).
