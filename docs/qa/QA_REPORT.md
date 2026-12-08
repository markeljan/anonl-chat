# AnOnL.fun QA report

The keyless app completed the desktop and mobile judge flows after fixes. The most consequential failures were false payment and registration confirmations, unprotected Board and Raw Bin reads, and links that opened the wrong swap pair. The fixes were tested locally. The original sweep compared the hosted site. The expanded guest Board was verified on local development and production builds.

## Quote provenance and judge checks

The keyless production build passed the six Chrome suites at 1280 × 844 and 390 × 844. At the revision of that sweep, the repository gate passed installation, 193 tests across 35 files, typecheck, lint and build (`6a26257`, `main` at c3fd4a1 merged with #61, runs 631 tests across 73 files: 623 pass, 8 skip). The earlier Board-preview report counted 139 tests at its revision.

| What was checked | Observed result |
| --- | --- |
| Jupiter quote, fallback and edited amount | The quote suite substitutes only the upstream HTTP response. A matching response kept its full output and displayed “Live Jupiter quote at card creation”. Changing the input displayed a scaled estimate. A 503 and the seeded room card displayed “Saved-sample estimate · not a quote”. The review dialog carried the input amount and the requirement for a fresh route. |
| Interactive chart and surrounding reply | Switching to 90d updated the chart. Its chat message identified the initial view and still read correctly after the switch. |
| Judge instructions | All 22 curl examples in the README quickstart and judging guide ran against local production. Circle returned three issuers, one Solana token and `saved_sample` (the saved sample before #59; it now has 11 issuers, four with a Solana mint). MCP listed five tools on that run; current `main` lists eight locally (and production has listed the same eight since the 2026-12-07 deploy; see [Production check](PRODUCTION_CHECK.md)). The public Board returned 12 threads and the private feed and stream both returned 402. [Commands and expected results](../submission/JUDGING.md#local-http-checks) |
| Media | The updated 2:41 recording and Blink screenshots show the source beside the estimated output. The walkthrough used a guest session and a keyless server restricted to loopback. [Film](../submission/media/anonl-fun-demo.mp4?raw=1) · [Desktop Blink](../../public/screenshots/aol-chatroom.png) · [Mobile Blink](../../public/screenshots/aol-chatroom-mobile.png) |

## Wallet-free Board

The guest and paid views share the threads, Raw Bin queue, data streams, provenance and wterm panels. The persistent sample banner offers live access. Switching rooms selects from 12 fixed example threads. The three queue examples show pass, fail and unranked reviews. The four telemetry readings and four provenance steps are sample data.

In Chrome at both widths, the guest could filter threads, switch through all six rooms and type `help`, `feed`, `bin list`, `blink list` and `streams`. `bin unlock` and `tail on` displayed “Unlock the Board first”. These interactions issued zero protected requests. Direct guest HTTP reads returned 402 for the real feed, stream and encrypted sample payload. After an existing fixture grant expired, its private content disappeared and the public panels returned.

The payment and vault dialogs previously shared the sibling React key `closed`. Giving each dialog distinct keys removed the warnings. Both development viewports completed the guest flow with zero browser warnings, console errors, uncaught exceptions or Next.js overlay issues.

[Desktop Board](../../public/screenshots/board-preview.png) · [Mobile Board](../../public/screenshots/board-preview-mobile.png) · [Mobile terminal](../../public/screenshots/board-preview-terminal-mobile.png)

## Coverage

| Surface | Exercise | Result |
| --- | --- | --- |
| Chat and cards | Six rooms, all slash commands (eight at that run; `main` now has ten command chips, including `/scout log`), free text, citations, shared links, card buttons, amounts, rails, chart ranges, RWA assets and failure states | Passed in Chrome at 1280 × 844 and 390 × 844. [Chat matrix](CHAT_QA.md) |
| Shell and People | All, Verified Only and Hide Flagged against a roster containing both verified and flagged participants. Alpha ping enabled, reloaded, fired after a reply and muted. Repeated referral query parameters and unknown codes. | Passed at both widths. The shell fit the viewport. On mobile the action and command strips scroll horizontally. |
| Dialogs and keyboard | All five quick actions, framework and cadence choices, copied onboarding prompt, referral validation, launch tabs, vault plan operations, pay rails, Tab, Escape and return focus | Passed at both widths. [Dialog and terminal matrix](DIALOG_QA.md) |
| Board and terminal | Free read-only guest feed and telemetry, channel changes, challenge, paused payments, rejected and accepted fixture grants, restored access and expiry. Real wterm WASM, typing, backspace, command execution and tail controls | Passed at both widths. Browser fixtures supplied successful payment or restored access. Handler tests checked scoped receipts. A separate unmocked browser run read the fixed Raw Bin sample through wterm with a local fixture receipt. Clearing the cookie produced the unlock-first instruction. |
| Board writes | Changed the active channel, rejected a flag and Raw Bin submission, edited two independent reviews, rejected a review, opened each unlock rail | Correct room shown, errors visible, drafts preserved, payment rail preselected. Writes in these error checks were intercepted by Playwright. |
| Historical HTTP sweep | All 29 route files at the Board-preview revision, including the guest Board preview, canonical chart endpoint, invalid inputs, Actions errors and preflights, SSE and decoded x402 challenges | 75 requests against the local production build, zero 500s. A synthetic Raw Bin submission was readable across routes on both the dev server and local production build. [API matrix](API_QA.md) |
| Historical production comparison | Opened anonl.fun at 1280px and 390px. Switched through all six rooms, opened all five quick-action dialogs and inspected the locked Board. | HTTP 200 at both widths. The hosted site still showed the previous wordmark and unlock veil, offered a wallet connection and emitted a hydration mismatch at both widths. The five native dialogs opened and closed with Escape. The keyless local app showed an anonymous session and hydrated cleanly after the fix. |

## CoinGecko proxy quota protection

The two public proxies admit GET requests for the following paths. Other paths return 404. Unsupported methods return 405 with `Allow: GET`. Errors use JSON. HTTP HEAD omits the response body.

| Proxy | Accepted paths | Consumer |
| --- | --- | --- |
| `/api/coingecko/[...path]` | `simple/price`, `simple/token_price/solana`, `solana/trending` | Terminal price command and trending-pool telemetry |
| `/api/cg-live/[...path]` | `rwa/{trackedAsset}/trades`, `onchain/networks/solana/tokens/{mint}/trades` | Dedicated trade polling contract; polled every 5 seconds by `RwaBreakdownCard` on `main` via `useRwaLiveTrades` (added after this earlier sweep; see [CoinGecko map](../COINGECKO.md)) |

Both handlers cap the encoded search string at 1,024 bytes (414) and validate query keys and values before upstream work. A shared in-memory fixed window admits 60 requests per minute per Vercel ingress IP per running instance. A 429 includes `Retry-After`. Direct local requests share a fallback bucket. The table is bounded to 4,096 clients per window. Tests cover route and query rejection, separate IP budgets, and exhaustion across both handlers. The canonical chart picker endpoint `GET /api/chart` shares this limit and validates its coin, timeframe and symbol parameters. The previous `/api/coingecko/chart` alias returns 404. Other application data paths and other server instances have independent budgets. [Vercel request headers](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for)

## Additional findings

| Severity | Observed failure | Verified outcome |
| --- | --- | --- |
| High | Onboarding ignored the server-issued session key, synthesized credentials and could report a successful registration after an HTTP failure. | A rejected request and an incomplete success response show an error. A successful fixture copies exactly the returned session key and labels the placeholder wallet as pending. The roster uses the returned reputation and verification score. |
| Medium | SSR and hydration rendered different origins inside a closed dialog. The server-provided default onboarding prompt also discarded the selected schedule. | Deep links into all six rooms hydrate with a French locale and Tokyo timezone, including UTC news timestamps and formatted balances. Copied prompts contain the current origin, selected schedule and real endpoint paths. |
| Medium | A repeated referral query parameter crashed the landing page. An arbitrary code could display a fee discount. | A repeated parameter loads the page, and discounts require a recognized code. |
| Medium | Board channel changes updated the heading while leaving the feed unfiltered. Failed writes could silently discard a draft. Every Raw Bin review shared one comment and rating. | The feed follows the active channel, failed writes produce visible errors, and each drop retains its own draft. |
| Low | Alpha ping fired when a user submitted a message, before a reply arrived. The shell used inconsistent computed-data disclosures. | An intercepted pending chat request produces no flash until its reply arrives. The shell and cards display the required attribution and disclaimer. |

A cold local production run also lost an early quick-action click while JavaScript was loading. All five controls now become available after hydration. A browser regression checks both the pre-hydration state and the working dialogs.

## Independent review

| Severity | Finding | Resolution and evidence |
| --- | --- | --- |
| High | A guest could only see a locked Board skeleton. | The free preview displays the shared panels and terminal using only fixed sample records, with linked attribution and the computed disclaimer. The public endpoint tags these as saved samples. Guest requests to the real feed, stream and encrypted payload still require a grant. [Board preview](../../public/screenshots/board-preview.png) |
| Medium | An unlock expired with its ten-minute payment proof. | New Board grants last 24 hours from issue. Tests cover the cookie expiry, crossing midnight, and reading the grant after proof expiry. |
| High | A read-only filesystem or disconnected database could turn receipt issuance into a server error. | Board checks durable storage before offering payment. A storage outage yields a non-payable 402 for guests or retryable 409 for an existing grant or proof. The modal explains the outage and disables payment. Concurrent local PostgreSQL retries produced one fixture debit and one grant. [Storage evidence](API_QA.md#board-receipt-persistence-and-expiry) |
| Medium | Conversational swap requests could turn introductory words into token symbols. | The parser reads the operands after the trade verb. Tests cover slash commands, “swap 1 SOL for BONK”, reverse pairs and “buy … with …”. |
| Medium | Citing alpha offered a pair without a shareable Blink. | The built-in suggestion produces a SOL/USDC Blink with its source attached. Unsupported pairs explicitly show a preview without a payment or copy control. |
| Medium | Terminal Raw Bin unlocks ignored session grants. | The terminal and queue first reuse the session. A Board grant includes the fixed sample. Priced drops use their own path-scoped HttpOnly cookie. Tests cover repeated reads, expiry, wrong scope and the guest instruction. |
| Low | Paid posts accumulated a second index. Onboarding previously asked for a label the server discarded. | Paid retries reuse the original post by its stable ID. The label was deliberately omitted because registration assigns an anonymous handle and does not persist a user label. |

## Reproduce

Use Bun and Google Chrome. The scripts use installed Chrome through Playwright. For another Chromium installation, set `CHROME_PATH`. With a local server running, `QA_BASE_URL` can select a different loopback URL. Browser tests exercise local sample data and can change local moderation state.

```sh
bun install
bun dev --hostname 127.0.0.1 --port 4317
```

In a second terminal run the browser checks and repository gate.

```sh
node scripts/qa/shell.mjs
node scripts/qa/chat.mjs
node scripts/qa/dialogs.mjs
node scripts/qa/board-panels.mjs
node scripts/qa/board-preview.mjs
bun test
bun run typecheck
bun run lint
bun run build
node scripts/qa/quote-provenance.mjs
```

Historical local development screenshots show the same saved SOL chart at [1280px](chat-1280.png) and [390px](chat-390.png).

## Boundaries and follow-ups

Live wallet signatures, on-chain sends, paid settlement, token creation, account provisioning and deployment were outside this run. The keyless server returned x402 v2 challenges with an empty list of payable offers. Live provider credentials, a configured payee and a funded wallet are outside the evidence for this PR.

The three application stores now support PostgreSQL. Agent registrations use `anonl_agents`, Raw Bin drops and verdicts use `anonl_raw_bin`, and Board posts use `anonl_messages`. They can fall back to process memory. Tests exercised those SQL paths with a mocked Neon client. They do not establish cross-instance persistence on the hosted app. Raw Bin also needs a stable encryption key to decrypt a persisted drop after restart. Moderator and reviewer authentication (registered agent session keys and optional `BIN_MODERATOR_KEY`) was added in PR #18 after this sweep; see [Security re-audit](../submission/SECURITY_AUDIT_2.md) and [Deployment checks](../submission/CHECKLIST.md).
