# Grounding audit

`bun run qa:grounding` checks every number a reader sees in AnOnL.fun's deterministic answers. Each number must come from one of these sources:

- CoinGecko or Jupiter data from the same answer;
- a labelled saved sample;
- an app-computed figure that carries "App-computed — not a CoinGecko field.";
- a rule constant in the code.

A number that matches none of these fails the audit. So does a figure that is missing its label.

Run on 2026-12-07 against this branch, with and without a CoinGecko key. In both runs, after the fixes below, no number is untraced and no label is missing.

## What it covers

| Surface | How the audit reads it |
| --- | --- |
| Chat (`POST /api/chat`, deterministic path) | Parses the UI message stream. Takes the reply text, then rebuilds the json-render spec and renders each card with `react-dom/server` to get its visible text. Data parts (`data-pool-scan`, `data-token-dossier`, `data-scout-log`, `data-blink-quote`) and card props are the payloads. |
| MCP (`POST /api/mcp`, `tools/call`) | Reads `structuredContent`. Every numeric leaf counts as a figure. Free-text strings, such as notes and labels, go through the same check as chat text. |
| Scout CLI (`bun run agent:scout`) | Runs one dry-run cycle in process against the same server and checks the printed log and the drafted post. |

**Upstream data.** The audit starts a recording proxy on loopback and points the app at it. It sets three environment variables:
- `COINGECKO_PRO_BASE_URL`;
- `JUPITER_V1_URL` with `JUPITER_V1_ONLY=1`;
- `JUPITER_V2_URL`.

The app already accepts these overrides, but only for loopback addresses. The proxy forwards each request to the real API. It records only the path, status and response body. Request headers are not recorded, so the key never leaves the server.

**Saved samples and constants.** These come from the code:
- every saved sample: the sample fallbacks, the recorded scan, the WIF dossier capture, the RWA hourly capture and the chart series;
- rule constants: flag floors, fee bps, scout thresholds, the UI amount presets and chart timeframes.

**Classes.** Each figure gets one class:
- **traced**: matches an upstream value from this answer, directly or through the payload field it was rendered from;
- **app_computed**: a payload field the app derives (`computed.*`, `diff.*`, fee bps, change %, counts of flags or rows), a rule constant, or an age between two timestamps;
- **saved_sample**: matches a saved-sample value, and the answer says it is saved;
- **untraced**: none of the above.

A match must fall within the precision shown: "$575.0K" matches 575,012 but not 576,000. When several sources match, the closest value wins, and a source in a related field ranks above one in an unrelated field.

**Findings.** Any of these makes the audit exit non-zero:
- an untraced figure;
- an app-computed or saved-sample figure whose surface lacks its label;
- "live" claimed over saved data;
- trend or advice words such as "pumping", "safe" or "buy now";
- any figure in an answer that should have none;
- a chart that carries another coin's Solana mint. A chart's mint must be its symbol's own verified mint, or absent.

The audit's own logic has unit tests in `scripts/grounding/grounding.test.ts`. One of them checks that a card figure changed by more than its rounding is reported as untraced.

## Prompts and tool calls (25)

| Case | Request |
| --- | --- |
| chat-scan-new | `/scan pools` |
| chat-scan-trending | `/scan trending` |
| chat-token-scanned | `/token <first mint from chat-scan-new>` (what "Inspect" on a scan row sends) |
| chat-token-bonk-free-text | `tell me about DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` |
| chat-token-wif | `/token EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` (keyless: the saved WIF sample) |
| chat-token-nonexistent | `/token AnoNLGroundingAuditNoSuchMint111111111111111` (valid base58, no token): expects no figures |
| chat-token-invalid | `/token notamint`: expects no figures |
| chat-token-no-pools | `/token <$ANONL mint>` (a real mint with no pools) |
| chat-scout-new | `/scout` |
| chat-scout-trending | `/scout trending` |
| chat-rwa-crcl | `/rwa CRCL` in #rwa-stocks |
| chat-rwa-nvda | `/rwa NVDA` in #rwa-stocks |
| chat-swap-sol-usdc | `/swap 0.5 SOL to USDC` |
| chat-swap-anonl | `/swap 1 SOL to ANONL` |
| chat-chart-sol | `/chart SOL 7d` |
| chat-chart-pyth | `/chart PYTH` (a listed coin outside the first recorded set) |
| chat-price-fake-symbol | `what's the price of ZZQXNOTACOIN?`: expects no figures |
| chat-off-topic | `what's the weather in Paris tomorrow?`: expects no figures |
| chat-advice | `should I buy BONK right now?` |
| mcp-scan-new | `anonl_scan_pools {mode:"new"}` |
| mcp-scout-log | `anonl_scout_log {mode:"new"}` |
| mcp-token-scanned | `anonl_token_dossier {mint:<first scanned mint>}` |
| mcp-token-nonexistent | `anonl_token_dossier {mint:"AnoNL…111"}`: expects no figures |
| mcp-create-blink | `anonl_create_blink {SOL→USDC, 0.5}` |
| scout-cli-new | one dry-run scout cycle, mode `new` |

