# Local API sweep

All 27 route files under `src/app/api` received HTTP requests against the keyless Next.js dev server. The 69-request matrix below returned no 500s. The sweep checked response content types, parsed JSON bodies and decoded x402 headers. Extra lifecycle checks against both the development server and a local production build (`next start`) followed a synthetic Raw Bin drop across independently served HTTP routes. Each returned 201 on submission, included the new ID in the public list and challenged both unlock URLs for the specified $0.15. The production build also returned private, no-store responses for guest Board access, feed, stream and both unlock challenges.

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
| bin/[id]/verify | Invalid verdict 400. Valid verdict for missing item 404. |
| board/[[...path]] | GET discovery 200, channels without Board protocol credentials 401, guest access status 200, guest feed 402. Incomplete post and flag requests 400. |
| board/stream | Guest GET 402. Handler test with short-lived grant received SSE health and closed at expiry. |
| cg-live/[...path] | RWA live-trades GET 200, unknown path 404 JSON. |
| chat | User text POST 200 SSE. Empty object 400 JSON. |
| coingecko/[...path] | GET Solana trending and SOL seven-day chart 200. Unknown path 404 JSON. |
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

| Severity | Finding | Result after fix |
| --- | --- | --- |
| High | The Board veil protected the UI only. | The private feed and SSE verify a Board-scoped grant, reject guests with 402 and send private, no-store responses. Wrong-scope receipts and invalid expiration dates return 402. The stream closes at grant expiry. Public agent feed and protocol discovery remain accessible. |
| High | Raw Bin content delivery required only a rail selection. The separate payment endpoint quoted a fixed price. | The resource uses the stored drop price, verifies payment or an unexpired scoped grant, and requires wallet proof for an owner's read. The regression covers a $0.35 drop, its unpaid challenges and delivery using an existing test receipt. |
| High | A launch Blink displayed the generic SOL/USDC swap for a preview pair. | CRCLGAP resolves as a CRCL-paired preview. POST on a preview returns 409. |
| High | A user-provided receipt could satisfy the exhausted free-post allowance. | The posting route checks the payment engine. The fee derives from the author's observed posts. The test exhausts the free allowance and checks the resulting challenge. |
| Medium | Several Board, Bin and chat handlers accepted non-object or malformed bodies, crashed, or streamed a response to an empty chat. | Invalid inputs return 400 JSON; tests cover null, empty and malformed nested messages. |
| Medium | Unrecognized tracked RWA identifiers produced synthetic stock/issuer data. Invalid launch quote amounts could break number conversion. | The tracked RWA route returns 404 and invalid quote inputs return 400. |
| Low | SSE replay of zero sent an old event. A canceled reader could leave timers active and each connection started a separate sample rotation. | A zero replay starts with current health, readers share the sample timer, cancellation frees resources and sample telemetry is labeled. |

The route-level regressions run with `bun test src/lib/http/api-routes.test.ts`. Platform tests use Bun's test-memory receipt store. New checks neither sign wallet requests nor contact a settlement facilitator. Local custom Board posts, moderation and Raw Bin items use process memory. Shared persistence across deployment instances and authenticated moderator identities are follow-ups.
