# Gateway grounding: model-written cards need server evidence

Branch `markeljan/gateway-grounding`, from `origin/main` at `88694b7` (2026-12-08).

## Why

Production chat answers through the deterministic router today. PR #1 turns on real model calls through the Vercel AI Gateway, and on that path the model writes json-render card specs itself. PR #124 gave `ChartCard` a green "Live" badge whenever its `attribution` prop equals `CHART_LIVE_ATTRIBUTION` ("Data by CoinGecko API"), and the model catalog's own ChartCard example carried that exact string next to made-up points. A model that copied the example would have shown a "Live" badge and a CoinGecko credit on figures CoinGecko never returned.

## What changed

1. **`groundToolCardSpec`** (`src/lib/ai/ground-tool-card-spec.ts`), applied in `MessagePartRenderer` (`src/components/cards/CardRenderer.tsx`) after the existing `ground*Spec` helpers. It covers ChartCard, TradeRecapCard, NewsTweetCard, RwaBreakdownCard, ConfidentialVaultCard, RawBinDropCard and TokenLaunchCard. Each such element in a spec is replaced by:
   - the props of a **completed server tool call** in the same message (`{ cardType, props }` from `createAnOnLTools`), or the server's **`data-card-evidence`** part, **for the same subject** (same `coinId`, and same mint if the model wrote one, for a chart; same `assetId`, `itemId`, `submissionId`, `mint`, `launchId`/symbol or `txSignature` for the others); or
   - an "… unavailable" `CardStack` stub with no figures, no badge and no credit.

   Model-written props never reach a card. A spec that copies the tool output exactly renders exactly as before.