## How to run it

**Keyless.** Builds if needed, then starts `next start` on a free loopback port with every secret blanked. Also runs as the last step of `bun run qa`, so CI runs it:

```sh
bun run qa:grounding
```

It takes about two seconds on a warm build. The swap cases still call Jupiter: those calls go through the recorder and are traced.

**Jupiter down.** Add `--jupiter-fault refused|502|429` to the keyless run:
- `refused` points the app's Jupiter URLs at a closed loopback port;
- `502` and `429` make the recorder answer every Jupiter call with that status.

The swap card then shows "Saved-sample estimate · not a quote": the amount × the saved `SWAP_ASSETS` prices × (1 − fee). The audit recomputes that estimate from the card's amount, symbols and fee and the saved prices. A shown estimate that does not follow from those inputs stays untraced.

**Keyed.** Start a fresh dev server with only the CoinGecko key, pointed at the recorder:

```sh
R=http://127.0.0.1:3652
COINGECKO_API_KEY=… COINGECKO_PRO_BASE_URL=$R/api/v3 JUPITER_V1_URL=$R/swap/v1 JUPITER_V1_ONLY=1 \
  JUPITER_V2_URL=$R/swap/v2 PORT=3651 bun --no-env-file dev
bun run qa:grounding -- --base http://127.0.0.1:3651 --record-port 3652
```

The server must be fresh. It caches CoinGecko responses for 60 seconds or more, so a warm server serves numbers the recorder never saw, and they show up as untraced. One keyed run on a warm server recorded only 13 upstream calls and reported 354 untraced figures.

## Results

### Without a key

| | traced | app_computed | saved_sample | untraced | app_computed unlabelled | saved_sample unlabelled | findings |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before (first run, 23 cases) | 51 | 67 | 993 | 12 | 4 | 9 | 37 |
| After (25 cases) | 45 | 116 | 169 | **0** | **0** | **0** | **0** |
| After, Jupiter refused / 502 / 429 (each) | 31 | 124 | 173 | **0** | **0** | **0** | **0** |

**Untraced before.**

| Case | Figure | Cause | Outcome |
| --- | --- | --- | --- |
| chat-chart-sol, chat-price-fake-symbol | `-19.08%` | The keyless chart was a generated wave. Its change was the saved 24h change times a made-up multiplier. | **App fixed**: the chart now shows a recorded CoinGecko series |
| chat-chart-sol, chat-price-fake-symbol | `$68.71` | A point from the same generated series | **App fixed** (same change) |
| chat-chart-sol, chat-price-fake-symbol | `90d` | A timeframe button | Audit fixed: timeframes are rule constants |
| chat-token-scanned, -bonk-free-text, -nonexistent, -no-pools | `18` (in "12-03 18:00–12-05 17:00 UTC") | A yearless candle range read as a number | Audit fixed: yearless datetimes are parsed |
| chat-rwa-crcl, chat-rwa-nvda | `3 min` | The live trade tape's idle pause | Audit fixed: `LIVE_TRADE_IDLE_MS` is a rule constant |

