# Gateway leftovers: no unsourced figure in model-written text

Branch `markeljan/gateway-leftovers`, from `origin/main` at `ccb4b70` (2026-12-08). This closes the four items [GATEWAY_GROUNDING.md](GATEWAY_GROUNDING.md) left open (#126).

Production chat still answers through the deterministic router. These changes matter once PR #1 turns on model calls through the AI Gateway. Everything below applies only to messages the route marks `data-chat-source: "gateway"`. Deterministic replies and the rooms' seeded cards render exactly as before.

## 1. CardStack headings and other free text in specs

**Free-text props a model can set on a container or layout element** (`src/lib/ai/catalog.ts`). `CardStack` is the only container in the catalog.

| Prop | Rendered as | Rule on a gateway message |
| --- | --- | --- |
| `CardStack.title` | Heading | Dropped if it holds a figure or a "live" claim. Otherwise kept. |
| `CardStack.subtitle` | Subheading | Same. |
| `CardStack.inspectAction.label` (max 80 chars) | Button text | Replaced by the fixed "Open token dossier" if it holds a figure or "live" claim. The `mint` is already schema-checked and opens `/token <mint>`, which is grounded server-side. |
| `CardStack.gap` | Enum | Not free text. |
| An element `type` outside the catalog | `UnknownCardFallback` printed the type **and every prop as JSON** | Replaced by an empty `CardStack` (children kept). This was an unlisted hole: `{"type":"SpotPrice $999.99","props":{"usd":999.99}}` printed both. |

The card types themselves were already covered: the seven tool cards by `groundToolCardSpec` (#126), BlinkSwap, PoolScan, TokenDossier, ScoutLog and TokenSearch by their own `ground*Spec` helpers.

**Rule chosen.** "Drop a heading that contains a figure" rather than "keep only server headings": on the gateway path the route itself also builds specs (`specFromCard` from tool output, and deterministic fallback cards), so a heading allowlist would have needed a new server part. The figure test is the one used for prose (below), so a heading like "Solana (SOL)" or "SOL 7d" stays and "CRCL $142.50 · +12%" goes.

**Code.** `groundGatewayLayoutSpec` in `src/lib/ai/ground-gateway-text.ts`, called first in `MessagePartRenderer` (`src/components/cards/CardRenderer.tsx`) so that the server stubs the later grounding helpers insert ("Chart unavailable", …) are not touched. It returns the spec unchanged (same object) unless the message carries `data-chat-source: "gateway"`.

## 2. `/chart` (and the other grounded slash commands) when the model skips the tool

**Before:** with model credentials, `/chart SOL 7d` went to the model. If it skipped `getChartData` and wrote its own chart, the client showed "Chart unavailable". The route's `evidence.load` path only exists for `scan` and `token`, and `requireCard` only adds a fallback card when the model wrote no spec at all.

**Now:** `isGroundedCardSlashCommand` in `src/app/api/chat/route.ts` sends every slash command whose card is one of the seven grounded types straight to the deterministic path, as `/token <catalog ticker>` and `/scout` already do. That is `/chart` `/price`, `/recap` `/pnl`, `/alpha` `/news` `/tweet`, `/rwa` `/stocks` `/crcl`, `/vault` `/shield` `/ct` `/confidential`, `/bin` `/drop` `/verify`, `/launch` `/stonkfun`. Free text ("show me the SOL chart") still reaches the model. `/swap`, `/scan` and `/token <mint>` are unchanged. (Superseded on 2026-12-08: `isSlashCommand` replaced this function and sends every slash command, `/swap`, `/scan` and `/token <mint>` included, to the deterministic path; the same asks in free text still reach the model.)

**No extra call.** The deterministic card makes the same single data load the tool would have made (one CoinGecko `market_chart` call for `/chart SOL 7d`, asserted), and the model call is saved.

**Proof** (`src/app/api/chat/chart-grounding.test.ts`, new describe block, mock model with credentials on): for 14 commands (two aliases per card type), the model is never called (`modelCalls === 0`) even though it is primed to write the invented pre-#124 chart; the reply is `deterministic`, carries `data-card-evidence`, grounding leaves its spec equal, and nothing renders "unavailable". `/chart SOL 7d` with a stubbed live CoinGecko makes exactly 1 upstream call and renders "Live", `$142.75` and the credit. Free-text chart, `/swap` and `/scan` still call the model.

**Existing tests changed (inputs only, no assertion removed or relaxed):** the eight gateway-path tests in the same file sent `/chart SOL` / `/chart BONK` and asserted `data-chat-source` is `gateway`. Those commands no longer reach the model, so they now send the free-text `"show me the SOL chart"` / `"show me the BONK chart"`, which `detectChatIntent` classifies as `chart` and which still reaches the model. Every assertion is unchanged.

## 3. `/api/launchpad` credit

`attribution.sourceLabel` was a plain "Data by CoinGecko API" over app-computed curve figures whose only CoinGecko input is a saved 2026-12-05 quote price. Now:

- `src/lib/launchpad/attribution.ts` holds the scope once: `LAUNCH_CREDIT_SCOPE = "Saved 2026-12-05 quote price"`. `TOKEN_LAUNCH_CREDIT_SCOPE` in `TokenLaunchCard.tsx` is that constant, so the card and the API cannot drift.
- `/api/launchpad` (GET and POST) returns `sourceLabel: "Saved 2026-12-05 quote price: Data by CoinGecko API"`, `url: https://www.coingecko.com`, and its unchanged `computedDisclaimer` ("…app-computed — not a CoinGecko field.").
- `LaunchpadDrawer` (`src/components/launchpad/LaunchpadDrawer.tsx`) footer: "Saved 2026-12-05 quote price:" followed by the "Data by CoinGecko API" link to https://www.coingecko.com, plus "App-computed — not a CoinGecko field." (unchanged). It uses the same `coingecko-credit-scope` test id as the card.
- Tests: `src/lib/launchpad/bonding-curve.test.ts` keeps `toContain("CoinGecko")` and adds exact-label, link and disclaimer checks. `scripts/qa/dialogs.mjs` (run by `bun run qa`) now asserts the drawer's scoped credit text, its link and the disclaimer. Nothing pinned the old plain label, so no expected text had to change.

## 4. Gateway prose outside the spec fence

**Hole found.** `guardGatewayNarrative` (`src/lib/ai/gateway-narrative.ts`) drops all model prose for market intents (chart, swap, scan, token) and hides it when a market card appears. For every other intent (alpha, rwa, vault, bin, launch, recap, meta, unknown, …) it streamed prose verbatim: "CRCL is trading live at $142.50, up 12.4% today" reached the screen. Its existing tests pin that verbatim pass-through at the stream level, so the fix is on the client, like the card grounding.

**Fix.** `neutraliseGatewayText` (`src/lib/ai/ground-gateway-text.ts`), applied in `MessagePartRenderer` to the prose of gateway messages:

- Figures become `[figure removed]`: currency amounts (`$142.50`, `€87.20`, `$1.2B`), decimals and grouped numbers (`142.50`, `1,234,567`), percentages and basis points (`+12.4%`, `-3.2 %`, `12 percent`, `250 bps`), multiples (`10x`), token amounts (`999 USDC`, `5 SOL`) and bare numbers of 3+ digits.
- "Live" claims become `[unverified]`: live, real-time / realtime, up-to-the-minute/second, right now, as of now, at the moment.
- Kept: timeframes (`7d`, `24h`), small counts (`3 pools`), years (`2026`), and digits inside mints, paths and names (`So111…`, `/chart`, `Token-2022`, `x402`, `v2`).
- When anything was removed, one line under the prose says "Figures and “live” claims in AI-written text are removed. Only cards show server data."

The whole accumulated text is checked on each render, so a figure split across stream deltas is still caught (tested with 5-character deltas).

**Proof.** `src/app/api/chat/gateway-text.test.ts`: the real route, a real `ToolLoopAgent`, a mock model, rendered with the real `MessagePartRenderer` (13 tests): invented price, percent, multiple and live claim removed for an alpha, an RWA and a meta ask (the raw stream still holds them, the screen does not); a split figure; €, bps, $B and USDC amounts; figure-free prose kept verbatim with no note; market asks still drop prose; the deterministic path's own prose rendered exactly as written. Two more cover CardStack headings and an unknown element end to end. `src/lib/ai/ground-gateway-text.test.ts` has 31 unit tests, including the false-positive list above.

**Mutation check.** With the three changes reverted (no prose neutralising, no layout grounding, no slash routing), 24 of the 47 tests in `gateway-text.test.ts` and `chart-grounding.test.ts` fail: every adversarial one. Honest and deterministic tests still pass.

## Gates

| Gate | Result |
| --- | --- |
| `bun test` | 1115 pass, 10 skip, 0 fail (1125 tests, 113 files). 62 new: 31 `ground-gateway-text.test.ts`, 13 `gateway-text.test.ts`, 18 in `chart-grounding.test.ts`. |
| `bun run typecheck` | Clean. |
| `bun run lint` | Clean. |
| `bun run build` | Exit 0. |
| `bun run qa` | Exit 0 (52 `ok` steps, all `PASS` lines), including the new launchpad-drawer credit check in `scripts/qa/dialogs.mjs`. |
| `bun run qa:freetext` | 284/284. |
| `bun run qa:grounding` | 40 / 130 / 209 traced / app-computed / saved, **0 untraced**, findings none. |
| `bun run qa:docs` | OK, 0 broken references. |

## Not verified

- **No real model was called.** There are no AI Gateway credentials here and none were added. Every gateway result comes from the AI SDK mock model emitting text I wrote. A real model may phrase figures in ways the pattern misses: spelled-out numbers ("one hundred forty dollars"), bare 1–2 digit prices ("SOL at 99" with no unit), or figures in another script. The rule is a pattern, not proof.
- **Over-removal.** Product facts the model may repeat (2% fee, 25% referral share, $0.25 holder credits) are removed from gateway prose too. Cards and docs still show them. This was judged the safer side.
- **The raw SSE still carries model prose as written**; neutralising is a render step, as the card grounding in #126 is. Any client other than `MessagePartRenderer` would need the same helper. All chat rendering in `src/components` goes through it today.
- The client was exercised through `readUIMessageStream` and static React rendering, not `useChat` in a browser. `bun run qa` covers the launchpad drawer in a real browser on the keyless server.
- No deploy, no on-chain action, no production check.
