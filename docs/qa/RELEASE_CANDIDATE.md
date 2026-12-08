# Release-candidate check of `main` (2026-12-07)

**Commit checked:** `f1b9816` (`main` after #104 "load Privy on demand" and #105 "mcp: outside-agent usability audit"). The fixes below are on top of it in this PR.
**Machine:** local Mac, Bun, Chrome (Playwright `playwright-core`), no `.env` loaded (`--no-env-file`). Keyed runs passed only `COINGECKO_API_KEY`.

## Defects found

| # | Where | Defect | Severity | Done |
|---|---|---|---|---|
| 1 | #105 `src/lib/agents/mcp.ts` | `anonl_register` and `anonl_check_rewards` declare `outputSchema.storageBackend` as `enum: ["postgres", "memory"]`, but the agent store returns `"neon_postgres"` whenever `DATABASE_URL` is set. On anonl.fun (which sets it) the official MCP SDK client (`Client.callTool`, Ajv) throws `-32602 Structured content does not match the tool's output schema` for every `anonl_register` call and for `anonl_check_rewards` on any handle not in that instance's memory. Keyless runs (smoke, SDK conformance, audit script) only ever see `"memory"`, so nothing caught it. | **Release blocker** | Fixed: the enum is now `["neon_postgres", "memory"]` (the value the store, `/api/agents/register` and `docs/submission/CHECKLIST.md` already use). `anonl_scout_log` keeps `"postgres"`, which is what its store returns. Regression test in `src/lib/agents/store.test.ts` runs both tools against the mocked Neon store and validates each payload with the SDK's own `AjvJsonSchemaValidator`; it fails on `f1b9816` and passes with the fix. |
| 2 | #104 `privy-loader.ts`, `PrivySolanaProvider.tsx` | A returning visitor (stored Privy session) whose Privy never reports ready saw a disabled "Reconnecting wallet…" button with no time limit. | Medium | Fixed: new `restore-timeout` event after `RESTORE_TIMEOUT_MS` (20 s) clears `returning`; the button becomes an enabled "Connect Solana wallet". A later `ready` still restores the session. Reducer tests added. Verified in Chrome (build with a 25-character placeholder app id, Privy hosts blocked): "Reconnecting wallet…" until +16 s, enabled "Connect Solana wallet" at +20 s; a click then shows "Opening wallet…" and after 20 s returns to the enabled button with the "Wallet could not load" note; a second click does the same, no dialog, no stuck state. |

Checked and fine:

- **#104 error boundary, second click.** With an app id Privy rejects at render (wrong length), click 1 trips the boundary: button stays enabled, "Wallet could not load" note, page intact. Click 2 reloads the bridge once, trips again the same way; no dialog stacking, no stuck state. Reducer test added for the "render error → second click → one queued login" path.
- **#105 callers.** Every argument in README, docs/**, `/skill.md`, `/llms.txt`, onboarding prompts, `scripts/demo-agent.ts`, `scripts/agent-scout.ts`, `scripts/mcp-sdk-client.ts`, `scripts/mcp-agent-audit.ts`, the QA scripts and the chat passes the new validation; no field a caller reads was renamed or removed. `bun run demo:agent --read-only` and the full `demo:agent` (13 steps, `RESULT: ok`) pass against a keyless `next start`; `scripts/agent-scout.ts` completes a dry-run cycle.
- **#105 output schemas vs live data** (official SDK client, which validates `structuredContent`; `COINGECKO_API_KEY` only): `anonl_scan_pools` `new`, `trending` and default (all `live`, 6 rows); `anonl_token_dossier` for six mints from the scan rows plus WIF, wSOL and SAMO (all `found: true`, `live`); `anonl_scout_log` `new` + `trending` three times at +0, +166 s and +239 s (baseline → `changes`, 3 scans compared, outcomes `tracked`, scorecard `observed`); `anonl_read_board`, `anonl_check_rewards`, `anonl_create_blink`, `anonl_submit_bin`. Keyless: the same calls return `saved_sample` or `found: false, reason: live_unavailable` and also validate. Invalid input returns `isError: true` (or `-32602` for a bad dossier `mint`, as documented) without an SDK schema error.
- **#105 `406` on POST.** `200`: curl default (`*/*`), no `Accept` header, `application/json, text/event-stream` (what the SDK transport sends), browser-style `text/html,…,*/*;q=0.8`, `application/json; charset=utf-8`, missing `Content-Type`. `406`: `text/event-stream` only, `text/plain`, `application/json;q=0`. The MCP spec requires clients to list both JSON and SSE, so no spec-following client is refused.

## Commands

Run on `f1b9816` plus the #104 fix (first pass), then again on the PR head (final pass).

| Command | Result |
|---|---|
| `bun test` | first: 891 pass, 10 skip, 0 fail · final: 892 pass, 10 skip, 0 fail |
| `bun run typecheck` | first: pass · final: pass |
| `bun run lint` | first: pass · final: pass |
| `bun --no-env-file run build` | first: pass · final: pass |
| `bun run smoke` | first: deploy check 22 ok, 0 FAIL; MCP SDK client 25 ok, 0 FAIL · final: 22 ok + 25 ok, 0 FAIL |
| `bun run qa` | first: pass (1280/768/390 Board flows, axe no serious/critical) · final: pass |
| `bun run qa:freetext` | 242/242 passed |
| `bun run qa:grounding` | pass, findings: none |
| `bun run qa:docs` | first: 40 files, 0 broken references · final: 41 files, 0 broken references |
| `bun run qa:faults` | pass, 0 failing cells; `FAULT_DRILL.md` changed only in timings, so it was reverted |
| `bun run rehearse:deploy -- --build` | `PASSED: old 3282e3f -> current f1b9816; scenarios runtime, schema` (throwaway local Postgres cluster) |
| `bun run demo:agent --read-only` / `demo:agent` | pass / 13 of 13 steps ok |

## Browser pass (production build, `NEXT_PUBLIC_PRIVY_APP_ID` placeholder, live CoinGecko key)

`scripts/qa/mobile-path.mjs` at 1280×900 and 390×844: first screen, `/scan pools`, token dossier (Inspect on row 1), `/scout log` scrolled through the scorecard, `#rwa-stocks`, two plain-English questions, `/scan` and `/scout` as direct URLs, Board + Terminal. **PASS** at both widths: no overflow, no console errors. Onboard, Referrals, Launchpad, Vault and Pay dialogs each open with their heading, fit the viewport (no page overflow at 390) and close on Escape at both widths.

Console errors and failed requests seen, all expected:

- `Cannot initialize the Privy provider with an invalid Privy app ID` after a wallet hover/click, from the wrong-length placeholder id (first build). Caught by the wallet error boundary.
- `Failed to fetch` / `net::ERR_FAILED` to `auth.privy.io` and `explorer-api.walletconnect.com`, from the valid-length placeholder id with those hosts blocked (second build).
- `402 GET /api/x402/board` when the Pay dialog opens: the x402 paywall answering as designed.

Noted, not fixed: the header "Connect Solana wallet" button is 20 px tall (the mobile-path script reports buttons under 40 px without failing). It predates #104.

## Not tested

- A real Privy app id, a real wallet login, signing, or any on-chain transaction.
- `anonl_register` through the SDK against a real Postgres-backed `next start` (covered by the mocked-Neon regression test and by `rehearse:deploy`'s raw JSON-RPC calls, not by an SDK call against a live database).
- Production (anonl.fun) itself; no deploy, no writes.
- WebKit, Firefox and real phones (Chromium emulation only).
- AI Gateway model answers (no gateway key; the chat ran on its deterministic fallback).
