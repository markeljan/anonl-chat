# RC2 leftovers: honesty gaps closed after release-candidate check 2

Branch `markeljan/rc2-leftovers`, from `origin/main` at `48be1bb`. Closes the open observations in
`docs/qa/RELEASE_CANDIDATE_2.md` ("Defects left / product observations" 1, 3 and 5) and the two
token-search review notes. Each fix has a test that fails on `48be1bb` and passes on this branch; no
existing assertion was removed or loosened.

| # | Item | Outcome |
| --- | --- | --- |
| 1 | Board Data Streams badge honesty | Fixed |
| 2 | Token search: upstream-failure wording | Fixed |
| 3 | Token search: thin-volume marker | Fixed |
| 4 | Grounding: `TokenSearchCard` case + `ChartCard` `<title>` SSR warning | Fixed |
| 5 | `rehearse-deploy --old 8f7b95e` Raw Bin fingerprint assertion | Fixed |

## 1. Data Streams badge honesty (fixed)

- **Cause:** `DataStreamsPanel` set `status: "live"` on every SSE `stream_tick`, while the synthetic
  rotation ticks are stored as `cached` (which `/api/board/health` and the terminal `streams` command
  report).
- **Fix:** `emitStreamTick` now puts the stored `status` in the event payload. The panel applies ticks
  through `applyStreamTick` (`src/components/board/stream-health.ts`), which takes the status the
  event carries. A tick with no status keeps the row's previous status, so a tick alone never
  shows "live". The header badge is about the SSE connection, not the data, so it now reads
  `connected` instead of `live`.
- **Test:** `src/components/board/stream-health.test.ts` (2 of 5 fail on `48be1bb`).
- **Browser check (keyless `next start`, headless Chrome via Playwright, real Board grant from
  starter credits signed by a throwaway local key; nothing on chain):** after two rotation ticks the
  panel rows and `GET /api/board/health` matched exactly, with every row `cached` and none `live`.
  The header read `connected`. `streams` reads the same `/api/board/health` data
  (`src/lib/board/terminal-commands.ts`).

  ```
  panel : CoinGecko Pro — Solana Onchain 1/min cached | CoinGecko RWA Analytics 1/min cached | x4o2 FOMO Tape 1/min cached | x4o2 Pump Feed 1/min cached | … 0/min cached
  health: CoinGecko Pro — Solana Onchain 1/min cached | CoinGecko RWA Analytics 1/min cached | x4o2 FOMO Tape 1/min cached | x4o2 Pump Feed 1/min cached | … 0/min cached
  ```

## 2. Token search: upstream-failure wording (fixed)

- **Cause:** `searchSolanaTokens` returned the same `unavailable` result for "no API key" and for "a
  keyed server's CoinGecko call failed", so both used the keyless text ("no live CoinGecko data on
  this server").
- **Fix:** the `unavailable` result now carries `cause: "no_key" | "upstream"`. Upstream covers a
  network error, 5xx, 429, a cached failure and the open shared 429 breaker. On upstream failure,
  chat and MCP `anonl_token_dossier` `query` answers say: *CoinGecko did not answer the search for
  "…" (the data source returned an error or did not respond / rate limit reached), so no candidates
  are shown. This says nothing about whether the token exists. Try again in a minute, or send
  /token with the token's mint address.* The chat stub reads "Not shown: CoinGecko did not answer
  this search. Try again" and does not offer the saved-sample button.
- **Decision:** no new `reason` value. MCP keeps `reason: "live_unavailable"` (its output schema and
  the schema test are unchanged), and only `message` differs. The tool description now says that
  `live_unavailable` can also mean the upstream did not answer. Keyless wording is unchanged.
- **Tests:** a new describe block in `src/lib/coingecko/token-search.test.ts` (6 fail on `48be1bb`).
  It covers 5xx, network error, cached failure, open 429 breaker, chat on a keyed server and MCP on
  a keyed server. Two existing `toEqual` expectations gained the `cause` field.
- **Live:** a keyed `next start` with its CoinGecko base URL on a closed loopback port answered MCP
  `query: "moodeng"` and chat `/token moodeng` with the new wording.

## 3. Token search: thin-volume marker (fixed)

- **Rule (app-computed):** a pool that states **$100K or more liquidity but traded under 0.01% of it
  in 24h** does not count. This is in addition to the existing rule (over $10M stated, under 1%
  traded). A token whose pools all fail one rule or the other gets the existing `liquidityUnbacked`
  mark and is listed last. If a token has a counted pool, that pool is its deepest pool.
  Constants: `THIN_VOLUME_MIN_LIQUIDITY_USD`, `THIN_VOLUME_MAX_VOLUME_SHARE` and
  `isThinVolumePool` in `src/lib/ai/token-search-card.ts`.
