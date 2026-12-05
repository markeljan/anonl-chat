# AnOnL.fun QA report

The keyless app completed the desktop and mobile judge flows after fixes. The most consequential failures were false payment and registration confirmations, unprotected Board and Raw Bin reads, and links that opened the wrong swap pair. The fixes were tested locally. The hosted site was used for comparison.

**Final gate passed.** Bun installed dependencies, 98 tests passed across 21 files, and typecheck, lint and the production build exited successfully. All four Playwright scripts passed at both widths against the final local production build with Google Chrome 158.

## Coverage

| Surface | Exercise | Result |
| --- | --- | --- |
| Chat and cards | Six rooms, all eight slash commands, free text, citations, shared links, card buttons, amounts, rails, chart ranges, RWA assets and failure states | Passed in Chrome at 1280 × 844 and 390 × 844. [Chat matrix](CHAT_QA.md) |
| Shell and People | All, Verified Only and Hide Flagged against a roster containing both verified and flagged participants. Alpha ping enabled, reloaded, fired after a reply and muted. Repeated referral query parameters and unknown codes. | Passed at both widths. The shell fit the viewport. On mobile the action and command strips scroll horizontally. |
| Dialogs and keyboard | All five quick actions, framework and cadence choices, copied onboarding prompt, referral validation, launch tabs, vault plan operations, pay rails, Tab, Escape and return focus | Passed at both widths. [Dialog and terminal matrix](DIALOG_QA.md) |
| Board and terminal | Locked veil, channel changes, challenge, rejected and accepted fixture grants, restored access and expiry. Real wterm WASM, typing, backspace, command execution and tail controls | Passed at both widths. Browser fixtures supplied successful payment or restored access. HTTP handler tests checked access against scoped server receipts. |
| Board writes | Changed the active channel, rejected a flag and Raw Bin submission, edited two independent reviews, rejected a review, opened each unlock rail | Correct room shown, errors visible, drafts preserved, payment rail preselected. Writes in these error checks were intercepted by Playwright. |
| HTTP API | All 27 route files, including invalid inputs, Actions errors and preflights, SSE and decoded x402 challenges | 69 local requests, zero 500s. A synthetic Raw Bin submission was readable across routes on both the dev server and local production build. [API matrix](API_QA.md) |
| Production comparison | Opened anonl.fun at 1280px and 390px. Switched through all six rooms, opened all five quick-action dialogs and inspected the locked Board. | HTTP 200 at both widths. Production offered a Solana wallet connection and emitted React hydration error 418 on both loads. The keyless local app showed an anonymous session and hydrated cleanly after the fix. |

## CoinGecko proxy quota protection

The two public proxies admit GET requests for the following paths. Other paths return 404. Unsupported methods return 405 with `Allow: GET`. Errors use JSON. HTTP HEAD omits the response body.

| Proxy | Accepted paths | Consumer |
| --- | --- | --- |
| `/api/coingecko` | `chart`, `simple/price`, `simple/token_price/solana`, `solana/trending` | Chart picker, terminal price command and trending-pool telemetry |
| `/api/cg-live` | `rwa/{trackedAsset}/trades`, `onchain/networks/solana/tokens/{mint}/trades` | Dedicated trade polling contract. The current browser UI does not poll it. |

Both handlers cap the encoded search string at 1,024 bytes (414) and validate query keys and values before upstream work. A shared in-memory fixed window admits 60 requests per minute per Vercel ingress IP per running instance. A 429 includes `Retry-After`. Direct local requests share a fallback bucket. The table is bounded to 4,096 clients per window. Tests cover route and query rejection, separate IP budgets, and exhaustion across both handlers. This limit applies to the two public proxies. Other application data paths and other server instances have independent budgets. [Vercel request headers](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for)

## Additional findings

| Severity | Observed failure | Verified outcome |
| --- | --- | --- |
| High | Onboarding ignored the server-issued session key, synthesized credentials and could report a successful registration after an HTTP failure. | A rejected request and an incomplete success response show an error. A successful fixture copies exactly the returned session key and labels the placeholder wallet as pending. The roster uses the returned reputation and verification score. |
| Medium | SSR and hydration rendered different origins inside a closed dialog. The server-provided default onboarding prompt also discarded the selected schedule. | Deep links into all six rooms hydrate with a French locale and Tokyo timezone, including UTC news timestamps and formatted balances. Copied prompts contain the current origin, selected schedule and real endpoint paths. |
| Medium | A repeated referral query parameter crashed the landing page. An arbitrary code could display a fee discount. | A repeated parameter loads the page, and discounts require a recognized code. |
| Medium | Board channel changes updated the heading while leaving the feed unfiltered. Failed writes could silently discard a draft. Every Raw Bin review shared one comment and rating. | The feed follows the active channel, failed writes produce visible errors, and each drop retains its own draft. |
| Low | Alpha ping fired when a user submitted a message, before a reply arrived. The shell used inconsistent computed-data disclosures. | An intercepted pending chat request produces no flash until its reply arrives. The shell and cards display the required attribution and disclaimer. |

A cold local production run also lost an early quick-action click while JavaScript was loading. All five controls now become available after hydration. A browser regression checks both the pre-hydration state and the working dialogs.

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
bun test
bun run typecheck
bun run lint
bun run build
```

Local production-build screenshots show the same saved SOL chart at [1280px](chat-1280.png) and [390px](chat-390.png).

## Boundaries and follow-ups

Live wallet signatures, on-chain sends, paid settlement, token creation, account provisioning and deployment were outside this run. The keyless server returned x402 v2 challenges with an empty list of payable offers. Live provider credentials, a configured payee and a funded wallet are outside the evidence for this PR.

The recap sample badge, flagship $ANONL reference price and mint constants, and the internal chart fetch in `fetchChartCardProps` are assigned to a separate change.

Durable storage across deployment instances and authenticated moderator identities remain broader design work. The local production-build check covered one server process.
