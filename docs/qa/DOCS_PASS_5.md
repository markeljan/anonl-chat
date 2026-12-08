# Docs pass 5: first-minute readability and post-#115–#117 truth sync (2026-12-08)

Docs-and-deck pass on branch `markeljan/docs-pass-5` (branched from `origin/main` at `af5d8a6`, containing PRs `#115`, `#116` and `#117`). No files under `src/**`, `scripts/**`, `public/**`, `docs/AGENT_SCOUT.md`, or `docs/submission/media/anonl-fun-demo.*` were modified.

- **Read-only production check (2026-12-08):** `curl -s https://anonl.fun | grep -c 'lg:min-h-7'` printed `0`, confirming `https://anonl.fun` still serves the 2026-12-07 build (about `8f7b95e`). Zero writes were made to production, zero `.env*` files were read, and no deploy or on-chain action was run.
- **Attribution & disclaimers:** All CoinGecko data is credited **Data by CoinGecko API** ([coingecko.com](https://www.coingecko.com)). Derived checks (red flags, scout diffs/scorecard, NYSE session splits, token-search order and unbacked/thin-volume marks, fee splits) carry **App-computed — not a CoinGecko field.**

---

## 1. Before / after word counts

Measured with Python (`len(text.split())` for words, `len(text)` for paste-ready character counts) before and after editing:

| Section | Before | After | Change |
| --- | ---: | ---: | ---: |
| `README.md` opening (above `## Run locally`) | 1,968 words (15,005 chars) | 1,262 words (10,300 chars) | **-706 words (-35.9%)** |
| `docs/submission/SUBMISSION.md` `"Anything Else?"` | 193 words (1,274 chars) | 145 words (1,061 chars) | **-48 words (-24.9%)** |
| `docs/submission/JUDGING.md` opening (above `## Criteria and evidence`) | 361 words (2,345 chars) | 224 words (1,644 chars) | **-137 words (-38.0%)** |
| `docs/submission/PITCH.md` (full) | 842 words (5,803 chars) | 741 words (5,574 chars) | **-101 words (-12.0%)** |

Recounted paste-ready fields in [SUBMISSION.md](../submission/SUBMISSION.md) (synced with [CHECKLIST.md](../submission/CHECKLIST.md)):

| Field | Before (chars) | After (chars) | PR numbers / SHAs inside paste block |
| --- | ---: | ---: | --- |
| Link to Your Submission (`link`) | 39 | 39 | none |
| Anything Else? (`otherInfo`) | 1,274 | 1,061 | none; deployed SHA `8f7b95e` only |
| 1. Public GitHub repository | 39 | 39 | none |
| 3. One-line pitch | 771 | 745 | none |
| 3. Short description | 1,062 | 896 | none |
| 3. Long description | 7,930 | 7,642 | none |
| 4. Role of CoinGecko API | 9,941 | 10,404 | none; deployed SHA `8f7b95e` only |
| 5. How your project uses Solana | 2,828 | 2,828 | none |
| 7. Feedback on building with CoinGecko API | 1,743 | 1,743 | none |

All nine social drafts in [SOCIAL.md](../submission/SOCIAL.md) were also recounted by script and verified ≤ 280 characters (`1/` 211, `2/` 248, `3/` 225, `4/` 262, `5/` 238, `6/` 277, `7/` 238, single post 238, hackathon reply 271).

---

## 2. Sentences moved to `docs/qa/PRODUCTION_CHECK.md`

To remove internal PR-number clutter (`#93`–`#114`) and repeated "what production does not have yet" walls from judge-facing openings while deleting zero facts, the following PR-by-PR detail sentences were consolidated into the single table under [`docs/qa/PRODUCTION_CHECK.md#production-and-main`](PRODUCTION_CHECK.md#production-and-main) (extended through `#115`–`#117`) and replaced in each judge doc by one short plain-English live-vs-`main` statement with a single link:

1. **`README.md` (former line 42):** `"anonl.fun still serves the 2026-12-07 build (about 8f7b95e; re-checked read-only on 2026-12-08), so everything merged after it (#93–#114) is on main only and runs locally until the next deploy: phone layout fixes and 40 px phone tap targets (#93, #109), expanded free-text router handling (#97, #101), second security audit hardening (#99), read-through scout re-checks (#100), post-hydration loading and Privy on demand (#102, #104), outside-agent MCP audit fixes, output schemas and dossier GT Score (#105–#108), token search by name or ticker (#110, #112), Board + Terminal fixes (#111), and live token card contrast and SSE/MCP header fixes (#114)."` — plus the repeated `CRON_SECRET` / read-through re-check / local scorecard / deterministic router breakdown.
2. **`README.md` (former line 17):** Root commit SHA `f8efb05` moved out of the first screen to the bottom provenance line of `README.md` (still documented in `README.md` for Superteam Earn eligibility; zero SHAs remain in the first screen).
3. **`docs/submission/SUBMISSION.md` (former line 28, Honest scope):** `"Everything merged after that (#93–#114) is on main and runs locally, but is not live on anonl.fun until the next deploy: phone layout fixes and 40 px phone tap targets (#93, #109), expanded free-text router handling (#97, #101), second security audit hardening (#99), read-through scout re-checks (#100), post-hydration loading and Privy on demand (#102, #104), the outside-agent MCP audit fixes and output schemas (#105–#108, including the dossier's GT Score), token search by name or ticker (#110, #112), the Board + Terminal fixes (#111), and live token card contrast and SSE/MCP header fixes (#114)."`
4. **`docs/submission/SUBMISSION.md` (former line 55, `"Anything Else?"`):** `"Features merged since then (#93-#114: token search by name or ticker, read-through scout re-checks, outside-agent MCP audit fixes and output schemas, dossier GT Score, post-hydration loading and Privy on demand, phone tap targets, Board + Terminal fixes, live token card contrast and SSE/MCP headers) are on main and run locally, not on anonl.fun until the next deploy."` and the film commit SHA `48be1bb`.
5. **`docs/submission/SUBMISSION.md` (former line 152, Field 4):** Removed internal `(PR #110, #112)` parenthetical from the paste-ready form field.
6. **`docs/submission/JUDGING.md` (former line 5, opening):** `"Features merged after that deploy (#93–#114: phone layout and 40 px tap targets, expanded free-text routing, security hardening, read-through scout re-checks, post-hydration loading and Privy on demand, outside-agent MCP audit fixes and output schemas, dossier GT Score, token search by name or ticker, Board + Terminal fixes, and live token card contrast and header fixes) run on a local build of main and are not on anonl.fun until the next deploy."`
7. **`docs/submission/PITCH.md` (former line 41, Limits):** `"It does not have the phone layout fixes from #93, PR #97/#101 router additions, PR #99 security hardening, read-through scout re-checks (#100), PR #102 post-hydration loading of Privy and closed dialogs, anything merged since (#104 Privy on demand, #105–#108 MCP audit fixes and the dossier's GT Score, #109 phone tap targets, #110/#112 token search by name or ticker, #111 Board + Terminal fixes, #114 live token card contrast and SSE/MCP headers), the optional scout tick (no CRON_SECRET), or model-backed chat (deterministic router)."`
8. **`docs/submission/SOCIAL.md` (former line 5):** Replaced the repeated `#93–#114` PR-by-PR list with a plain-English summary linking to `PRODUCTION_CHECK.md#production-and-main`.

In addition, `README.md`, `SUBMISSION.md`, `JUDGING.md` and `PITCH.md` now lead with the core loop (`/scan` → `/token` by mint or by name → `/scout` log with then-vs-now) and frame the secondary rooms (`#rwa-stocks`, cited Blinks, Raw Bin, x402 Board + guest terminal, `$ANONL` launchpad) as secondary in one or two sentences.

---

## 3. Untrue or stale items fixed after `#115`, `#116` and `#117`

| # | Item | What was untrue or stale | Fixed in | Source / command |
| --- | --- | --- | --- | --- |
| 1 | Token-search thin-volume rule (`#115`) | Docs described only the over-$10M / under-1% 24h volume rule and omitted the second rule (`$100K` or more liquidity with under `0.01%` traded in 24h), and `LONG_TAIL.md` did not note that the unlisted `$1.73M` / `$0.63` Bonk copy is now marked `liquidityUnbacked: true`. | `README.md`, `SUBMISSION.md`, `JUDGING.md`, `PITCH.md`, `LONG_TAIL.md`, `COINGECKO.md`, `AGENT_DEMO.md`, `SOCIAL.md`, `CHECKLIST.md`, `PRODUCTION_CHECK.md`, `deck/deck.html` (slide 4), `deck/CLAIMS.md` | `TOKEN_SEARCH_RANKING_RULE` & `isThinVolumePool` in `src/lib/ai/token-search-card.ts:19-29`; `isUnbacked` in `src/lib/coingecko/token-search.ts:117-122`; `docs/qa/RC2_LEFTOVERS.md:59-79` |
| 2 | Keyed token-search upstream-failure wording (`#115`) | Docs stated only the keyless `"Live token search is unavailable"` message for `live_unavailable`, omitting that on a keyed server whose CoinGecko search fails, chat and MCP now answer `"CoinGecko did not answer the search…"` and ask to retry (keeping MCP `reason: "live_unavailable"`). | `README.md`, `SUBMISSION.md`, `JUDGING.md`, `PITCH.md`, `LONG_TAIL.md`, `COINGECKO.md`, `AGENT_DEMO.md`, `PRODUCTION_CHECK.md`, `deck/deck.html` (slide 10), `deck/CLAIMS.md` | `tokenSearchUpstreamFailedMessage` in `src/lib/ai/token-search-card.ts:137-139`; `src/lib/agents/mcp.ts:646` |
| 3 | Board Data Streams badge honesty (`#115`) | `docs/qa/BOARD_TERMINAL.md` row 8 still stated `DataStreamsPanel` shows `live`; `AGENTS_AND_STORAGE.md`, `CHECKLIST.md`, `PRODUCTION_CHECK.md` and deck slide 10 did not document that rows display the status carried by each `stream_tick` (e.g. `cached`, matching `/api/board/health`) and the header badge reads `connected`. | `docs/qa/BOARD_TERMINAL.md`, `docs/AGENTS_AND_STORAGE.md`, `docs/submission/CHECKLIST.md`, `docs/qa/PRODUCTION_CHECK.md`, `deck/deck.html` (slide 10), `deck/CLAIMS.md` | `src/components/board/DataStreamsPanel.tsx:27, 57, 85`; `src/components/board/stream-health.ts:19`; `docs/qa/RC2_LEFTOVERS.md:16-36` |
| 4 | `bun test` count | `SOCIAL.md` stated `951` passing (`961` across `102` files at `48be1bb`); deck slide 9 and `CLAIMS.md` stated `939` passing (`949` across `100` files at `f204f91`); `README.md`, `SUBMISSION.md`, `JUDGING.md`, `PITCH.md` and `CHECKLIST.md` lacked current counts. | `README.md`, `SUBMISSION.md`, `JUDGING.md`, `PITCH.md`, `SOCIAL.md`, `CHECKLIST.md`, `deck/deck.html` (slide 9), `deck/CLAIMS.md` | `bun test` at `af5d8a6`: `970 pass, 10 skip, 0 fail`, `26953 expect() calls`, `Ran 980 tests across 106 files.` |
| 5 | `bun run qa:freetext` count | `JUDGING.md` cited `48be1bb`; deck slide 9 omitted `qa:freetext`. Re-measured on `af5d8a6`. | `README.md`, `SUBMISSION.md`, `JUDGING.md`, `PITCH.md`, `CHECKLIST.md`, `PRODUCTION_CHECK.md`, `deck/deck.html` (slide 9), `deck/CLAIMS.md` | `bun run qa:freetext` at `af5d8a6`: `275/275 passed, 0 failed` (`91` tuned + `48` round-2 + `103` round-3 + `33` token-search) |
| 6 | `bun run qa:grounding` case count (`#115`) | `JUDGING.md` line 39 still stated `25 deterministic chat, MCP and scout answers` from 2026-12-07; `#115` added `chat-token-search-popcat` and `mcp-token-search-popcat` (`27` cases total). | `JUDGING.md`, `SUBMISSION.md`, `PRODUCTION_CHECK.md`, `deck/deck.html` (slide 9), `deck/CLAIMS.md` | `bun run qa:grounding` keyless at `af5d8a6`: `27/27` ok, `0` untraced, `0` findings (`RC2_LEFTOVERS.md:95-98` for keyed 27-case run) |
| 7 | Film length (`#117`) | Verified no current doc or slide says `2:40` or `2:39` outside historical reports (`COLD_READ_4.md`, `JUDGE_COLD_READ.md`) and `DEMO_VIDEO.md` line 47 ("Compared with the previous take"). Added explicit `2:45, captioned` on deck slide 11. | `deck/deck.html` (slide 11), `deck/CLAIMS.md` | `docs/submission/DEMO_VIDEO.md:1, 17` (`2:45`, `165.0 s`) |
| 8 | `/token <catalog ticker>` lane boundary | `docs/LONG_TAIL.md` line 76 previously described catalog tickers (`SOL, USDC, BONK, JUP, WIF`) keeping their earlier chat answers; removed that clause so this PR makes no claim about `/token <catalog ticker>` while the `token-ticker` lane updates it. | `docs/LONG_TAIL.md` | Lane boundary (`token-ticker` owns `/token WIF` chat behavior) |

---

## 4. Deck rebuild & slide inspection

- Rebuilt with `node scripts/deck/build.mjs`: `11 slides · 11 PNGs in docs/submission/media/deck · docs/submission/media/anonl-fun-deck.pdf 3.79 MB` (built-in overflow and safe-area check passed with 0 errors after tightening slide 4's left column).
- Rendered changed PDF pages (`4`, `9`, `10`, `11`) via `pdftoppm -png -r 120` and visually inspected all four images: zero overflow, zero clipped text, crisp margins and readable attribution/disclaimer tags.
- Every claim on every slide has a mapped source in [deck/CLAIMS.md](../submission/deck/CLAIMS.md).

---

## 5. Verification gates

Run on `markeljan/docs-pass-5` (after all edits):
- `bun run qa:docs` — 48 Markdown files checked, 0 broken references.
- `bun test` — `970 pass, 10 skip, 0 fail`, `26953 expect() calls`, `Ran 980 tests across 106 files.`
- `bun run qa:freetext` — `275/275 passed, 0 failed` (`91` tuned + `48` round-2 + `103` round-3 + `33` token-search).
- `bun run qa:grounding` — `27/27` ok, `0` untraced, `0` findings.
- `bun run typecheck` — exit 0.
- `bun run lint` — exit 0.

---

## 6. Anything left

- **Production redeploy (human / owner):** `https://anonl.fun` still serves the 2026-12-07 `8f7b95e` build (`curl -s https://anonl.fun | grep -c 'lg:min-h-7'` → `0`). Redeploying `main` (at `af5d8a6` or later) and running `bun run check:deploy -- --base https://anonl.fun --read-only` will bring all `#93`–`#117` features live and allow the `main`-only caveats to be retired.
- **Superteam Earn human-owned form fields:** `SUBMISSION.md` Field 2 (public YouTube, Loom or X URL for the 2:45 walkthrough video, verified in a logged-out browser) and Field 6 (confirmed team X handles), plus optional Tweet Link and regional eligibility confirmation.
- **Out-of-scope files intentionally untouched:** `docs/AGENT_SCOUT.md` (owned by the scout lane), `docs/submission/media/anonl-fun-demo.*` (film is final), `src/**`, `scripts/**`, `public/**`, and dated historical reports (`docs/submission/JUDGE_COLD_READ*.md`, `docs/qa/COLD_READ_4.md`, `docs/qa/RELEASE_CANDIDATE_2.md`, `docs/qa/GROUNDING.md` historical 2026-12-07 tables).
- **`/token <catalog ticker>` chat behavior:** intentionally left undescribed while the parallel `token-ticker` lane updates what `/token WIF` answers in chat; once `token-ticker` merges, document its final behavior in `docs/LONG_TAIL.md` and `docs/submission/SUBMISSION.md`.

## Autopilot follow-up after #118 (2026-12-08)

After `/token <catalog ticker>` merged (#118), the autopilot merged `main` into this branch and changed five sentences: the one-line pitch and short description now say "a name returns candidates by mint" (735 and 886 chars), the long description keeps one dry run against anonl.fun (2026-12-07; no 2026-12-08 dry run is on record) (7,628 chars), field 4 and JUDGING.md name the token-list exception for `/token BONK`, `JUP` and `WIF` (field 4 is 10,497 chars), and LONG_TAIL.md documents it. The lengths in the table above are the earlier ones. Test and free-text counts in the docs and deck are dated at `af5d8a6` and were not re-measured.