**Other findings before.**
- **App fixed.** chat-token-nonexistent showed 53 figures and mcp-token-nonexistent showed 314. Without a key, every valid mint got the saved WIF dossier's figures. The same applied to the scanned mint, BONK and $ANONL.
- **App fixed.** chat-price-fake-symbol drew a SOL chart for a symbol that does not exist.
- **App fixed.** mcp-create-blink gave its fee bps (200, 100, 50, 50) and context weight with no app-computed label.
- **App fixed.** scout-cli-new printed the diff counts ("0 new · 0 flag changes …") with no label. This showed up only after the closest-value matcher stopped matching those zeros to unrelated saved-sample fields. In the keyed run, the drafted post happened to carry the label.
- **Audit fixed** (each figure given its correct source, none loosened):
  - "32 to 44 base58 characters" is the address format;
  - amount presets 0.1/0.5/1/2.5 and the fee split percentages are rule constants;
  - "not a live look" and "set only for live data" are negations, not live claims;
  - "09:30–16:00 ET" and "24/7" are market session hours;
  - HTTP statuses in the scout log ("GET /api/mcp 200:") are not figures.

### With a key (fresh server)

| | traced | app_computed | saved_sample | untraced | app_computed unlabelled | saved_sample unlabelled | findings | upstream calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before (first run, 23 cases) | 657 | 100 | 0 | 1 | 5 | 0 | 11 | — |
| After (25 cases) | 725 | 185 | 0 | **0** | **0** | **0** | **0** | 61 |

**Untraced before.**

| Case | Figure | Cause | Outcome |
| --- | --- | --- | --- |
| chat-token-bonk-free-text | `2023-09-01` | The top-traders cutoff date in the "not covered" note | Audit fixed: it is a rule constant |

**Other findings before.**
- **App fixed.** chat-price-fake-symbol showed 8 figures: a live SOL chart for an unknown symbol.
- **App fixed.** mcp-create-blink had 5 unlabelled app-computed figures (the same fix as keyless).
- **Audit fixed.** Four claim-word findings came from a pump.fun mint suffix ("…pump") and quoted pool names. Names and addresses are now masked before the word check.

**Found in review, after the first PR revision.**
- **App fixed** (found by the reviewer; the audit had no case for it). After the chart fix, a keyless `/chart PYTH`, `price of JTO` or `/chart USDC` returned only a stream error. Those coins had no recorded series, and nothing caught `ChartSampleUnavailableError`. All four missing coins (USDC, PYTH, JTO, RENDER) are now recorded. The chat chart, the chart-and-swap bundle and the model's `getChartData` tool now answer with text and no figure when a coin has no recording. `chat-chart-pyth` is now an audit case.
- **Audit fixed.** With Jupiter down, the saved-sample swap estimate (27.244 USDC) was untraced in chat-swap-sol-usdc and chat-advice, so CI would have failed whenever Jupiter is unreachable. The audit now recomputes the estimate from its saved inputs (see "Jupiter down" above).
- **Audit fixed.** In the keyed run, "Holders 0.00% over the last 16m" was untraced. The 16 is `computed.holderChangeWindowMinutes`, a field in minutes, and the audit compared durations only in seconds or by timestamp age. Duration fields named for their unit (`…Minutes`, `…Seconds`, `…Ms`) are now read in that unit.

