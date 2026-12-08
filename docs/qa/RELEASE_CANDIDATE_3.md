# Release-candidate check 3 of `main` (2026-12-08)

**Commit checked:** `8e09d08` (`main` after #128, "docs: pass 7"). It includes everything merged since production commit `8f7b95e`, and the 14 PRs since [release check 2](RELEASE_CANDIDATE_2.md) (#114). Those include #124 (card labels), #126 (grounding for model-written tool cards) and #127 (gateway leftovers). #126 and #127 both changed `MessagePartRenderer` in `src/components/cards/CardRenderer.tsx`, which renders every chat message.

**Environment:** local macOS arm64, Bun, Next.js `16.5.0` production build (`bun --no-env-file run build`, then `next start`, never `next dev`). Browsers: Chrome (Playwright `channel: "chrome"`) and Playwright WebKit. No `.env*` file was loaded.

- **Keyed server** (port `4061`): only `COINGECKO_API_KEY`, read from `../ponyfish/.env.local` with `grep | cut`. The key was never printed, and no other value in that file was read.
- **Keyless server** (port `4062`): `COINGECKO_API_KEY=`.
- **Throwaway PostgreSQL:** Homebrew `postgresql@18` is installed, so `rehearse:deploy` ran against a throwaway cluster.

**This PR changes no code.** It adds this report and 12 screenshots in [`release-candidate-3/`](release-candidate-3/).

## Verdict

**Go** for deploying `8e09d08` to **AnOnL.fun** (`https://anonl.fun`).

- Every gate command passes.
- The upgrade rehearsal from production `8f7b95e` passes both scenarios on real PostgreSQL.
- All 13 cards render keyless and keyed, at 1440×900 and 390×844, with nothing clipped and the CoinGecko credit and app-computed disclaimer wherever they belong.
- The judge path is clean in Chrome and WebKit: no horizontal overflow and no console errors.
- No `[figure removed]`, `[unverified]` or `gateway-prose-note` appears anywhere on the deterministic path, so #127 did not change deterministic replies.
- No secret name or key value appears in the client bundle or the server logs.

No defects were found that need a code change. The four observations below are polish or tooling items, not release blockers.

## Gate

| Command | Result |
| --- | --- |
| `bun test` | **PASS**: 1115 pass, 10 skip, 0 fail, 27876 `expect()` calls (1125 tests, 113 files). |
| `bun run typecheck` | **PASS** (exit 0). |
| `bun run lint` | **PASS** (exit 0). |
| `bun --no-env-file run build` | **PASS** (exit 0). |
| `bun run smoke` | **PASS**: `26 ok, 0 FAIL`. Includes the official MCP SDK handshake (`Client.connect`, `ping`, `tools/list` with all 8 tools, `tools/call` on each tool, and `anonl_token_dossier (query)`). |
| `bun run qa` | **PASS** (exit 0): 52 `ok` steps and 21 `PASS` lines, including the launchpad-drawer credit check. Embedded keyless grounding: 40 traced / 130 app-computed / 209 saved, **0 untraced**, findings none. |
| `bun run qa:freetext` | **PASS**: 284/284. |
| `bun run qa:grounding` | **PASS**: 40 / 130 / 209 traced / app-computed / saved, **0 untraced**, findings none, 1 upstream call recorded. |
| `bun run qa:docs` | **PASS**: 54 Markdown files checked on `8e09d08`, 0 broken references. With this report added: 55 files, 0 broken references. |
| `bun run qa:faults` | **PASS** (exit 0): 195 `ok` cells, 0 `FAIL`. `docs/qa/FAULT_DRILL.md` was reverted afterwards (`git checkout`). |
| `bun run rehearse:deploy -- --build --old 8f7b95e` | **PASS**: "old 8f7b95e -> current 8e09d08; scenarios runtime, schema". In each scenario, `check:deploy` write mode `--expect-samples --expect-postgres` returned `31 ok, 0 FAIL, 0 skipped`, and the server logs had no error lines. Release check 2's `cid/fingerprint changed` mismatch on `--old 8f7b95e` no longer occurs. |

Extra keyed runs against `:4061`:

| Command | Result |
| --- | --- |
| `bun run qa:freetext -- --base http://localhost:4061` | **PASS**: 284/284. |
| `bun --no-env-file scripts/mcp-sdk-client.ts --base http://localhost:4061` | **PASS**: `26 ok, 0 FAIL`. `anonl_token_dossier (query)` returns `choose_mint`. |
| `bun --no-env-file scripts/check-deploy.ts --base http://localhost:4061` | **PASS**: `28 ok, 0 FAIL` (writes enabled, local store). |

## Card sweep

`node scripts/qa/card-sweep.mjs <base> <outdir> <label> <WxH>` ran four times: keyed 1440×900, keyed 390×844, keyless 1440×900 and keyless 390×844. Each run recorded 13 cards, 0 errors, 0 clipped labels and 0 console errors. The raw JSON and PNGs are not committed (same practice as [CARD_LABELS.md](CARD_LABELS.md)).

| Card | Keyed | Keyless | CoinGecko credit → `https://www.coingecko.com` | App-computed disclaimer |
| --- | --- | --- | --- | --- |
| Seeded first-screen swap | Live Jupiter quote | Same | 1 ("Cited context:") | Yes |
| `/scan` | LIVE | SAVED SAMPLE · NOT LIVE + capture time | 1 | Yes |
| Inspect (row 1) | LIVE dossier | Text "Not looked up: live CoinGecko data is unavailable", no figures | Keyed 1, keyless none (no figures) | Keyed yes |
| `/token moodeng` | LIVE candidates | Text "Not searched: …", no figures | Keyed 1, keyless none | Keyed yes |
| `/token WIF` | LIVE (top traders now present) | SAVED SAMPLE · NOT LIVE | 1 | Yes |
| `/scout` | LIVE | SAVED SAMPLE · NOT LIVE + note | 2 (log + scorecard) | Yes |
| `/rwa CRCL` | "Live Solana tape · top issuer mint" | "Saved sample, not live" + tape note | 2 (card + tape) | Yes |
| `/swap 0.5 SOL to USDC` | Live Jupiter quote | Same | None, "No CoinGecko data on this card" | Yes |
| `/chart SOL 7d` | LIVE badge | SAVED SAMPLE · NOT LIVE badge + note | 1 | Yes |
| `/vault` | "Saved sample balances" | Same | None (no CoinGecko data) | None (no derived figure) |
| `/recap` | "Illustrative sample" | Same | None, "No CoinGecko data on this card" | Yes |
| `/bin` | "Saved Solana orderflow sample" | Same | None (no CoinGecko data) | Yes |
| `/launch` | "Sample launch · preview" | Same | 1, scoped "Saved 2026-12-05 quote price:" | Yes |

All of this matches [CARD_LABELS.md](CARD_LABELS.md) after #124 and #127. The keyless word "unavailable" appears only in the intended freshness notes ("live CoinGecko data is unavailable"). No "Chart unavailable" stub and no unknown-card fallback appears anywhere.

**What I looked at myself.** I opened the captures, not just the JSON. For cards taller than the viewport, the sweep's element screenshot has the composer painted over the lower part of the card, so the footer cannot be seen (see observation 1 and [`12-card-sweep-capture-artifact-1440.png`](release-candidate-3/12-card-sweep-capture-artifact-1440.png)). For those cards I took viewport screenshots with the card scrolled to its end, in Chrome and WebKit, keyed and keyless, at 1440 and 390:

- `/scan`, Inspect, `/token popcat`, `/scout`, `/rwa CRCL`, `/chart` 7d and 30d, `/swap 1 SOL to USDC`.
- `/vault`, `/recap`, `/bin`, `/launch`, `/token WIF`.

Each footer shows the "Data by CoinGecko API" link (href checked) and "App-computed — not a CoinGecko field." where the table above says it should. Nothing is clipped at 390 px.

## Judge path

**Scripted walk.** `node scripts/qa/judge-walk.mjs` ran in six configurations:

- Chrome 1440 keyed and keyless.
- WebKit 1440 keyed and keyless.
- WebKit 390 keyed.
- Chrome 390 keyless.

Every step completed. `horizontalOverflow` was false on every step and no element overflowed. Console errors: `[]` in all six runs. The guest terminal (`help`, `streams`, `tail`) printed the saved-sample help, the sample telemetry, and "Unlock the Board first to run live commands." for `tail`. Keyed replies took 70–1900 ms (the slowest was `/token WIF` on WebKit).

**By hand.** A Playwright script (Chrome and WebKit, 1440 and 390, keyed and keyless) covered:

- First screen.
- `/scan`, then Inspect on row 1.
- `/token popcat`. Keyed: 5 candidates with mints and the credit. Keyless: "Not searched", no figures.
- `/scout` and `/rwa CRCL`.
- `/chart SOL 7d`, then the 30d tab. The `aria-label` changed from "7d … change -18.19%" to "30d … change -32.85%", `aria-selected` was true, and the badge stayed LIVE keyed and SAVED SAMPLE keyless.
- `/swap 1 SOL to USDC`: live Jupiter quote, "No CoinGecko data on this card", disclaimer present.
- The launchpad drawer: footer shows "Saved 2026-12-05 quote price: Data by CoinGecko API" linking to `https://www.coingecko.com`, plus "App-computed — not a CoinGecko field.".
- The guest Board and terminal.

**#127 on the deterministic path.** After every reply in each run, I checked the whole DOM:

- 0 `[data-testid="gateway-prose-note"]` elements.
- No `[figure removed]` and no `[unverified]`.
- No unknown-card text.
- No horizontal overflow.

The judge-walk reply texts (all steps, six runs) were checked for the same strings, with none found. The SSE for `/token sol` (checked with curl) carries `data-chat-source: "deterministic"`.

## MCP

- `bun --no-env-file scripts/mcp-agent-audit.ts --base http://localhost:4062` (keyless): **`77 ok, 0 FAIL`**. Release check 2's single failure was a keyless-only case run against a keyed server; run keyless, it passes.
- Official SDK handshake through `bun run smoke`: `26 ok, 0 FAIL` (see Gate). The same SDK client passed against the keyed server.

## Secret hygiene

**Client chunks.** I grepped every file under `.next/static` from the final build:

| Searched for | Files |
| --- | --- |
| `COINGECKO_API_KEY` | 0 |
| `CDP_API_KEY_ID` | 0 |
| `CDP_API_KEY_SECRET` | 0 |
| `PRIVY_APP_SECRET` | 0 |
| `KEEPER_SOLANA_PRIVATE_KEY` | 0 |
| `DATABASE_URL` | 0 |
| `VERCEL_OIDC_TOKEN` | 0 |
| `RAW_BIN_VAULT_KEY` | 0 |
| First 8 characters of the real CoinGecko key | 0 |
| Full real CoinGecko key (`.next/static` and `.next/server`) | 0 |
| `CG-…`, `sk-…`, `postgres://…@` patterns | 0 |
| `AI_GATEWAY_API_KEY` | 1 (name only, see observation 3) |

**Server logs.** Both servers logged 6 lines each: the startup banner only. No errors, no warnings, no key. The real key value appears in none of my logs.

## Defects

### Fixed

None. No change was needed.

### Open observations (not blockers)

1. **`scripts/qa/card-sweep.mjs` captures of tall cards** (tooling only). When a card is taller than the viewport, `card.screenshot()` composites the chat composer and chip bar over the lower part of the card. In the 1440 run this hides the footer of `/scan`, Inspect, `/token WIF`, `/scout` and `/rwa CRCL`; at 390 it also hides the footer of `/vault` and `/bin`. The page itself is fine: the feed scrolls above the composer (viewport captures 02, 06, 09). The JSON (credits, disclaimer, clipping) reads the DOM and is still correct. A fix would be to capture tall cards as scrolled viewport frames. Left alone because it is not a product defect.
2. **`/token sol` stub card heading.** Below the correct text ("SOL is Solana's native coin, so there is no token dossier for it …"), the reply also shows the `tokenDossierUnavailableSpec()` stub: "Token dossier unavailable / No valid Solana mint address in this message" ([`10-keyless-token-sol-chromium-1440.png`](release-candidate-3/10-keyless-token-sol-chromium-1440.png)). This is unchanged since the final judge rehearsal (#122, `judge-rehearsal-final/09-keyed-token-sol-1440.png`) and comes from #118 (`src/lib/ai/agent.ts`, `intent.tokenCatalogTicker` branch). "No valid mint address" is a slightly odd subtitle for SOL. Product polish only.
3. **AI Gateway provider code in a client chunk.** `.next/static/chunks/1kuvzwcoqhrr3.js` (531 KB) contains the AI SDK gateway provider, including the env-variable *name* `AI_GATEWAY_API_KEY` in its `loadSetting` call. No value is inlined: Next only inlines `NEXT_PUBLIC_*`. This name is not one of the AGENTS.md section 4 secrets, and the chunk is not referenced from any prerendered page. It is a bundle-size question, not a leak.
4. **Ports outside 4061–4065.** The servers I started used only 4061 and 4062. Some gate scripts start their own servers on ports they choose and cannot be told otherwise: `bun run smoke` uses a fixed `3005`, and `qa`, `qa:grounding`, `qa:faults` and `rehearse:deploy` allocate free loopback ports.

## Not checked

- Production (`https://anonl.fun`) and Vercel previews. No deploy and no production database.
- Live AI Gateway model replies. No gateway credentials were used, so the gateway branch of #126 and #127 is covered only by its unit tests (in `bun test` above).
- Real Privy login, wallet signing, x402 settlement, the unlocked Board with a real grant, and `$ANONL` mint gating. Only the guest Board and terminal were checked.
- Keyed `qa:grounding` with `--record-port`, `test:pg`, and the two-instance scout run. Release check 2 covered these. `rehearse:deploy` exercised Postgres this time.
- Firefox and real phones. 390×844 was emulated in Chrome (mobile emulation) and WebKit.
- An axe pass beyond what `bun run qa` runs.