2. **Route** (`src/app/api/chat/route.ts`): `fallbackCardChunks` also writes a `data-card-evidence` part for each of those seven card types. This is how the deterministic path (and the gateway path's fallback card) proves its cards to the client. The cards themselves, the spec and the text are unchanged, and no new CoinGecko call was added on any path.
3. **Catalog** (`src/lib/ai/catalog.ts`): the ChartCard example's `attribution` is now `"Example shape only, not data: copy every prop from getChartData"`, which is not the live marker. The description says a chart renders only from `getChartData` output for the same coin. The agent's rules (`src/lib/ai/agent.ts`) say the same for all seven cards. The tests show grounding alone removes a verbatim copy of either the old or the new example.
4. **TokenLaunchCard credit** (`src/components/cards/TokenLaunchCard.tsx`): scoped. See [TokenLaunchCard USD figure](#tokenlaunchcard-usd-figure).

## Per-card audit (gateway path)

"Before" means a model-written spec of that type on the gateway path at `88694b7`: could it show a figure, a "Live" label or a CoinGecko credit with no server evidence? "Now" is this branch.

| Card | Before: figures / "Live" / CoinGecko credit without evidence | Now |
| --- | --- | --- |
| ChartCard | **Yes, all three.** Price, change and points as written. The "Live" badge when `attribution` equals the live marker (the catalog example did). The CoinGecko credit is always shown. | **Fixed.** Rendered only from `getChartData` output or the server part for the same coin and mint, otherwise a "Chart unavailable" stub. |
| BlinkSwapCard | No. Already grounded by `cardId` (`groundBlinkSpec`). | Unchanged. |
| TradeRecapCard | **Yes.** With a well-formed but invented signature, the "Illustrative sample" label disappears and the card shows PnL and fee figures, a "View on Solana Explorer" link and a CoinGecko credit. | **Fixed.** Grounded by `txSignature`. |
| NewsTweetCard | **Yes.** An invented price delta and conviction score under "Market deltas by CoinGecko API". | **Fixed.** Grounded by `itemId`. |
| RwaBreakdownCard | **Yes.** Invented price, market caps, issuer rows and NYSE split under a CoinGecko credit. Any attribution without "saved"/"partly saved" reads as live figures (`figuresFreshness`). The live trade tape polls `/api/cg-live/rwa/<asset>/trades` itself, so the tape is server data either way. | **Fixed.** Grounded by `assetId`. |
| ConfidentialVaultCard | Figures only (balances, claimable reward, ciphertext previews), with no CoinGecko credit and no "Live" label. | **Fixed.** Grounded by `mint`. |
| RawBinDropCard | Figures only (unlock price, rating, status). A non-sample `submissionId` drops the "Sample drop" label. No CoinGecko credit. | **Fixed.** Grounded by `submissionId`. |
| TokenLaunchCard | **Yes.** Curve figure, progress and a plain CoinGecko credit. The plain credit was also too broad on server data (see below). | **Fixed.** Grounded by `launchId`/symbol, with a scoped credit. |
| PoolScanCard | No. Already grounded (`groundPoolScanSpec` plus server scan evidence). | Unchanged. |
| TokenDossierCard | No. Already grounded (`groundTokenDossierSpec`, bound to the typed mint). | Unchanged. |
| ScoutLogCard | No. Server part only (`groundScoutLogSpec`), and `/scout` never reaches a model. | Unchanged. |
| TokenSearchCard | No. Server part only (`groundTokenSearchSpec`). | Unchanged. |
| CardStack | Model-written `title` and `subtitle` are free text, so they could hold a number. There is no badge component and no CoinGecko credit. `inspectAction` only opens `/token <mint>`, which is grounded server-side. | **Left.** See [Left, with a recommendation](#left-with-a-recommendation). |

## How it is proven (no credentials)

There are no AI Gateway credentials in this worktree, and none were added. `src/app/api/chat/chart-grounding.test.ts` drives the **real** `POST /api/chat` route with a **real** `ToolLoopAgent` and the **real** tools (`createAnOnLTools`). Only the language model is mocked, using `MockLanguageModelV4` from `ai/test`. The mock's `doStream` emits tool calls and ```spec fences step by step. It is swapped in at the same seam `scan-evidence.test.ts` uses (`createAnOnLAgent` and `hasGatewayCredentials`). The SSE response is read back with `readUIMessageStream` and rendered with the real client `MessagePartRenderer`. CoinGecko is stubbed at `fetch` with a fake key, so there is no network.

| Model output | Result asserted |
| --- | --- |
| Current catalog ChartCard example, verbatim, no tool call | Stub. No freshness badge, no "Live", no CoinGecko link or "Data by CoinGecko API", no `$55.60`, no `8.42`. No upstream call. |
| Pre-change catalog example (live marker, invented points), verbatim | Same. |
| Invented BONK chart with the live attribution, no tool call | Same, with no `$1,234.56`. |
| Real `getChartData("SOL")` call, then a BONK chart (BONK mint, live attribution) | Same. The SOL tool output is not evidence for BONK. |
| Real SOL tool call, then SOL's coin id under BONK's mint | Stub. |
| Real SOL tool call, then SOL props with a tampered price | Replaced by the tool's props: `$142.75`, "Live", credit. No `$999.99`. |
| **Honest:** real SOL tool call, model copies its props | Spec unchanged by grounding. "Live" badge, `$142.75`, CoinGecko link, App-computed disclaimer. |
| **Honest:** real SOL tool call, no spec (route builds the card) | "Live", `$142.75`, CoinGecko link. |
| Deterministic path (keyless, offline): `/chart SOL`, `/recap`, `/alpha CRCL`, `/rwa nvidia`, `/vault`, `/bin`, `/launch CRCLAI` | `data-chat-source` is `deterministic`. A `data-card-evidence` part is present. Grounding leaves the spec equal. Nothing renders "unavailable". `/chart SOL` keeps "Saved sample · not live". |

`src/lib/ai/ground-tool-card-spec.test.ts` checks each of the seven card types in both directions: the catalog example with no evidence becomes a stub, and with a tool-output or `data-card-evidence` part for the same subject the card renders the server props, never the model's. It also checks that other-type, other-subject and unfinished tool calls are not evidence. It shows *why* for TradeRecapCard and RwaBreakdownCard: rendered ungrounded, a forged recap shows a CoinGecko credit and an explorer link, and an invented RWA price shows under a credit; grounded, neither does.

Mutation check: with `groundToolCardSpec` taken out of `MessagePartRenderer`, the six adversarial route tests fail. The honest and deterministic tests still pass.

## TokenLaunchCard USD figure

Trace: `getTokenLaunch` calls `fetchTokenLaunchProps` (`src/lib/ai/data-sources.ts`), which reads a stored launch (`listLaunches`, `src/lib/launchpad/store.ts`) or falls back to a fixed preview with `virtualMarketCapUsd: 47_250`. A stored launch's `virtualMarketCapUsd` is `computeLaunchQuote(...).virtualMarketCapAfterUsd` (`src/lib/launchpad/bonding-curve.ts`). That is curve math multiplied by the quote asset's `referencePriceUsd`, a constant (SOL 56, USDC 1, CRCL 41, NVDA 133, SPY 725). Those constants were copied from CoinGecko on 2026-12-05 (#59, "Refresh saved sample snapshots to 2026-12-05 CoinGecko values"). `quotePriceUsdOverride` is never passed, and no launch path calls CoinGecko.

Verdict: the plain "Data by CoinGecko API" credit **was not right**. It read as CoinGecko figures on the card, but the only CoinGecko input is a saved, rounded quote price that the card never shows, under an app-computed figure. Fix: the credit is now scoped, "**Saved 2026-12-05 quote price: Data by CoinGecko API**" (linked), and keeps "App-computed — not a CoinGecko field." The fallback preview's `47,250` is a fixed illustrative constant, already labelled "Curve example … not a market value". `scripts/qa/chat.mjs` asserted the old plain credit; it now asserts the scoped one. This supersedes the "kept the credit" note for the launch card in [CARD_LABELS.md](CARD_LABELS.md).

## `/swap SOL to CRCL` footer (keyed, browser)

Keyed `bun --no-env-file dev` on port 4021 (CoinGecko key only). `/swap SOL to CRCL` was typed into the chat composer and sent with the Send button, at 1440×900 and 390×844 (phone emulation), by `node scripts/qa/swap-crcl-credit.mjs http://127.0.0.1:4021 docs/qa/gateway-grounding 1440 390`.

| Width | Credit line (`coingecko-credit-scope`) | Link | On screen | Quote |
| --- | --- | --- | --- | --- |
| 1440 | "RWA token mint: Data by CoinGecko API" | `https://www.coingecko.com` | yes | Live Jupiter quote, "not CoinGecko data" |
| 390 | "RWA token mint: Data by CoinGecko API" | `https://www.coingecko.com` | yes (not under the composer) | Live Jupiter quote, "not CoinGecko data" |

Confirmed at both widths. Captures: [1440 card](gateway-grounding/swap-sol-crcl-1440.png), [1440 viewport](gateway-grounding/swap-sol-crcl-1440-footer.png), [390 viewport](gateway-grounding/swap-sol-crcl-390-footer.png), and [JSON](gateway-grounding/swap-sol-crcl.json). There is no 390 card-element PNG: Playwright's element capture of a card taller than the phone viewport stitches the sticky composer into the image.

## Gates

| Gate | Result |
| --- | --- |
| `bun test` | 1053 pass, 10 skip, 0 fail (1063 tests, 111 files). 36 new: 16 in `chart-grounding.test.ts`, 20 in `ground-tool-card-spec.test.ts`. |
| `bun run typecheck` | Clean. |
| `bun run lint` | Clean. |
| `bun run build` | Exit 0. |
| `bun run qa` | Exit 0 (52 `ok` steps, all `PASS` lines). |
| `bun run qa:docs` | OK, 0 broken references. |
| `bun run qa:freetext` | 284/284 at `88694b7` and on this branch. The only diff is the live Jupiter quote amounts. |
| `bun run qa:grounding` | Summary table byte-identical to `88694b7`: 40 / 130 / 209 traced / app-computed / saved, 0 untraced, findings none. |

The one `bun run qa` change: `scripts/qa/chat.mjs` asserted the launch card's plain CoinGecko credit. It now asserts the scoped credit text, which is stricter, and still checks the link and the App-computed disclaimer through `attribution()`.

## Left, with a recommendation

> All four items below are closed in [GATEWAY_LEFTOVERS.md](GATEWAY_LEFTOVERS.md).

- **CardStack title/subtitle on the gateway path.** A model can put a number in a stack heading. The text has no badge and no credit, but it is still unsourced. Recommendation: when `data-chat-source` is `gateway`, render model-written CardStack headings only from a fixed set, or drop them. This is the client's call, and it is not one line, so it is left for PR #1's owner.
- **Model skipped the tool on a `/chart` turn.** The chart becomes a stub; the server does not fetch a chart to replace it. Doing that would be a new CoinGecko call on the gateway path, which this task rules out. If wanted, mirror the scan and dossier `evidence.load` in `route.ts`.
- **`/api/launchpad`'s `attribution.sourceLabel`** is still a plain "Data by CoinGecko API" over the same saved reference prices. That route is in the launchpad lane (`src/app/api/launchpad/**`), outside this task's files. Recommendation: the same scope wording as the card.
- **Gateway prose** is outside the cards. It is guarded separately by `guardGatewayNarrative`, and this task did not change it.

## Not verified

- **A real model was never called.** There are no AI Gateway credentials here, and none were added. Every gateway-path result above comes from the AI SDK's mock language model emitting the specs I wrote. A real model may write specs these tests did not anticipate: several cards in one CardStack, a different `coinId` spelling for the same coin (that yields a stub, not a wrong card), or text outside the spec fence.
- The client was exercised by rendering `MessagePartRenderer` to static HTML (React SSR) from parts rebuilt with `readUIMessageStream`, not through `useChat` in a browser. `readUIMessageStream` resets a message on a new `start` id, which `useChat` does not do. The test seeds it with that id so parts written before `start` (`data-chat-source`, `data-token-dossier-mint`) are kept, as `useChat` keeps them.
- The chart timeframe switch (`/api/chart`) was not re-tested. It replaces props with the server's own, as before.
- No deploy, no on-chain action, no production check.