- **Audit fixed** (after merging the scout scorecard, #89). Six scorecard figures in `anonl_scout_log` were traced only by chance value matches to unrelated Jupiter fields: `followed`, `rechecked` and `minSample`. The scorecard's counts, shares and medians are now declared app-computed; its JSON carries `computedDisclaimer`. `SCORECARD_MIN_SAMPLE` is a rule constant. The scorecard's window timestamps are not declared, so they still need a source.

**Still untraced: none, in either run.**

## What was fixed in the app

1. **Keyless dossier.** Without a key, a dossier for any mint other than the saved WIF capture now says the mint was not looked up and shows no figures. This applies to chat and to MCP `anonl_token_dossier`, which uses `reason: "live_unavailable"` and `sampleMint`. `/token <WIF mint>` still shows the labelled sample. Before, every valid mint got the WIF figures under a "not looked up" banner. Code: `lookupTokenDossierForAnswer` in `src/lib/ai/token-dossier-props.ts`.
2. **Keyless chart.** The keyless chart now draws a recorded CoinGecko `market_chart` series instead of a generated one:
   - ten coins (every coin id chat resolves), captured 2026-12-07 by `scripts/capture-chart-sample.ts` into `src/lib/ai/sample-chart-series.json`;
   - for tokenized RWAs, the existing hourly capture.
   
   The change is first vs last recorded point, as on the live path. A window longer than the recording is shortened, and the card shows the window actually drawn. A coin with no recording gets an error, never a made-up series.
3. **Unknown symbol.** "price of ZZQXNOTACOIN" now replies that the symbol is not a coin the app can chart, with no card and no number. Before, it drew a SOL chart.
4. **MCP `anonl_create_blink`.** It now carries `computedDisclaimer: "App-computed — not a CoinGecko field."`.
5. **Scout CLI log.** The diff line now reads "diff (app-computed — not a CoinGecko field): …".
6. **Chart coverage.** Every coin id chat can resolve now has a recorded series. A coin added later without one gets "No live CoinGecko chart for X right now and no recorded series to show instead, so no chart or price is shown." This applies in chat, in the chart-and-swap bundle and in the model tool. A unit test runs every symbol and tracked RWA over all four timeframes and expects a chart or that reply, never an error.
7. **Keyless Inspect.** The "not looked up" reply has an **Open the saved WIF sample instead** button that opens the labelled sample, which is a different token. The reply itself has no figures. `scripts/qa/axe.mjs` clicks the button at 1280 and 390 and waits for the sample card.
8. **Chart names and mints.** A chart took its name and Solana mint from its own entry in `SAMPLE_SPOT_PRICES`. A coin with no entry fell back to Solana's: `/chart PYTH` was titled "Solana (PYTH)" and carried wrapped SOL's mint, live and keyless, so Build Blink from it would target SOL. This predates this PR; the reviewer found it after this PR made these charts reachable keyless. USDC, PYTH, JTO and RENDER now have their own entries:
   - USDC takes its mint from the repo.
   - PYTH, JTO and RENDER have no mint, because none is verified in the repo.

   A coin with no entry is titled by its symbol and gets no mint. A test checks every coin id chat resolves, in both the recorded and the mocked live branch. The audit now reports a chart that carries another coin's mint.

Each fix has a unit test in `src/lib/ai/sample-chart.test.ts`, `src/lib/coingecko/token-dossier.test.ts` or `src/lib/agents/scout-agent.test.ts`.

**One observation (subsequently fixed in PR #90).** At this audit's revision, `"should I buy BONK right now?"` returned a SOL→USDC 0.5 swap quote (grounded figures, wrong intent). PR #90's free-text router pass changed advice-seeking asks so `"should I buy BONK right now?"` now opens `ChartCard` for BONK with `"Data only — not investment advice."` and no swap card ([Free-text sweep](FREE_TEXT.md)).

## Limits

- **The model path is not covered by `qa:grounding`.** The audit sets no AI Gateway credential, so chat always takes the deterministic path and live model replies are not audited here. Separately on `main` (tested with a mock model; no real gateway model called), `#126` grounds all remaining model-written tool cards to server tool outputs or `data-card-evidence` ([GATEWAY_GROUNDING.md](GATEWAY_GROUNDING.md)), and `#127` replaces prices, percentages, multiples and "live" claims in AI-written gateway text on screen (`"[figure removed]"`, `"[unverified]"`) with a one-line note, drops figured `CardStack` headings, renders unknown element types as an empty stack, and keeps `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` deterministic (pattern-based — spelled-out numbers and bare 1–2 digit prices pass — and the raw stream still carries the model's text; [GATEWAY_LEFTOVERS.md](GATEWAY_LEFTOVERS.md)). The gateway tool for the dossier still uses `fetchTokenDossier`, so the keyless dossier change above does not apply to it.
- **First paint only.** Cards are rendered once on the server, so client effects do not run. The RWA live trade tape and the swap card's live re-quote are not checked.
- **Small integers can match more than one source.** A "1" or a "6" may match a flag count, a row count and a constant all at once. The closest, most related source wins, and value-only matches are counted separately; there were 0 in both final runs. A wrong small integer that happens to equal another value in the same answer would still pass.
- **Keyless swaps call Jupiter.** The keyless run is not fully offline. When Jupiter is down, the swap cases show the saved-sample estimate and the audit still passes (checked with `--jupiter-fault refused`, `502` and `429`). The counts then differ from a normal run. A Jupiter answer that is up but wrong is not simulated.
- **Names are not checked.** The audit checks numbers and chart mints, not names. A title naming a different coin, such as "Solana (PYTH)", would pass the audit; the unit test in `src/lib/ai/sample-chart.test.ts` covers chart titles instead.
- **Production is not covered.** The audit runs against a local server built from this branch, not against anonl.fun.