- **Decision:** the existing "unbacked" treatment was used instead of a milder note. A pool at
  0.01% turnover is not a real market, and a second note would add a new field to the MCP output.
- **Stated rule:** `TOKEN_SEARCH_RANKING_RULE` now names both rules key for key ("$100K or more
  liquidity", "under 0.01% of it in 24h"), and its schema cap went from 600 to 700 characters. The
  card's mark says which rule applied. "App-computed — not a CoinGecko field." stays on the card.
  The search still makes exactly one CoinGecko call, MCP still has eight tools, and results still
  show at most five candidates.
- **Tests:** a new describe block in `src/lib/coingecko/token-search.test.ts` covers the live Bonk
  shape, the boundary at exactly 0.01%, the under-$100K exemption, the stated rule and the card
  text (3 fail on `48be1bb`).
- **Live (keyed server, 2026-12-08):** `query: "bonk"`: the second "Bonk" `BonkUg9t…` (stated
  $1.73M, 24h volume $0.63) is now marked and listed last, below the real `DezXAZ8z…` Bonk.
  `query: "popcat"`: the $216M / $54 copy is still marked as before, and nothing else changed.

## 4. Grounding: TokenSearchCard + ChartCard `<title>` (fixed)

- `scripts/grounding/cases.ts` has two new cases: `chat-token-search-popcat` (`/token popcat`) and
  `mcp-token-search-popcat` (`anonl_token_dossier {query: "popcat"}`). `render.tsx` now renders
  `TokenSearchCard`. `sources.ts` declares the unbacked/thin-volume thresholds and
  `TOKEN_SEARCH_MAX_CANDIDATES` as rule constants, and `poolsInResults`, `sameTickerCount` and
  `totalCandidates` as app-computed counts. The claim-word check no longer reads the DEX id
  `pump-fun` as "pump".
- `ChartCard`'s SVG `<title>` is now a single template string (a one-line change), so React no
  longer warns about array children.
- **Tests:** `scripts/grounding/token-search-grounding.test.ts` traces every figure of a rendered card
  and its reply to the recorded `/onchain/search/pools` fixture with zero findings (it fails on
  `48be1bb`: no renderer and no case). `src/components/cards/chart-card-ssr.test.ts` checks that no
  `<title>` warning is logged (it fails on `48be1bb`).
- **Runs:** keyless `bun run qa:grounding`: all 27 cases ok, findings none, no React warning in the
  log. Keyed run through the recorder (`--base` + `--record-port`, 63 upstream calls):
  `chat-token-search-popcat` live traced=20 app_computed=24 untraced=0, `mcp-token-search-popcat`
  live traced=12 app_computed=19 untraced=0, findings none.

## 5. `rehearse-deploy --old 8f7b95e` (fixed)

- **Cause:** the script expected every old drop to keep its public `keyFingerprint`. Drops sealed by
  `8f7b95e` are `hmac-sha256-v2`, and `publicView` omits the fingerprint for them by design.
- **Fix:** `scripts/rehearse/bin-expectation.ts` reads the scheme from the **old build's own cid**
  (`vault-v2-<64 hex>` means v2), not from the new build's answer. A v2 drop must not expose
  `keyFingerprint` and must report `commitmentScheme: "hmac-sha256-v2"`. A legacy drop must keep its
  fingerprint.
- **Test:** `scripts/rehearse/bin-expectation.test.ts` (fails on `48be1bb`: the module does not
  exist).
- **Runs (Homebrew Postgres):** `--old 8f7b95e` passed, both scenarios, and reported "found,
  hmac-sha256-v2 drop". The default `--old 3282e3f` passed, both scenarios, and reported "found,
  legacy drop". `check:deploy` was 31 ok, 0 FAIL in each run.

## Not in scope / unchanged

- RC2 observations 2 (per-isolate health counters), 4 (keyless-only QA assertions against a keyed
  server) and 6 (`GET /api/mcp` without `Cache-Control`) are design notes, not defects, and are
  left as documented in `RELEASE_CANDIDATE_2.md`.
- `docs/submission/**`, `README.md` and `docs/AGENT_SCOUT.md` were not edited. `src/lib/agents/skill-doc.ts`
  still quotes the keyless `live_unavailable` example, which is still accurate.

## Gates (all on this branch)

- `bun test`: 980 tests across 106 files, 0 fail
- `bun run typecheck`, `bun run lint`, `bun run build`: pass
- `bun run qa`: pass (exit 0)
- `bun run qa:freetext`: 275/275 passed, including 33/33 token-search cases
- `bun run qa:faults`: pass (exit 0); `docs/qa/FAULT_DRILL.md` restored with `git checkout` afterwards
