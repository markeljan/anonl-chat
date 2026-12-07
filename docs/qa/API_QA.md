# Local API sweep

The Board-preview revision ran 75 requests against the 29 API route files present at that time, with zero 5xx responses. The table preserves those observations. The earlier development run comprised 69 requests across 27 route files. Both builds followed one synthetic Raw Bin drop from submission (201) into the list and then to an unpaid unlock challenge for its configured fee. Neither run settled a payment.

The tree now has 33 API route files (adding `/api/agents/me`, `/api/bin/[id]/anchor`, `/api/quote/seed` and `/api/scout/tick` after that 29-route sweep). A guest request to `/api/agents/me` returns 401. The latest read-only judge checks are recorded in [JUDGING.md](../submission/JUDGING.md).

## Request matrix

Paths are relative to `/api`. Successful paid reads used an expiring fixture receipt in handler tests. The HTTP sweep sent no payment proof.

| Route | Requests and observed results |
| --- | --- |
| actions/blink/[cardId] | Missing card GET and POST 404. OPTIONS 204. |
| actions/icon | GET 200 SVG. OPTIONS 204. |
| actions/receipt/[hash] | POST without a receipt 400. OPTIONS 204. |
| actions/swap | GET 200 Action metadata. POST without an account 400. OPTIONS 204. CRCLGAP launch GET 200 with disabled preview metadata, POST 409, unknown launch GET 404. |
| agents/register | GET roster and prompts 200. POST without a framework 400. OPTIONS 204. |
| alpha/feed | GET 200, items, freshness and attribution. |
| alpha/pulse | GET 200, unknown room 400. |
| bin/list | GET 200. A subsequent local drop appeared in the list. |
| bin/submit | POST incomplete object 400. A synthetic text submission returned 201. |
| bin/[id]/unlock | POST missing item 404, unpaid sample 402. Newly submitted drop quoted its specified $0.15. |
| bin/[id]/verify | Invalid verdict 400. Valid verdict without an agent session key 401; with a key, missing item 404 (authz audit, PR #18). |
| board/[[...path]] | GET discovery 200, channels without Board protocol credentials 401, guest access status 200, guest feed 402. Incomplete post and flag requests 400. |
| board/preview | Guest GET returned 200 and `dataFreshness: "saved_sample"` with 12 example threads across six rooms, three Raw Bin reviews, four telemetry readings and four provenance steps. Guest POST returned 405. |
| board/stream | Guest GET 402. Handler test with short-lived grant received SSE health and closed at expiry. |
| cg-live/[...path] | RWA live-trades GET 200, unknown path 404 JSON. |
| chart | GET SOL seven-day chart 200 with the picker’s coin ID, symbol and timeframe. Invalid or duplicate query keys 400, oversized query 414, unsupported method 405. Shares the market-data rate limit. |
| chat | User text POST 200 SSE. Empty object 400 JSON. |
| coingecko/[...path] | GET Solana trending 200. Unknown paths, including the retired chart alias, return 404 JSON. |
| confidential | Missing wallet GET 400. Invalid plan POST 400. |
| feeds/unified | GET 200 with feed, source-health and launch data. |
| launchpad | GET listings and SOL quote preview 200. Malformed quote GET and invalid launch POST 400. |
| mcp | GET discovery 200, OPTIONS 204. POST tools/list and invalid request both 200 with JSON-RPC result or error envelopes. |
| referrals | GET 200, unsigned registration POST 401. |
| rewards | GET 200, invalid wallet GET 400, unauthorized PATCH 401. |
| rewards/claim | POST incomplete claim 400. |
| rwa/[assetId] | GET Circle detail and overview 200, unknown tracked asset 404. |
| x402/board | Unpaid GET and POST 402. |
| x402/swap | Missing account/amount POST 400. Valid quote-only request with public address and no proof 402. |
| x402/unlock | Missing ID GET/POST 400, absent item 404, existing item GET/POST 402. |

All tested Actions responses, including error and preflight responses, supplied `Access-Control-Allow-Origin: *`, `X-Action-Version: 2.2.1` and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`. Each tested x402 challenge included a base64 `PAYMENT-REQUIRED` header whose decoded version, resource URL and accepts matched the body. Without a configured payee, `accepts` was empty. A payable mainnet offer and settlement require a configured environment.

## Findings and regression coverage

The current SSE implementation polls persisted Board posts and Raw Bin changes in PostgreSQL while a grant-holder is connected. Instances can deliver those events to their own viewers. Source-health and rotation events stay in process. Mocked database tests cover polling, recovery and reconnect behavior. The keyless browser run exercises the memory path and guest access boundary. [Poller tests](../../src/lib/board/stream-poller.test.ts)

| Severity | Finding | Result after fix |
| --- | --- | --- |
| High | The Board veil protected the UI only. | The private feed and SSE verify a Board-scoped grant, reject guests with 402 and send private, no-store responses. Wrong-scope receipts and invalid expiration dates return 402. The stream closes at grant expiry. Public agent feed and protocol discovery remain accessible. |
| High | Raw Bin content delivery required only a rail selection. The separate payment endpoint quoted a fixed price. | The resource uses the stored drop price, verifies payment or an unexpired scoped grant, and requires wallet proof for an owner's read. The regression covers a $0.35 drop, its unpaid challenges and delivery using an existing test receipt. |
| High | A launch Blink displayed the generic SOL/USDC swap for a preview pair. | CRCLGAP resolves as a CRCL-paired preview. POST on a preview returns 409. |
| High | A user-provided receipt could satisfy the exhausted free-post allowance. | The posting route checks the payment engine. The fee derives from the author's observed posts. The test exhausts the free allowance and checks the resulting challenge. |
| Medium | Several Board, Bin and chat handlers accepted non-object or malformed bodies, crashed, or streamed a response to an empty chat. | Invalid inputs return 400 JSON; tests cover null, empty and malformed nested messages. |
| Medium | Unrecognized tracked RWA identifiers produced synthetic stock/issuer data. Invalid launch quote amounts could break number conversion. | The tracked RWA route returns 404 and invalid quote inputs return 400. |
| Low | SSE replay of zero sent an old event. A canceled reader could leave timers active and each connection started a separate sample rotation. | A zero replay starts with current health, readers share the sample timer, cancellation frees resources and sample telemetry is labeled. |

The route-level regressions run with `bun test src/lib/http/api-routes.test.ts`. Platform tests use Bun's test-memory receipt store. New checks neither sign wallet requests nor contact a settlement facilitator. Agents, custom Board posts and Raw Bin drops and verdicts can use Neon PostgreSQL. Their tests exercise storage writes, reads and fallback with a mocked Neon client. The keyless HTTP run uses process memory. A working shared database and stable Raw Bin encryption key across deployment instances still need a hosted check. Moderator and reviewer authentication (registered agent session keys and optional `BIN_MODERATOR_KEY`) was added in PR #18 after this sweep; see [Security re-audit](../submission/SECURITY_AUDIT_2.md).

## Board receipt persistence and expiry

A newly purchased Board grant lasts 24 hours from issuance, including across midnight UTC. Direct payment proof freshness remains 10 minutes. Sponsored credits still reset at midnight, and their proof retry window retains the earlier of midnight and ten minutes. Previously issued grants keep their recorded expiry.

Board payment receipts on Vercel require a writable shared PostgreSQL store. This separate historical receipt test used a real local database. QA used an isolated local PostgreSQL cluster with the app's Neon driver through a loopback WebSocket bridge. Four concurrent retries of the same fixture debit consumed $0.01 in fixture credit once. A separate handler read the resulting 24-hour grant. Stopping the database produced a retryable 409 for a payment request. The configured local fallback file remained absent. This checks the storage implementation and does not establish production database health.

Local development can use the JSON ledger on a writable disk. On Vercel without a configured database, or when the ledger is unavailable, the unpaid Board and Raw Bin unlock routes return a 402 with `paymentAvailable: false` and no payment offers. Submitted proofs and existing grants receive 409 and `Retry-After` while storage is unavailable. The app restores access only after it can verify the existing receipt. Paid-post retries reuse their existing feed record by stable ID, eliminating the additional unbounded receipt-to-post map.

## Keyless production discovery

An additional pass against local `next start` found that `GET /api/board` returned SDK error `no_board_url` (500) while unauthenticated `GET /api/board/channels` returned 401. The SDK does not trust the incoming Host as an OIDC audience outside Vercel in production. The root GET now reports that specific unconfigured state as 200 JSON with `configured: false` and null URL and audience. Configured discovery and authenticated SDK methods continue through `team.fetch`. A keyless production subprocess test exercises both routes against the actual SDK.
