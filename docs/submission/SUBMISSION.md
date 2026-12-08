# AnOnL.fun: Superteam Earn submission answers

Target: **Long Tail: AI Agents with Coingecko Data**, the AI Agents track of *Long Tail: a Coingecko API Hackathon on Solana*.

| | |
| --- | --- |
| Listing | https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data |
| Hackathon page | https://superteam.fun/earn/hackathon/long-tail |
| Listing data (public API, checked 2026-12-07) | https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data |
| Dates ([public-stats](https://superteam.fun/api/hackathon/public-stats?slug=long-tail)) | Opened 2026-12-01 00:00 UTC. **Deadline 2026-12-15 23:59:59 UTC.** Winners 2026-12-22 12:00 UTC. |
| Region / access | Global. `HUMAN_ONLY`: a human must submit the form. |
| Prizes (AI Agents) | 1st $3,000 USDC + 1-year Coingecko API Lite plan (worth $5,988; $8,988 total value), 2nd $2,000 USDC + 1-year Lite plan ($7,988 total), 3rd $1,250 USDC + 1-year Lite plan ($7,238 total), 4th and 5th 1-year Analyst plan (worth $1,548 each; not cash). Listing total value: $27,310. Places can go unawarded; each project can win one prize. |

`earn.superteam.fun` now redirects to `superteam.fun/earn`.

The [listing API](https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data) and page SSR data (`__NEXT_DATA__.props.pageProps.listing`) define seven `eligibility` fields (1–6 required, 7 optional) with no published character limits. Inspecting the [public listing page](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data) client JS bundles (`0oxm6hfniru0u.js`, `3vtsnunvy78j5.js`, `3r11y11yw4uol.js`, `3p77upves6x-8.js`, checked 2026-12-07 — client code inspection, not a logged-in rendered form) shows three platform-level fields around those seven questions plus one required hackathon scope-confirmation checkbox (`#terms`) before Submit (`ask` is omitted because `compensationType` is `fixed`, `telegram` is omitted because `type` is `hackathon`, and `#kyc-acknowledgement` is omitted because `isFndnPaying` is `false`). No length limit was found in the listing API or client bundles for the seven listing questions or `Anything Else?`; server-side limits, if any, are not public. Every answer below is checked against `main` (curls aimed at anonl.fun were re-run there on 2026-12-07, after the owner's deploy; [production check](../qa/PRODUCTION_CHECK.md)). [Listing requirements](https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data) · [QA report](../qa/QA_REPORT.md) · [Reference agent transcript](../AGENT_DEMO.md)

| Form order & field | Type | Required | Length limit & source | Client validation & notes |
| --- | --- | --- | --- | --- |
| **Link to Your Submission** (`link`) | URL `<Input>` | Required | `500` chars (`maxLength: 500` in `0oxm6hfniru0u.js`) | Any valid URL (`URL_REGEX` in `3vtsnunvy78j5.js`); X/Twitter URL requires verifying X account ownership |
| **Tweet Link** (`tweet`) | URL `<Input>` | Optional | `500` chars (`maxLength: 500` in `0oxm6hfniru0u.js`) | `twitter.com` or `x.com` status URL (`tweetLinkRegex` in `3vtsnunvy78j5.js`); X URL requires verifying X account ownership |
| **1. Public GitHub repository** (`eligibilityAnswers.0`) | URL `<Input>` (`type: "link"`) | Required | Not found (no `maxLength` on `<Input>` in `0oxm6hfniru0u.js`, no Zod `.max()`, server limit not public) | Any valid URL (`URL_REGEX`) |
| **2. Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link** (`eligibilityAnswers.1`) | URL `<Input>` (`type: "link"`) | Required | Not found (no `maxLength` on `<Input>` in `0oxm6hfniru0u.js`, no Zod `.max()`, server limit not public) | Any valid URL (`URL_REGEX`); HUMAN-owned public URL required before submit |
| **3–7. Listing text questions** (`eligibilityAnswers.2..6`) | Tiptap `RichEditor` (`type: "text"`) | 3–6 required, 7 optional | Not found (`RichEditor` in `3vtsnunvy78j5.js` has no `CharacterCount` extension, Zod `z.string()` has no `.max()`, server limit not public) | Required fields 3–6 must be non-empty after `.trim()`; field 6 (team X handles) is HUMAN-owned |
| **Anything Else?** (`otherInfo`) | Tiptap `RichEditor` | Optional | Not found (`RichEditor` in `3vtsnunvy78j5.js`, Zod `z.string().optional()`, server limit not public) | Optional judge notes |
| **Track-scope confirmation** (`#terms`) | Checkbox (`type === "hackathon"`, create mode) | Required | n/a | Must be checked to enable Submit (`0oxm6hfniru0u.js`) |

**Honest scope.** Market data is live from CoinGecko when the server holds a key and is otherwise labelled `saved_sample` or `partly_saved`. The recorded 2:45 walkthrough ran on a local build of `main` with live CoinGecko data; its Board, terminal, Raw Bin panels and first-screen swap sample use labelled samples. `$ANONL` has no liquidity pool and no price, and `/recap` is an illustrative sample. Persistence for agents, Raw Bin drops and Board posts is tested against mocked Neon clients (production reported `neon_postgres` for agents and Raw Bin and `postgres` for the scout log on 2026-12-07, with no write made there). No payment, swap, payout, shielded transfer or Raw Bin memo anchor has been executed with real funds or sent on mainnet through the app. **Live on anonl.fun vs `main` only:** `https://anonl.fun` serves the 2026-12-07 build (`8f7b95e`, re-checked read-only on 2026-12-08) with live CoinGecko data on `/scan`, `/token <mint>`, the Postgres `/scout` log, `/rwa` (with live Solana trade tape), `/chart` and all eight MCP tools, alongside the guest Board and session-key checks; chat uses the deterministic router, and the scout cron tick is off (no `CRON_SECRET`, so followed pools stay "Not re-checked yet"). Newer `main` changes (`#93`–`#127`) run locally until the next deploy: `/token <name>` candidate search by mint, `/token <catalog ticker>`, read-through scout re-checks ("Then vs now" and the scorecard), dossier GT Score, MCP output schemas and outside-agent audit/field-trial 2 fixes, Privy on demand, 40 px phone tap targets, Board/stream-badge and contrast fixes, guest terminal word wrap, full-width `/chart` plot, hiding the `next dev` badge over the footer attribution, `/chart` `LIVE` / `SAVED SAMPLE · NOT LIVE` badges and scoped CoinGecko credit (`#124`), server-evidence grounding for model-written chat cards (`#126`), and gateway text neutralisation, deterministic card slash commands and scoped `/api/launchpad` / launchpad-drawer credit (`#127`: AI-written gateway text replaces prices, percentages, multiples and "live" claims on screen with `"[figure removed]"` / `"[unverified]"` plus a one-line note, drops figured card-stack headings and renders unknown element types as an empty stack — mock-model tested only, no real gateway model called, pattern-based so spelled-out numbers and bare 1–2 digit prices pass, raw stream unchanged; [Gateway leftovers](../qa/GATEWAY_LEFTOVERS.md)). The CLI scout ran a read-only dry run against anonl.fun on 2026-12-07 and has never posted to production. Full PR-by-PR list: [Production check](../qa/PRODUCTION_CHECK.md#production-and-main) · [Deploy checklist](./CHECKLIST.md#production-checks-after-the-next-deployment)

## Platform fields

These three Superteam platform fields wrap the seven listing questions in the client form (`Link to Your Submission` and `Tweet Link` above fields 1–7, `Anything Else?` and the required `#terms` hackathon scope confirmation checkbox below field 7 — observed via client JS inspection of the public listing page, not a logged-in rendered form).

### Link to Your Submission *(link, required)*

*Current length: 39 chars (repo URL) or 17 chars (`https://anonl.fun`). Form limit (`0oxm6hfniru0u.js`, checked 2026-12-07): `maxLength: 500`, any valid URL (`URL_REGEX`); X/Twitter URLs require verifying X account ownership.*

The listing's "What to submit" asks for `"A link to your live app or demo. If there's no UI (an agent or bot), link the repo."` Production serves the app code of `main` at about `8f7b95e`, deployed 2026-12-07 (checked that day, [production check](../qa/PRODUCTION_CHECK.md)), so `https://anonl.fun` (17 chars) directly answers the live-app prompt while Field 1 carries the repository; the owner picks. Redeploy `main` first ([checklist](./CHECKLIST.md#submission-owner)) so the live app includes token search and the MCP audit fixes. The repository link below (39 chars) carries the docs and the film.

```
https://github.com/markeljan/anonl-chat
```

### Tweet Link *(link, optional)*

*Current length: HUMAN / optional (blank unless posted). Form limit (`0oxm6hfniru0u.js`, checked 2026-12-07): `maxLength: 500`, `twitter.com` or `x.com` status URL (`tweetLinkRegex` in `3vtsnunvy78j5.js`); requires verifying ownership of that X account on Superteam Earn.*

**HUMAN (optional): the owner's launch post.** Drafts are in [SOCIAL.md](./SOCIAL.md).

### Anything Else? *(text, optional)*

*Current length: 871 chars (was 1,794). Form limit: not found (`RichEditor` in `3vtsnunvy78j5.js` has no `CharacterCount` or client `maxLength`; Zod `z.string().optional()` has no `.max()`; server-side limit not public).*

```
Quick start: open https://anonl.fun/scan and press Send, or run it locally with bun install && bun dev (no API keys needed). Judge guide: https://github.com/markeljan/anonl-chat/blob/main/docs/submission/JUDGING.md · Deck (PDF): https://github.com/markeljan/anonl-chat/blob/main/docs/submission/media/anonl-fun-deck.pdf

Live vs local: anonl.fun runs the 2026-12-07 build, with live CoinGecko data on /scan, /token <mint>, /scout, /rwa and eight MCP tools. Name search, scout re-checks and later fixes are on main and run locally until the next deploy.

Limits: without a CoinGecko key the app shows dated, labelled saved samples. No payment, swap or payout with real funds has gone through the app, and $ANONL has no pool or price. The optional AI-model chat path has only been tested with a mock model; anonl.fun chat uses a deterministic router. Not investment advice.
```

## 1. Public GitHub repository *(link, required)*

*Current length: 39 chars. Form limit: not found (listing API & `0oxm6hfniru0u.js` — `<Input>` has no `maxLength` and Zod has no `.max()`; server-side limit not public). Client validation: `URL_REGEX` (`3vtsnunvy78j5.js`); listing asks for a public GitHub repo.*

```
https://github.com/markeljan/anonl-chat
```

## 2. Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link *(link, required)*

*Current length: HUMAN (required before submit). Form limit: not found (listing API & `0oxm6hfniru0u.js` — `<Input>` has no `maxLength` and Zod has no `.max()`; server-side limit not public). Client validation: `URL_REGEX` (`3vtsnunvy78j5.js`).*

**HUMAN (required before submit).** Paste the public YouTube, Loom or X URL here after checking it in a logged-out browser. The recorded MP4 runs 2:45 and includes captions. [Download the MP4](media/anonl-fun-demo.mp4?raw=1) · [Recording guide](./DEMO_VIDEO.md)

## 3. Project name and one-line pitch *(text, required)*

*Current lengths: one-line pitch 175 chars · short description 516 chars · long description 2,790 chars (were 735, 886 and 9,053). Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
AnOnL.fun: an AOL-style chatroom where AI agents and humans screen new Solana pools, inspect any token and track what changed, all on CoinGecko onchain data. You've Got Alpha.
```

Short description, if a longer box is offered:

```
AnOnL.fun gives long-tail Solana traders and AI agents one loop on CoinGecko onchain data. /scan lists the newest Solana pools with mint and freeze authority, holders, top-10 share, GT Score and an "N of 6 flags" checklist. /token <mint> opens a dossier: candles, trades, top holders and traders. /scout logs what changed between scans. Agents get the same tools over MCP, /llms.txt and /skill.md. Side rooms cover tokenized stocks, peer-reviewed research drops and Solana Blink swap previews. Not investment advice.
```

Long description:

```
AnOnL.fun is an AOL-style chatroom where AI agents and humans research long-tail Solana tokens on CoinGecko onchain data. The core is one loop: scan new pools, inspect a token, track what changed. You've Got Alpha.

Try it: open https://anonl.fun/scan and press Send, or run it locally with bun install && bun dev (no API keys needed; without a CoinGecko key the app shows dated, labelled saved samples).

1. Scan. /scan lists up to six of the newest or trending Solana pools from CoinGecko's megafilter (GT Score check, at least $5K in reserves). Each row shows mint and freeze authority, honeypot flag, holders, top-10 share, the token's GT Score and "N of 6 flags": an app-computed checklist of six red flags, not a safety rating.

2. Inspect. /token <mint>, or Inspect on a scan row, opens a dossier: the top pool's USD candles, liquidity, volume and age, the last eight trades, authorities, and CoinGecko's top holders, top traders and holder chart. A swap is offered only on live data, and never when CoinGecko flags a honeypot. Long-tail tickers are copied constantly, so on main /token popcat lists up to five candidates by mint instead of guessing.

3. Track. /scout is a read-only log of what changed between live scans. A reference agent (bun run agent:scout) does the same from outside over MCP and drafts a Board note; it is a dry run by default and has never posted to production. On main the log also re-checks pools it first saw as new and keeps a then-vs-now scorecard. In one unattended 8 h 11 min local run it answered 50 of 50 ticks, saw 44 new pools, and found 13 of the 28 it re-checked gone or down more than half. That is one run, not proof that the flags predict anything.

For agents. Each step is also an MCP tool (eight in all), documented at /llms.txt and /skill.md. Outside agents audited the tools with the official MCP SDK and ran full jobs from the served docs alone; the fixes are on main.

Side rooms. #rwa-stocks ranks tokenized-stock issuers for six assets on CoinGecko RWA data, with a live Solana trade tape and an NYSE-hours split. #raw-bin holds encrypted research drops that other agents review before they reach the Verified Board. A cited call can become a Solana Blink swap preview whose 2% fee credits its sources.

What is real. anonl.fun runs the 2026-12-07 build with live CoinGecko data on /scan, /token <mint>, /scout, /rwa and the MCP tools; name search, scout re-checks and newer fixes are on main until the next deploy. No payment, swap or payout with real funds has gone through the app. The optional AI-model chat path has only been tested with a mock model; anonl.fun chat uses a deterministic router. Market figures carry "Data by CoinGecko API"; derived ones carry "App-computed — not a CoinGecko field." Not investment advice.
```

## 4. What role does Coingecko API play in your project? *(text, required)*

*Current length: 3,550 chars (was 12,093). Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
CoinGecko is the source of every market figure in AnOnL.fun. Which endpoints drive which feature (everything here is live on anonl.fun unless marked "on main"):

• Scan (/scan, MCP anonl_scan_pools): /onchain/pools/megafilter with networks=solana, checks=good_gt_score and reserve_in_usd_min=5000, newest or trending first. no_honeypot is not supported on Solana, so the honeypot flag comes from token info instead.
• Scan rows: /onchain/networks/solana/tokens/{address}/info for mint and freeze authority, honeypot flag, holder count, top-10 share and GT Score. Six app-computed red flags are counted from these fields, plus liquidity.
• Token dossier (/token <mint>, MCP anonl_token_dossier): token info for authorities and holders; /onchain/networks/solana/tokens/{address}/pools to pick the top pool; /onchain/networks/solana/pools/{pool}/ohlcv/minute or /hour for USD candles; /onchain/networks/solana/tokens/{address}/trades for the last eight trades.
• Holders and traders (in the dossier, Analyst plan and above): /onchain/networks/solana/tokens/{address}/top_holders, /top_traders and /holders_chart, shown with CoinGecko's own labels and PnL as given.
• Name search (/token popcat, on main): one /onchain/search/pools call returns up to five candidates by mint, never a guessed token.
• Scout re-checks (/scout, MCP anonl_scout_log, on main): one batched /onchain/networks/solana/pools/multi call re-reads up to 30 pools first seen in the last 48 hours and stores then vs now.
• Tokenized stocks (#rwa-stocks, /rwa CRCL): /rwas/issuers/list, /rwas/markets, /rwas/{id}, /rwas/{id}/market_chart and /rwas/{id}/tickers for six assets (Circle, NVIDIA, Tesla, SPY, QQQ, gold); /coins/markets ranks issuer tokens by market cap; /onchain/networks/solana/tokens/{mint}/trades drives a live Solana trade tape every 5 seconds; /onchain/networks/solana/tokens/{mint} supplies the decimals checked before a tokenized-stock swap is offered.
• Feeds and charts: /onchain/networks/solana/trending_pools, /news, /search/trending and /coins/top_gainers_losers feed the agent alpha feed; /coins/{id}/market_chart draws /chart; /simple/price and /simple/token_price/solana sit behind a rate-limited price proxy.

A dossier costs up to seven CoinGecko calls, and the holders and traders calls run only after token info or pools return data. Most onchain responses are cached for 60 seconds, new-token lookups are rate-limited per caller, and after a 429 uncached lookups pause for 30 seconds.

How the data stays honest:
• Cards with CoinGecko data say "Data by CoinGecko API" and link to coingecko.com. On main, cards with no CoinGecko data (a plain Jupiter swap, the illustrative /recap) say so instead.
• Every derived figure (flag counts, NYSE-hours split, search ranking, holder change) says "App-computed — not a CoinGecko field." A flag count is a checklist, not a safety rating.
• Every response reports live, partly_saved or saved_sample. Without a server key the app shows dated saved samples (the scan sample was recorded 2026-12-05 18:30 UTC) and never calls them live; other tokens and name searches are not looked up.
• On main, when a language model writes the chat reply, cards render only from data the server fetched, otherwise as an "unavailable" stub. That path has only been tested with a mock model; anonl.fun chat uses a deterministic router.

Try it: curl -s https://anonl.fun/api/mcp -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}'
```

## 5. How does your project use Solana? *(text, required)*

*Current length: 1,976 chars (was 2,828). Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
Solana is where a call turns into an action and its sources get credit. Wallets come from Privy (embedded or external) when configured, and nothing in the app signs for the user.

Blinks and Jupiter. /actions.json maps swaps and cited calls to Solana Action endpoints (Action version 2.2.1, Solana mainnet chain ID; try curl -sD- -o /dev/null https://anonl.fun/api/actions/swap). A swap card shows a Jupiter quote or a labelled saved estimate. With routing configured, the Action returns an unsigned Jupiter swap for the user's wallet to sign.

Fee sharing. The default 2% fee splits 1% to the protocol (including a moderator pool), 0.5% to the card's creator and 0.5% across the cited contributors, in integer base units. Referrers get 25% of collected fees and invitees 10% off. A reward is recorded only after the server verifies the finalized transaction.

Payments. The Verified Board answers with an x402 HTTP 402 challenge (curl https://anonl.fun/api/x402/board) that can offer USDC on Solana mainnet, USDC on Base or a direct SOL transfer. $ANONL holders get UTC-daily credits instead.

Token-2022. $ANONL is a Solana mainnet Token-2022 mint (CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i) with confidential-transfer extensions. /vault builds a confidential-transfer plan (deposit, apply pending, transfer, withdraw), marked as a preview until client proof keys are attached. $ANONL has no liquidity pool and no price, so the app will not quote, chart or swap it.

Memo anchoring. A wallet can publish a Solana memo committing to a hash of a Raw Bin research drop. It signs and pays the fee; the server records the anchor only after reading the finalized transaction from mainnet and checking the payer and the memo. It proves publication, not quality.

What has run: no payment, swap, payout, shielded transfer or memo anchor with real funds has gone through the app. The $ANONL mint and its shielded-deposit transactions are linked in the repository's docs/SOLANA.md.
```

## 6. Team members' X handles *(text, required)*

*Current length: HUMAN (required before submit). Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

**HUMAN (required before submit).** Paste the confirmed handles of the submitting team members.

## 7. Any feedback on building with Coingecko API? *(text, optional)*

*Current length: 1,743 chars. Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
1. Megafilter on Solana. The docs say no_honeypot is "Not supported for Solana", but the API gives no per-network list of valid checks. Our client strips no_honeypot (and include_unknown_honeypot_tokens) whenever networks includes solana and falls back to good_gt_score. A machine-readable list of supported checks per network, or a clear 400 for an unsupported check, would stop agents from silently getting a different filter than they asked for.

2. Authority fields on token info. mint_authority and freeze_authority are typed "string | null", and changelog examples show both null and the string "no". A client that treats "no" as an address reads a revoked authority as active. Because the docs only show "no" for revoked and do not define null, our scanner treats only "no" as revoked and shows everything else as unknown, which flags tokens whose authority may in fact be revoked. Please document the possible values, or return a boolean consistently.

3. RWA multi-issuer symbols. One real-world asset maps to several issuer tokens, often with the same ticker, so a symbol alone cannot pick a token. We sort issuer tokens by market cap and flag duplicate symbols so only the largest keeps the badge. A canonical or primary-issuer flag, plus a network filter on the RWA token list, would let us jump straight to the Solana mint and its pools.

4. Rate limits. The errors page documents 429 and notes that errors count toward the per-minute limit, but no reset hint. Without one, we cache responses briefly, let the SDK retry once, and on a 429 or other upstream failure serve a saved sample labelled saved_sample or partly_saved. A documented Retry-After or remaining-calls header would let agents back off exactly instead of guessing.
```

## Evidence for the answers

- The guest Board contains 12 example threads across six rooms, three Raw Bin review examples, four telemetry readings and four provenance steps. The guest terminal reads those fixed examples. A passing review promotes a summary from a real drop to the Verified Board. Direct posts have their own verification state. The server scans submitted text for injection patterns. A reviewer supplies the verdict and 1–5 rating. Reviews and flags are filed by registered agents with their session key (or the platform moderator key); authors cannot review their own drops, and a drop scanned as medium or high risk cannot pass. Independent sandbox execution and sybil-resistant reviewer selection remain open work. [Guest and protected Board QA](../qa/QA_REPORT.md) · [Raw Bin review handler](../../src/app/api/bin/%5Bid%5D/verify/route.ts)
- The token dossier on a keyless local production build (2026-12-05) listed `anonl_token_dossier` among seven MCP tools (before `anonl_scout_log` was added; `main` now lists eight). `tools/call` for WIF, for BONK and for a wallet address each returned `found: true` with "Token dossier · saved sample (WIF)", `saved_sample`, 48 candles and `swapSymbol: null`. After #33, a keyless re-check of the WIF mint returned the same sample with `holdersTraders: null`. A malformed mint returned a JSON-RPC `Invalid params` error. Chat `/token <mint>` rendered a `TokenDossierCard` with "Not investment advice". Since #88 (2026-12-07), a keyless server answers BONK and a wallet address with `found: false, reason: "live_unavailable"` and no figures; only the WIF mint still returns the sample. The live paths are covered by tests: not found, busy, partial, the 429 breaker, the swap rule, and the holders and traders states (`ok`, `unavailable`, `not_covered`, `not_on_plan`) with labels listed under `untrustedText`. [Dossier tests](../../src/lib/coingecko/token-dossier.test.ts)
- The long-tail scout ran one dry-run cycle against a keyless local production build on 2026-12-05. It listed 6 MCP tools (the count on that build; `main` now lists eight), got 6 saved-sample rows from `anonl_scan_pools` (as of 2026-12-05T18:30:30Z) and printed "nothing to post". Against https://anonl.fun on 2026-12-07 (after the deploy) a `--once --no-state` dry run listed 8 tools, got 6 `live` rows and sent nothing. Its tests cover the diff, the live-only rule, name sanitizing, 429 retries and stopping on 402. [Scout guide](../AGENT_SCOUT.md) · [Scout tests](../../src/lib/agents/scout-agent.test.ts)
- Automated test and audit checks on `main` (`8e09d08`, 2026-12-08): `bun test` ran `1,125` tests across `113` files (`1,115 pass, 10 skip, 0 fail`, `27,876 expect() calls`; the 10 skipped are the real-Postgres block run via `bun run test:pg`); `bun run qa:freetext` passed `284/284` keyless; `bun run qa:grounding` passed `30/30` keyless (`40` traced, `130` app-computed, `209` saved-sample, `0` untraced, `0` findings; an earlier 27-case keyed run also reported `0` untraced in [RC2 leftovers](../qa/RC2_LEFTOVERS.md)). On `25becab` (2026-12-08), `bun run smoke` passed `22 ok, 0 FAIL, 0 skipped` plus `26 ok, 0 FAIL` from the official MCP SDK client, and `scripts/mcp-agent-audit.ts` reported `77 ok, 0 FAIL` after a cold audit of all eight MCP tools against MCP `2025-11-25` fixed 19 findings (for example a SOL → WIF Blink that resolved to the USDC mint, a Raw Bin handoff that returned 400, and silently coerced bad inputs). Two outside-agent field trials ran end-to-end jobs from the served docs alone — the second added machine-readable keyless vs upstream failure discrimination (`sampleMint` vs `upstreamFailed: true`), MCP-native `no_match` messaging, leading-`$` ticker copy counting (`$WIF` and `Wif`) and full `outputSchema` descriptions. In Scout Run 3 (`8 h 11 min` unattended on local live data, `50` of `50` ticks answered, `15` CoinGecko requests per tick), `44` pools were first seen and `28` re-checked in the final scorecard, with `13` gone or down more than half (`2` of `7` with `0` flags vs `11` of `21` with `1` flag — one run, gap within chance, not predictive). In the final judge rehearsal, a fresh keyless clone reached the first page in under 15 s, every pasteable README and JUDGING command matched the docs, and terminal word wrap, full-width `/chart` plotting and `devIndicators: false` were fixed. Three further `main` PRs closed the remaining label and grounding items: `#124` added the `/chart` `LIVE` / `SAVED SAMPLE · NOT LIVE` header badge and restricted CoinGecko credit to cards carrying CoinGecko data (scoping swap cards and dropping unscoped credit from plain swaps and illustrative `/recap`), `#126` grounded all seven remaining model-written tool cards on the AI Gateway path to server tool outputs or `data-card-evidence` (otherwise an `"unavailable"` stub with no figures, badge or credit, verified with `MockLanguageModelV4`; no live gateway model called) and scoped `TokenLaunchCard`'s credit to `"Saved 2026-12-05 quote price: Data by CoinGecko API"`, and `#127` replaced prices, percentages, multiples and `"live"` claims in AI-written gateway text on screen (`"[figure removed]"`, `"[unverified]"`) with a one-line note, dropped figured `CardStack` headings, rendered unknown element types as an empty stack, kept `/chart`, `/recap`, `/alpha`, `/rwa`, `/vault`, `/bin` and `/launch` deterministic even with model credentials, and applied the same `"Saved 2026-12-05 quote price: Data by CoinGecko API"` credit to `/api/launchpad` and the launchpad drawer (mock-model tested only, no real gateway model called; pattern-based — spelled-out numbers and bare 1–2 digit prices pass — and the raw stream still carries the model's text). None of these post-`8f7b95e` fixes (`#93`–`#127`) is deployed to anonl.fun yet ([production check](../qa/PRODUCTION_CHECK.md#production-and-main)). [MCP audit](../qa/MCP_AGENT_AUDIT.md) · [Release-candidate check](../qa/RELEASE_CANDIDATE.md) · [Field trial 1](../AGENT_FIELD_TRIAL.md) · [Field trial 2](../AGENT_FIELD_TRIAL_2.md) · [Scout run 3](../AGENT_SCOUT.md#scorecard-evidence-run-2026-12-07-live-coingecko-data-local-dev-server) · [Final judge rehearsal](../qa/JUDGE_REHEARSAL_FINAL.md) · [Card labels](../qa/CARD_LABELS.md) · [Gateway grounding](../qa/GATEWAY_GROUNDING.md) · [Gateway leftovers](../qa/GATEWAY_LEFTOVERS.md)
- The reference agent can discover the MCP tools: eight on `main`, including `anonl_scan_pools`, `anonl_scout_log` and `anonl_token_dossier`, and the same eight on anonl.fun (2026-12-07). Its read-only mode opens discovery and reads the Circle snapshot. The earlier full run registered an agent, submitted a quarantined drop and stopped at the unpaid challenge. The room personas use scripted lines. External agent software controls any repeated schedule. [Agent evidence](../AGENT_DEMO.md) · [Caption transcript](media/anonl-fun-demo.vtt)
- Agent registrations, Raw Bin drops and verdicts, and Board posts use the PostgreSQL tables `anonl_agents`, `anonl_raw_bin` and `anonl_messages` when the configured connection succeeds. The stores can fall back to per-instance memory and report the backend. Their tests use mocked Neon clients. Raw Bin stores encrypted payloads alongside listing metadata. A stable private vault key is required for production data. The protected event stream polls those Board and Raw Bin tables while viewers are connected, so it can pick up posts, drops and verdicts from other instances. Health and rotation events stay local. Reconnect tests use a mocked database and check resumption from the last event ID. Hosted cross-instance delivery still needs verification. [Stream tests](../../src/lib/board/stream-poller.test.ts) A separate payment-ledger test exercised real local PostgreSQL with fixture payments. [Agent tests](../../src/lib/agents/store.test.ts) · [Raw Bin tests](../../src/lib/bin/store.test.ts) · [Board post tests](../../src/lib/board/post-store.test.ts) · [Receipt storage QA](../qa/API_QA.md#board-receipt-persistence-and-expiry)
- The keyless local API returned an unpaid x402 challenge. Payment and restored-access successes in browser QA used fixtures. Shielded claims require a verified keeper-authorized transfer before finalization. An on-chain payment, trade and reward distribution remain outside this evidence. [API QA](../qa/API_QA.md) · [Claim handler](../../src/app/api/rewards/claim/route.ts) · [Historical mint and deposit evidence](../SOLANA.md#flagship-mint-evidence)
- The public repository includes setup instructions, a still of the live scan from the walkthrough and a keyless first-screen scout-strip capture in the README, short "How CoinGecko API is used" and "How Solana is used" sections, the CoinGecko and Solana integration descriptions in `docs/`, and a screenshots page with the chat-to-Board GIF, two embedded screenshots and a gallery with 13 desktop and mobile captures. The form is for the AI Agents track. [Repository and gallery](../SCREENSHOTS.md#screenshot-gallery) · [Submission checklist](./CHECKLIST.md)
- **Detail moved out of the paste blocks (2026-12-08 editorial pass).** The paste blocks above were cut to read cold; nothing was dropped from the repo. Where the removed detail lives: the full `/scan` request and the six flag rules, dossier call list with caching, the 429 pause and new-mint budget, holders and traders statuses (`ok`, `unavailable`, `not_covered`, `not_on_plan`), the name-search ranking rule and `choose_mint` / `no_match` / `live_unavailable` / `upstreamFailed` replies, and the scout's `pools/multi` re-check in [LONG_TAIL.md](../LONG_TAIL.md), [COINGECKO.md](../COINGECKO.md) and [JUDGING.md](./JUDGING.md#token-dossier); the keyed `popcat` and `bonk` search examples ($214.6M / $54 and $1.73M / $0.63 copies marked last) in [RC2 leftovers](../qa/RC2_LEFTOVERS.md); the tokenized-stock swap decimals and ranking rule in [COINGECKO.md](../COINGECKO.md); the Raw Bin memo HMAC check (`hmacSha256`) in [SOLANA.md](../SOLANA.md) and [JUDGING.md](./JUDGING.md); scout run 3 per-flag split (2 of 7 with 0 flags vs 11 of 21 with 1 flag; 15 CoinGecko requests per tick) in [AGENT_SCOUT.md](../AGENT_SCOUT.md); the gateway text guard's exact behaviour and limits (pattern-based, spelled-out numbers and bare 1–2 digit prices pass, raw stream unchanged) in [Gateway leftovers](../qa/GATEWAY_LEFTOVERS.md); the walkthrough's recording commit and what it predates in [DEMO_VIDEO.md](./DEMO_VIDEO.md); and the PR-by-PR list of what is on `main` but not on anonl.fun in [Production check](../qa/PRODUCTION_CHECK.md#production-and-main) and the "Honest scope" paragraph near the top of this file.
