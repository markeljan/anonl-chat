# Fresh-clone README and `RUN_LOCALLY` walkthrough

Keyless stranger walkthrough of **AnOnL.fun** from a brand-new clone of `https://github.com/markeljan/anonl-chat.git` in an empty temporary directory (`/tmp/anonl-fresh-clone-l9k1iZ`), with no `.env*` file copied and no reused `node_modules`. Local servers ran on free ports in `3600–3650` (`3617` for `bun dev`, `3619` for manual `next start`) plus the scripts' own managed servers (`3005` for `bun run smoke`, ephemeral loopback ports for `bun run qa`, `test:pg`, and `two-instance-run.ts`), and every server was stopped after use.

## Environment and cloned revision

| Field | Value |
| --- | --- |
| Date (UTC) | 2026-12-07 |
| Cloned repo & branch | `https://github.com/markeljan/anonl-chat.git` (`main`) |
| Cloned commit | `4430dcbdc4699ee9a30e3b29ca08df4037408835` (`4430dcb`, PR #84) |
| OS / arch | macOS 27.2.1 (Build 26B131), `arm64` |
| Bun | `1.4.5` |
| Node.js | `v26.13.1` |
| Python | `3.15.2` (used by README curl pipes) |
| Git | `2.56.1` |
| PostgreSQL binaries | `initdb (PostgreSQL) 18.7` (Homebrew) |
| Chrome | Google Chrome `158.0.8127.109` (plus Orca embedded browser for fresh-clone visual check) |
| `.env*` files present | `.env.example` only (keyless) |

## Step-by-step results

### Clone, install, and README links

| Step | Command / target | Result | Time | Notes |
| --- | --- | --- | --- | --- |
| Fresh clone | `git clone --branch main https://github.com/markeljan/anonl-chat.git <tmp>` | Pass | 2.78 s | 4,338 objects (53.59 MiB); only `.env.example` present |
| README & `RUN_LOCALLY` links | 43 links in `README.md`, 9 links in `docs/RUN_LOCALLY.md` | Pass | 0.2 s | All local file paths and heading anchors resolved; GitHub `?raw=1` MP4, VTT, and `https://anonl.fun` returned HTTP 200 |
| Install dependencies | `bun install` | Pass | 2.29 s | 943 packages (warm local Bun cache). Printed `Blocked 1 postinstall` (`@reown/appkit`, documented in README) and `[postinstall] Copied wterm.wasm -> public/wterm.wasm` (55,081 bytes). Requires `node` on `PATH` (`postinstall` runs `node scripts/copy-wterm-wasm.mjs`; `next`/`eslint`/`tsc` use `#!/usr/bin/env node`) |
| Start dev server | `PORT=3617 bun dev` | Pass | ~1.1 s | Ready in 162 ms (`next.config.ts` 943 ms). Prints Next.js 16.5.0 `Experiments (use with caution): ⨯ agentUpgrade` (`agentUpgrade: false` prevents dev from rewriting `AGENTS.md`; `git status` stayed clean). Stays in foreground (needs a second terminal for CLI commands) |

### README "Judge quickstart" (production, `B=${B:-https://anonl.fun}`)

| Step | Command | Result | Time | Output vs README |
| --- | --- | --- | --- | --- |
| Swap Action headers | `curl -fsS -D - -o /dev/null "$B/api/actions/swap" \| grep -Ei ...` | Pass | 0.97 s | `access-control-allow-origin: *`, `x-action-version: 2.2.1`, `x-blockchain-ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` — matched |
| Circle RWA snapshot | `curl -fsS "$B/api/rwa/circle-internet-group" \| python3 ...` | Pass | 1.31 s | `Circle Internet Group 11 issuers, 4 on Solana, live` + app-computed NYSE split — matched |
| MCP `tools/list` | `curl -fsS "$B/api/mcp" ... tools/list \| python3 ...` | Pass | 0.15 s | 5 tools (`anonl_register`, `anonl_submit_bin`, `anonl_read_board`, `anonl_create_blink`, `anonl_check_rewards`) — matched |
| Unpaid Board x402 | `curl -sS -o /dev/null -w 'unpaid Board %{http_code}\n' "$B/api/x402/board"` | Pass | 2.63 s | `unpaid Board 402` — matched |

### README "Judge quickstart" (local keyless, `B=http://127.0.0.1:3617`)

| Step | Command | Result | Time | Output vs README |
| --- | --- | --- | --- | --- |
| Swap Action headers | Same curl against `http://127.0.0.1:3617` (and checked `http://localhost:3617` → 200) | Pass | 0.29 s | `2.2.1` and Solana mainnet chain ID — matched |
| Circle RWA snapshot | Same curl against `http://127.0.0.1:3617` | Pass | 0.55 s | `Circle Internet Group 11 issuers, 4 on Solana, saved_sample` + NYSE split — matched |
| MCP `tools/list` | Same curl against `http://127.0.0.1:3617` | Pass | 0.13 s | 8 tools (adds `anonl_scan_pools`, `anonl_scout_log`, `anonl_token_dossier`) — matched |
| Unpaid Board x402 | Same curl against `http://127.0.0.1:3617` | Pass | 0.74 s | `unpaid Board 402` — matched |

### README "Long-tail agent over MCP"

| Step | Command | Result | Time | Output vs README |
| --- | --- | --- | --- | --- |
| Same-shell block 1 → block 2 literal paste | Block 1 (`B=${B:-https://anonl.fun}`) then block 2 (`B=${B:-http://127.0.0.1:3000}`) | **Fail (fixed)** | 0.2 s | `B` stayed `https://anonl.fun`; Python raised `KeyError: 'result'` because production does not serve `anonl_scan_pools` |
| MCP `anonl_scan_pools` (local `B=http://127.0.0.1:3617`) | `tools/call anonl_scan_pools {"mode":"new"}` | Pass | 0.04 s | `Solana pools · saved sample saved_sample good_gt_score` + 6 rows (`ACR / SOL` 0/6 through `FSD / SOL` 1/6) — exact match |
| MCP `anonl_token_dossier` (local) | `tools/call anonl_token_dossier {"mint":"EKpQ...zcjm"}` | Pass | 0.05 s | `Token dossier · saved sample (WIF) saved_sample 48 candles 0 of 6 flags` — exact match |
| MCP `anonl_scout_log` (local) | `tools/call anonl_scout_log {"mode":"new"}` | Pass | 0.05 s | `Scout log · saved sample not_live 0 scans compared, 0 findings, memory`, `outcomes.state: "no_live_data"` — exact match |
| Scout CLI dry-run | `bun run agent:scout -- --base "$B" --once` | Pass | 0.06 s | `8 tools`, `6 rows · saved_sample · as of 2026-12-05T18:30:30Z`, printed `nothing to post.` — matched |

### README "Run locally" and `docs/RUN_LOCALLY.md`

| Step | Command | Result | Time | Output / notes |
| --- | --- | --- | --- | --- |
| Reference agent (read-only) | `bun run demo:agent --read-only --base http://localhost:3617` | Pass | 0.11 s | 5 requests, `Circle RWA · 11 issuers · saved_sample`, `Data by CoinGecko API` — exact match |
| Reference agent (default write mode) | `bun run demo:agent --base http://localhost:3617` | Pass | 0.85 s | 13 steps (`RESULT: ok`), masked session key, quarantined drop `201`, unpaid Board `402` |
| Unit tests | `bun test` | Pass | 14.06 s | 736 pass, 9 skip (Postgres tests), 0 fail across 86 files |
| Typecheck | `bun run typecheck` | Pass | 5.82 s | `tsc --noEmit` exit 0 |
| Lint | `bun run lint` | Pass | 5.22 s | `eslint .` exit 0 |
| Production build | `bun run build` | Pass | 11.28 s | `next build` exit 0, 24/24 static pages |
| Keyless smoke | `bun run smoke` | Pass | 1.09 s | Starts keyless `next start` on `127.0.0.1:3005`, `22 ok, 0 FAIL, 0 skipped` deploy checks + `25 ok, 0 FAIL` MCP SDK checks, stops server |
| Browser QA suite | `bun run qa` | Pass | 76.79 s | Starts keyless `next start` on a free loopback port; runs 7 scripts (`deep-links`, `first-screen`, `room-labels`, `chat`, `dialogs`, `board-panels`, `axe`) in Chrome; all passed. Exceeds 1 minute (not previously noted in `docs/RUN_LOCALLY.md`) |
| `check:deploy` on local `127.0.0.1` (`--read-only`, no `--expect-samples`) | `bun run check:deploy -- --base http://127.0.0.1:3617 --read-only` | **Fail (doc updated)** | 0.16 s | `FAIL Open Graph share image — unexpected image origin` (`localhost:3617` vs `127.0.0.1:3617`); also fails on keyless `next start` (`http://localhost:3619`) because `og:image` defaults to `https://anonl.fun` (404 on old prod) |
| `check:deploy` on local keyless with `--expect-samples` | `bun run check:deploy -- --base http://127.0.0.1:3617 --read-only --expect-samples` (and `3619` `next start`) | Pass | 5.93 s (dev) / ~1 s (prod) | `Summary: 22 ok, 0 FAIL, 0 skipped (read-only, expect-samples)`; write mode with `--expect-samples` also passed (`31 ok, 0 FAIL, 0 skipped`) |
| `check:deploy` on production (`--read-only`) | `bun run check:deploy -- --base https://anonl.fun --read-only` | Expected 12 FAIL | 2.94 s | `7 ok, 12 FAIL` — matches `docs/submission/CHECKLIST.md` (older production build) |
| Real-Postgres integration tests | `bun run test:pg` | Pass | 31.51 s | Throwaway Postgres via `initdb`; 7/7 tests passed; cluster stopped and deleted |
| Two-instance Postgres wiring check (keyless) | `bun --no-env-file scripts/pg/two-instance-run.ts 1` | **Fail before fix / Pass after fix** | 1.42 s | Before fix: exited `1` with 4 failures (`row vundefined scundefined events undefined`) despite header comment stating keyless is a valid wiring check, and default 6 rounds sleeps ~5.5 min with no notice in `docs/RUN_LOCALLY.md`. After fix: exits `0` (`final rows: none; bridge queries 8; failures 0`) |

### Browser check on the fresh clone (`http://localhost:3617`, 1280 × 800, keyless)

Checked in Orca's embedded browser with zero console errors or page errors:

- **First screen (`/`):** `#solana-trenches` with `Saved CoinGecko data` badge, `Seeded room card · live Jupiter quote`, all 10 command chips in the exact README order (`/scan pools`, `/rwa CRCL`, `/swap Blink`, `/chart SOL`, `/scout log`, `/alpha`, `/bin`, `/vault`, `/launch`, `/recap`), **Latest from the scout** strip (`Saved sample`, `captured 2026-12-05 18:30 UTC`, `6 newest Solana pools · 3 flagged* · pool name "ACR / SOL" · liq $575.0K · 0 of 6 flags`, **Run /scan pools**, **Open /scout log**), CoinGecko attribution, and app-computed disclaimer. Verified zero CoinGecko calls on load.
- **`/scan`:** Redirects `307` to `/?q=/scan+new+solana+pools` with `/scan new solana pools` prefilled in the composer. Pressing **Send** renders `Solana pools · saved sample` (`SAVED SAMPLE · NOT LIVE`, `2026-12-05 18:30 UTC`, 6 rows `ACR / SOL` through `FSD / SOL`, `TOKEN GT SCORE: Not in sample`, **Inspect** buttons, **Open scout log**, attribution and disclaimers).
- **Token dossier:** Clicking **Inspect** on the `ACR / SOL` row opens `Token dossier · saved sample (WIF)` with 48 candles, deployer links under `LINKS SUPPLIED BY THE TOKEN DEPLOYER · UNVERIFIED`, and explicit notice that the requested mint (`381E…pump`) was not looked up because live CoinGecko data is unavailable. (Since #88, Inspect on a keyless build shows only the "not looked up" reply with no figures, plus an **Open the saved WIF sample instead** button that opens this sample card.)
- **`/scout`:** Redirects `307` to `/?q=/scout`; pressing **Send** renders `Scout log · saved sample`, `No live scans compared yet.`, six sample pools marked `sample · no figures`, and **Then vs now** reading `No outcomes are tracked without live CoinGecko data, so none are shown.`
- **`/rwa`, `/recap`, `/board`:** `/rwa` prefilled `/rwa circle-internet-group` and rendered `Circle Internet Group (CRCL)` with NYSE split; `/recap` rendered `SOL/USDC (illustrative)` with the `Illustrative sample` badge; `/board` opened `Read-only sample · free` with working `wterm.wasm` guest terminal (`bin list` and `streams` commands answered cleanly).

Fresh-clone screenshots inspected visually (keyless `bun dev` at 1280 × 800):

- [First screen](fresh-clone/first-screen-1280.png)
- [`/scan` pools card](fresh-clone/scan-1280.png)

## Fixes applied

1. **`README.md` (`## Long-tail agent over MCP`):** Changed `B=${B:-http://127.0.0.1:3000}` to `B=http://127.0.0.1:3000 # change the port if you started with PORT=<n>` so running the production curls block (`B=${B:-https://anonl.fun}`) and then the local MCP block in the same shell no longer leaves `B` pointed at `https://anonl.fun` and fails with `KeyError: 'result'`.
2. **`README.md` (`## Judge quickstart` and `## Run locally`) and `docs/RUN_LOCALLY.md`:** Added the missing Node.js `20.9+` and CI Bun `1.4.5` prerequisites (`postinstall`, `next`, `eslint`, and `tsc` all invoke `node`) and noted that curls and `bun run demo:agent` run in a second terminal while `bun dev` stays running.
3. **`docs/RUN_LOCALLY.md`:** Corrected `bun run smoke` (it boots keyless `next start` on port 3005 itself and runs both `check:deploy` and the MCP SDK client), listed all seven `bun run qa` scripts plus its Google Chrome prerequisite and ~1–2 minute runtime, noted `--expect-samples` when running `check:deploy` against a keyless local server, and documented the ~5.5 minute default duration (6 rounds, 65 s apart) vs passing `1` for `scripts/pg/two-instance-run.ts`.
4. **`scripts/pg/two-instance-run.ts`:** Fixed keyless runs (`advanced[mode] === 0`) so they verify that both instances use `postgres` and wrote no row from saved-sample scans (instead of failing on `undefined === 0` and printing `vundefined scundefined events undefined`). Live-key assertions when `advanced[mode] > 0` are unchanged.

## Not verified in this run

- **Other operating systems:** Only tested on macOS `arm64`; Linux and Windows (native or WSL) were not tested.
- **Cold Bun download cache:** `bun install` ran in 2.29 s with a warm global Bun cache; a cold first install over the network will take longer.
- **Keyed / live runs:** No `COINGECKO_API_KEY`, `AI_GATEWAY_API_KEY`, `DATABASE_URL`, `PRIVY_APP_SECRET`, or payment keys were set or read; live CoinGecko scans, live dossiers, live AI Gateway responses, live Neon Postgres persistence, and keyed multi-round `two-instance-run.ts` advances were not exercised here.
- **On-chain / payment actions and deployments:** No wallet signing, Jupiter swap execution, x402 settlement, Raw Bin memo anchoring, or Vercel deployment was performed.
- **Clean-machine without `python3`, Chrome, or Homebrew Postgres:** All three were already installed on this host (`bun run qa` requires Chrome; `bun run test:pg` and `two-instance-run.ts` require Postgres binaries; README curl pipelines use `python3`).
