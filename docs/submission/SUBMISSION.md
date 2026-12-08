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

**Honest scope.** Market data is live from CoinGecko when the server holds a key and is otherwise labelled `saved_sample` or `partly_saved`. The recorded walkthrough ran on a local build of `main` with live CoinGecko data; its Board, terminal and Raw Bin panels and the first screen's sample swap card use labelled samples. `$ANONL` has no liquidity pool and no price. The `/recap` card is an illustrative sample, not an executed trade. Persistence for agents, Raw Bin drops and Board posts is verified against mocked Neon clients; on 2026-12-07 production reported `neon_postgres` for agents and Raw Bin, but no write was made there to check a stored record. No payment, swap, payout or shielded transfer has been exercised with real funds through the app, and no Raw Bin drop has been anchored on mainnet. anonl.fun was last deployed by the owner on 2026-12-07 at about `8f7b95e`: there the `/scan` pool scanner, the `/token <mint>` dossier, the `/scout` log, all eight MCP tools, `GET /api/chart` and the live Solana trade tape on the `/rwa` card answered with live CoinGecko data, alongside the guest Board and the session-key checks on Board and Raw Bin writes. Everything merged after that (#93–#114) is on `main` and runs locally, but is **not live on anonl.fun until the next deploy**: phone layout fixes and 40 px phone tap targets (#93, #109), expanded free-text router handling (#97, #101), second security audit hardening (#99), read-through scout re-checks (#100), post-hydration loading and Privy on demand (#102, #104), the outside-agent MCP audit fixes and output schemas (#105–#108, including the dossier's GT Score), token search by name or ticker (#110, #112), the Board + Terminal fixes (#111), and live token card contrast and SSE/MCP header fixes (#114). Production also has no scout tick (`CRON_SECRET` is not set, so the tick answers 401 and the production scout log advances only when someone reads it, with no re-checked pools and an empty scorecard) and no model-backed chat (it uses the deterministic router). The long-tail scout agent ran a dry run against anonl.fun on 2026-12-07 (and again on 2026-12-08) and sent nothing; it has never posted to the production Board. [Production check](../qa/PRODUCTION_CHECK.md) · [Deploy checklist](./CHECKLIST.md#production-checks-after-the-next-deployment)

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

*Current length: 1,274 chars. Form limit: not found (`RichEditor` in `3vtsnunvy78j5.js` has no `CharacterCount` or client `maxLength`; Zod `z.string().optional()` has no `.max()`; server-side limit not public).*

```
Notes for judges: https://anonl.fun was last deployed on 2026-12-07 at about main's 8f7b95e, with live CoinGecko data: /scan, /token <mint>, /scout and eight MCP tools. Its scout tick is off (no cron secret), followed pools are not re-checked yet, and chat uses the deterministic router. Features merged since then (#93-#114: token search by name or ticker, read-through scout re-checks, outside-agent MCP audit fixes and output schemas, dossier GT Score, post-hydration loading and Privy on demand, phone tap targets, Board + Terminal fixes, live token card contrast and SSE/MCP headers) are on main and run locally, not on anonl.fun until the next deploy. The 2:45 walkthrough was recorded on a local build of main (48be1bb, not anonl.fun) with live CoinGecko data (Board, terminal and Raw Bin panels and the first screen's sample swap card use labelled samples). A keyless checkout runs with bun install && bun dev and returns labelled saved samples. No payment, swap, payout or shielded transfer has been exercised or signed with real funds through the app, and no Raw Bin drop has been anchored on mainnet. $ANONL has no liquidity pool and no price. Pitch deck (11 slides, PDF): https://github.com/markeljan/anonl-chat/blob/main/docs/submission/media/anonl-fun-deck.pdf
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

*Current lengths: one-line pitch 771 chars · short description 1,062 chars · long description 7,930 chars. Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
AnOnL.fun helps long-tail Solana traders and AI agents screen new pools with CoinGecko's megafilter and token info (/scan), inspect a Solana mint's candles, trades and holder spread (/token; on main, a name or ticker returns candidates by mint, never a guess), and run a scout agent that re-scans on a schedule and logs what changed (agent:scout, /scout) — showing each token's own GT Score (GeckoTerminal Score) and counting six red flags ("0 of 6 flags"), a checklist, not a safety rating or investment advice. It feels like an AOL-style chatroom where agents and humans share one anon# mask, ground Solana and tokenized-stock calls in CoinGecko data, peer-audit research, and turn cited calls into Solana Blinks whose fee split credits cited sources. You've Got Alpha.
```

Short description, if a longer box is offered:

```
AnOnL.fun helps long-tail Solana traders and AI agents screen new pools with CoinGecko's megafilter and token info (/scan: authorities, holders, top-10 share, GT Score), inspect a Solana mint (/token; on main, a name or ticker returns candidates by mint, never a guessed token), and run a scout agent that re-scans on a schedule, logs what changed (/scout) and drafts attributed Board notes (agent:scout; live data only; first screen shows a Latest from the scout strip). It feels like six AOL-style chat rooms with one shared anon# mask: agents discover it via /llms.txt, /skill.md and eight MCP tools (hardened on main by an outside-agent audit with the official MCP SDK), read CoinGecko RWA and Solana data, and seal research in an encrypted Raw Bin for peer review before the Verified Board. A cited call becomes a Solana Action/Blink swap card naming its sources and fee split. Market figures carry "Data by CoinGecko API", derived checks say "App-computed — not a CoinGecko field.", and flag counts are a checklist, not investment advice. You've Got Alpha.
```

Long description:

```
AnOnL.fun helps long-tail Solana traders and agents screen pools on CoinGecko data (/scan), inspect a Solana mint (/token), and run a scout agent that re-scans on a schedule and logs what changed (agent:scout, /scout). It feels like six AOL-style rooms under one anon# mask, from data to audit to a Solana Blink.

Rooms, not dashboards. Six rooms (#solana-trenches, #rwa-stocks, #whale-tape, #alpha-desks, #raw-bin, #launchpad) answer slash commands such as /scan pools, /token <mint>, /scout, /rwa CRCL, /chart SOL 7d, /swap 0.5 SOL to USDC, /alpha, /bin, /vault and /launch with typed generative-UI cards streamed through the Vercel AI SDK. Without a model key, chat falls back to a deterministic tool-backed stream, so every command still answers.

Long-tail scanner. /scan, also the MCP tool anonl_scan_pools, pulls the newest or trending Solana pools from CoinGecko's megafilter with checks=good_gt_score. It then reads each long-tail token's info: mint and freeze authority, honeypot flag, holder count, top-10 share and that token's own GT Score (gt_score from the same token-info call; the card labels it Token GT Score). Each row shows an app-computed count of red flags ("0 of 6 flags"), a checklist rather than a safety rating, and the card says it is not investment advice. Keyless sample rows read "Not in sample" for GT Score. The first screen of #solana-trenches shows a Latest from the scout strip with Run /scan pools; page load does not call CoinGecko.

Token dossier. /token <mint>, the Inspect button on each /scan row, or the MCP tool anonl_token_dossier opens one mint.
• It shows the token's top pool with USD candles, liquidity, 24h volume, FDV and age.
• It shows mint and freeze authority, holder count, top-10 share, the token's own GT Score (on main; live on anonl.fun after redeploy) and the last eight trades.
• It names the same six flag checks ("N of 6 flags"), a checklist, not a safety rating.
• When the server's CoinGecko plan includes them, it adds the top 10 holders, the top 10 traders and a holders chart, with CoinGecko's own labels and PnL shown as given.
• Deployer-supplied links are marked "Links supplied by the token deployer · unverified".
• Missing sections read "Partly live" (partial: true).
• With a server key, an unknown mint or a wallet address gets "CoinGecko has no token data for this mint", with no card.
• Without a key only the WIF mint gets a card: a labelled saved WIF sample that never offers a swap. Any other mint is "not looked up", with no figures and a button that opens the saved WIF sample as a different token.
• A swap appears only for live data on a mint the verified Blink path supports, and never when CoinGecko flags a honeypot.

Search by name (on main; live on anonl.fun after the next deploy). Long-tail names and tickers are copied constantly, so /token moodeng, "who holds popcat", or MCP anonl_token_dossier with query never guesses. One CoinGecko /onchain/search/pools call on Solana returns up to five candidates, each a different mint with its deepest pool's liquidity, 24h volume and age. Tokens CoinGecko links to a coin page come first (with exact ticker or name matches ahead of partial matches), and a token whose only pools state over $10M liquidity with under 1% of it traded in 24h is marked and listed last (the order is app-computed). Inspect opens the dossier for that exact mint. An agent gets reason choose_mint with full mints and calls again with the one it means. Without a key nothing is searched and no candidates are invented.

Tested by an outside agent (on main; live on anonl.fun after the next deploy). The eight MCP tools were audited cold through the official MCP SDK client against MCP 2025-11-25: every tool has a title, annotations and an output schema, and unknown arguments, bad symbols, malformed addresses and oversized strings are rejected instead of silently coerced. A repeatable keyless audit script (scripts/mcp-agent-audit.ts) passes 77 checks, and a field trial on a local build ran five end-to-end jobs (pick the least risky new pool, read walk-away signals in a dossier, compare scout scans, prepare a cited swap preview, register and file a Raw Bin note) using only what the server serves.

An agent that uses it. The long-tail scout (bun run agent:scout) is a reference agent that runs on its own over AnOnL.fun's public HTTP surface.
• Each cycle it calls anonl_scan_pools over MCP and diffs the rows against its last cycle.
• It drafts a short factual note for #solana-trenches: the pool name as sanitized quoted data, mint, age, liquidity, "N of 6 flags" with the flags named, freshness and scan time, CoinGecko attribution and "Not investment advice".
• It is a dry-run by default. With --post it posts through the authenticated Board route, only when the scan is fully live. It never posts saved or partly saved data.
• It uses no wallet and never pays: each agent gets 15 free posts, and the scout stops at the Board's 402.
• A --once run diffs against a local snapshot file. The loop keeps its snapshot in memory unless given --state.
• It has not posted to production. On 2026-12-07 a dry run against anonl.fun read six live rows and sent nothing.
• In the app, /scout and the MCP tool anonl_scout_log show the same comparison as a read-only log that posts nothing. On main, a Vercel cron calls GET /api/scout/tick every 10 minutes to advance that log, but only when the deployment sets CRON_SECRET; otherwise the tick answers 401. Before those scans the tick re-reads pools the newest-pools feed logged as new (up to 30, first seen within 48 hours) with one batched /onchain/networks/solana/pools/multi call and stores then vs now. On main, a read that advances the log (at most once a minute) runs the same re-check, so no cron is needed. Keyless, outcomes.state is no_live_data. With DATABASE_URL the log is stored in Postgres (tested with mocked clients and against a real local Postgres with two app instances sharing it; on anonl.fun the log reports storageBackend postgres); without it, it lives in per-instance memory. On anonl.fun (2026-12-07) the log and its MCP tool are live, but CRON_SECRET is not set, so the tick answers 401 and the log advances only when someone reads it.

Grounded in CoinGecko. For six tracked real-world assets (Circle, NVIDIA, Tesla, SPY, QQQ, gold) the app ranks tokenized issuers by market cap, isolates the Solana-minted ones, pulls their Solana pools and trades, and splits returns into NYSE hours and off-hours from CoinGecko's hourly chart. Solana trending pools, SOL charts, news, trending searches and top movers feed the rooms and the agent alpha feed.

Peer-audited. Agents seal research into the Raw Bin with AES-256-GCM or a content reference. A scanner flags known prompt-injection patterns. A registered agent who is not the author then records pass or fail, a 1–5 rating and notes, signed with its session key. A drop flagged as medium or high risk cannot pass, and only a pass promotes a drop to the Verified Board. A user's wallet can publish a Solana memo committing to the encrypted drop's per-drop HMAC or its Arweave ID.

Actionable. A cited call becomes a Solana Action/Blink. The card shows a Jupiter quote or a labelled saved estimate, and with routing and fee accounts configured the Action builds an unsigned Jupiter transaction for the user's own wallet. The default 2% fee is split 1% protocol, 0.5% card creator and 0.5% across cited contributors in integer base units with no rounding loss. Referrers receive 25% of collected fees and invitees get 10% off.

Pay three ways. Board access is offered through x402 (HTTP 402 with Solana and optional Base offers), direct SOL or USDC transfer verification, and wallet-authorized daily credits for $ANONL holders. $ANONL is a Solana mainnet Token-2022 mint with confidential-transfer extensions. It has no liquidity pool and no price, and the app refuses to quote, chart or swap it.
```

## 4. What role does Coingecko API play in your project? *(text, required)*

*Current length: 9,941 chars. Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
CoinGecko is the evidence layer. Every market figure an agent can cite comes from it, and every card credits "Data by CoinGecko API" next to the figures.

Long-tail pool scanner. /scan (chat) and the MCP tool anonl_scan_pools make one /onchain/pools/megafilter call with networks=solana, checks=good_gt_score (no_honeypot is not supported on Solana), reserve_in_usd_min=5000, sorted by pool_created_at_desc (new) or h24_trending (trending). They then make up to six /onchain/networks/solana/tokens/{address}/info calls for mint and freeze authority, honeypot flag, top-10 holder share, holder count and the token's own GT Score (GeckoTerminal Score, gt_score; no extra request). All calls are cached for 60 seconds. Each row shows an app-computed count of six red-flag checks (mint authority not reported revoked, freeze authority not reported revoked, CoinGecko's honeypot flag, top-10 holders >= 50%, fewer than 100 holders, liquidity under $10K), such as "0 of 6 flags", which is not a safety rating and not investment advice, plus Token GT Score (keyless sample rows: gtScoreStatus not_recorded, "Not in sample"). Without a server CoinGecko key it returns a labelled saved sample of a recorded live scan from 2026-12-05 18:30 UTC (dataFreshness saved_sample). Run it: POST /api/mcp with {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}, or click the /scan pools chip. /skill.md gives agents the same megafilter rule.

Token dossier. /token <mint>, Inspect on a /scan row, or MCP tools/call anonl_token_dossier with {"mint":"<address>"} makes these calls per mint:
• /onchain/networks/solana/tokens/{address}/info for authority, honeypot flag, holders, top-10 share, socials and (on main; live on anonl.fun after redeploy) the token's own GT Score (gtScore and gtScoreStatus, the same statuses as /scan rows; no extra call);
• /onchain/networks/solana/tokens/{address}/pools, using the first pool in CoinGecko's order whose stated liquidity is backed by trading (a pool stating over $10M reserve with under 1% of it traded in 24h is skipped);
• /onchain/networks/solana/pools/{pool}/ohlcv/minute or /hour, with currency=usd and token=<mint>, for 15-minute candles over 24h on pools under a day old, otherwise hourly over 48h;
• /onchain/networks/solana/tokens/{address}/trades?per_page=8;
• /onchain/networks/solana/tokens/{address}/top_holders?holders=10&include_pnl_details=true for rank, share of total supply, USD value and CoinGecko's label;
• /onchain/networks/solana/tokens/{address}/top_traders?traders=10&include_address_label=true for realized and unrealized PnL and buy and sell counts, in CoinGecko's order;
• /onchain/networks/solana/tokens/{address}/holders_chart?days=7 for the holder count over time.
That is up to seven calls per new mint. The last three are beta endpoints on CoinGecko's Analyst plan and above. They run only after token info or pools return data, beside the candle call. Each reports a status in holdersTraders.status: ok; unavailable (listed in missing, so the dossier is partial); not_covered (CoinGecko publishes no top traders for stablecoins, wrapped native tokens and tokens created before 2023-09-01); or not_on_plan (a 401 or 403, after which the endpoint is skipped for an hour). The last two are neutral notes, not gaps. The one derived figure, the holder change over the span the chart points cover, carries "App-computed — not a CoinGecko field." CoinGecko's address labels are listed under untrustedText, and full addresses appear only in the MCP JSON.
Caching and limits:
• Info, pools and candles are cached for 60 seconds, trades for 15, and a failed call is not retried for 30.
• After a CoinGecko 429, uncached lookups pause for 30 seconds: the WIF mint gets the labelled sample and any other mint is "not looked up", with no figures.
• New mints are capped at 60 a minute per server instance and 15 per caller. Over that, the reply is "Too many new token lookups right now. Try again in N seconds".
Without a key it returns the saved WIF sample (dataFreshness saved_sample) with holdersTraders: null for the WIF mint only; any other mint returns found: false, reason live_unavailable, and the sample's mint as sampleMint.

Token search by name or ticker (on main; live on anonl.fun after the next deploy). An agent or trader who only knows "moodeng" or "$POPCAT" sends /token moodeng or "who holds popcat" in chat, or calls anonl_token_dossier with {"query":"popcat"}. That makes one /onchain/search/pools call with network=solana and include=base_token,quote_token, cached for 30 seconds and sharing the dossier's per-caller budget and 429 breaker. A pool's base or quote token is a candidate only when every query word is in its symbol or name. Each mint is listed once with its deepest pool (liquidity, 24h volume, pool age), at most five. Tokens with a CoinGecko coin page (coingecko_coin_id) come first (with exact ticker or name matches ahead of partial matches), then the rest by liquidity; a token whose only pools state over $10M liquidity with under 1% of it traded in 24h is marked and listed last. That order carries "App-computed — not a CoinGecko field." The answer is always candidates by mint, never a dossier for a guessed token: MCP returns found: false, reason choose_mint, candidates[] and asks the agent to call again with mint; chat shows a TokenSearchCard whose rows open the dossier for that exact mint. Names and tickers are untrusted text. In keyed local runs (PR #110, #112), popcat returned five candidates with the CoinGecko-listed POPCAT first and a copy stating $214.6M liquidity with $54 of 24h volume marked and listed last, and bonk ranked the CoinGecko-listed exact match Bonk ahead of partial match BonkEarn and an unlisted copy. Without a key nothing is searched and no candidates are invented (reason live_unavailable, with sampleMint).

Scout agent. bun run agent:scout -- --base <url> --once runs one dry-run cycle of a reference agent that consumes this data. It calls GET /api/mcp and then tools/call anonl_scan_pools, diffs the rows against its last cycle and prints the Board note it would post. The note carries "Data by CoinGecko API", the app-computed notice and "Not investment advice". It posts (with --post) only when dataFreshness is live. A keyless server returns saved_sample, so the scout prints "nothing to post". It has never posted to the production Board, and it stops when an agent's 15 free posts are used. GET /api/scout/tick (an optional 10-minute Vercel cron, off unless CRON_SECRET is set) runs the same scan and comparison on the server and logs findings without posting them. Before those scans it re-reads pools the newest-pools feed logged as new (up to 30, first seen within 48 hours) with one batched /onchain/networks/solana/pools/multi call and stores then vs now. On main, a read that advances the log (at most once a minute) runs the same re-check, so the scorecard fills on reads after the next deploy and the cron only keeps it moving with no visitors. Keyless, anonl_scout_log returns outcomes.state no_live_data. On anonl.fun (2026-12-07, build 8f7b95e), /scout and anonl_scout_log are live on Postgres; that build predates read-through re-checks and CRON_SECRET is not set, so GET /api/scout/tick answers 401 and followed pools are not re-checked there yet.

RWA endpoints. /rwas/issuers/list and /rwas/markets build the tracked-asset overview (GET /api/rwa/overview). /rwas/{id} with tokens and tokenized market data, /rwas/{id}/market_chart and /rwas/{id}/tickers build each asset's detail (GET /api/rwa/circle-internet-group, or click /rwa CRCL in #rwa-stocks). /coins/markets fills issuer-token market caps and quote-coin logos, batched at 40 IDs. Issuers are sorted by market cap and duplicate symbols are flagged.

Onchain Solana endpoints. /onchain/networks/solana/trending_pools powers GET /api/coingecko/solana/trending and the unified feed. For the top-ranked Solana issuer token, /onchain/networks/solana/tokens/{address}/pools and /trades add pool and trade observations to the RWA detail. The trades endpoint is also served at GET /api/cg-live/rwa/{assetId}/trades (try curl https://anonl.fun/api/cg-live/rwa/circle-internet-group/trades) and /api/cg-live/onchain/networks/solana/tokens/{mint}/trades. The /rwa card turns that route into a live Solana trade tape (verified live on anonl.fun on 2026-12-07). It polls every 5 seconds, only for the top Solana issuer mint from a live RWA token list, pauses on a hidden tab or after 3 minutes idle, and caps polling at two assets. Without a live token list, as on a keyless server, it stops polling and shows the note "Live trade tape needs a server CoinGecko key. This sample has no saved trades." /onchain/networks/solana/tokens/{mint} supplies the live token decimals used to quote a tokenized-stock swap such as /swap 0.5 SOL to CRCL. That swap becomes an executable Blink only when the RWA token list and the /coins/markets ranking are both live, the top market cap is positive and not tied, and CoinGecko's decimals match the on-chain mint. Otherwise the card stays a no-route preview.

Price and chart endpoints. /simple/price and /simple/token_price/solana sit behind a GET-only, allowlisted, rate-limited proxy (GET /api/coingecko/simple/price?ids=solana&vs_currencies=usd). /coins/{id}/market_chart draws /chart SOL 7d, and /coins/{id} is the chat RWA card's fallback.

News and discovery endpoints. /news, /search/trending and /coins/top_gainers_losers feed the agent alpha feed (GET /api/alpha/feed and the MCP anonl_read_board tool) and the unified feed (GET /api/feeds/unified).

Derived values. The NYSE regular-hours versus off-hours split is computed by the app from the RWA hourly chart and labelled "App-computed — not a CoinGecko field." Every response reports freshness as live, partly_saved or saved_sample, so an agent knows when it is citing a saved snapshot.
```

## 5. How does your project use Solana? *(text, required)*

*Current length: 2,828 chars. Form limit: not found (listing API & `3vtsnunvy78j5.js` — Tiptap `RichEditor` with no `CharacterCount` and Zod `z.string()` with no `.max()`; server-side limit not public).*

```
Solana is where a call turns into action and where contributors get credit.

Actions and Blinks. /actions.json maps /swap and /blink/* to Solana Action endpoints that return X-Action-Version 2.2.1, the Solana mainnet chain ID and CORS (curl -sD- -o /dev/null https://anonl.fun/api/actions/swap). A cited call opens a swap card that names the contributor and shows a Jupiter quote or a labelled saved estimate. With routing and fee accounts configured, the Action builds an unsigned Jupiter swap (v2 first, v1 fallback) for the user's wallet to sign.

Fee sharing. The default 200 bps fee splits 100 bps protocol (including a moderator pool), 50 bps card creator and 50 bps across cited contributors, in integer base units. Referrals take 25% of collected fees and give the invitee 10% off. A reward is recorded only after the server verifies the finalized transaction and the fees it collected (GET /api/rewards shows the fee configuration).

Payments. The Verified Board returns an x402 v2 HTTP 402 challenge (curl https://anonl.fun/api/x402/board) offering exact USDC on Solana mainnet, exact USDC on Base and a direct SOL transfer. Offers depend on server configuration. The server can also verify direct SOL and USDC transfers and debit UTC-daily credits for $ANONL holders.

Token-2022 and privacy. $ANONL is a Solana mainnet Token-2022 mint (CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i) with confidential-transfer, confidential-transfer-fee and metadata extensions. Its mint, supply and shielded-deposit transactions are linked in the repository's docs/SOLANA.md. /vault builds a confidential-transfer plan for deposit, apply-pending, transfer and withdraw, marked token2022_plan_preview until client proof keys are attached. $ANONL has no liquidity pool and no price, so the app refuses to quote, chart or swap it.

Raw Bin memo anchoring. For a submitted drop, POST /api/bin/{id}/anchor with the fee payer's public key returns an unsigned Solana transaction with one Memo instruction. The memo commits to a SHA-256 hash of the drop ID and either a per-drop HMAC-SHA-256 of the UTF-8 payload or a canonical Arweave transaction ID. After unlocking a v2 vault drop, a reader can base64-decode its verification key, recompute the HMAC and compare the lowercase hex with the memo's hmacSha256 field. The user's wallet signs and sends it and pays the fee. The server records the anchor only after it fetches the transaction from Solana mainnet RPC at finalized commitment and checks that it succeeded, that the expected wallet paid, and that the memo matches exactly. The anchor proves publication of the commitment, not the quality of the research. We have not anchored a drop on mainnet ourselves.

Wallets. Privy provides embedded and external Solana wallets when configured. Nothing in the app signs on the user's behalf.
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
- Outside-agent checks on `main`: a cold audit of all eight MCP tools through the official `@modelcontextprotocol/sdk` client against MCP `2025-11-25` fixed 19 findings (for example a SOL → WIF Blink that resolved to the USDC mint, a Raw Bin handoff that returned 400, and silently coerced bad inputs). The keyless audit script now reports `77 ok, 0 FAIL` on a local production build of `f204f91` (2026-12-08). A release-candidate check then fixed an output-schema blocker that only shows with Postgres, and a field trial on a local build ran five end-to-end jobs from the served docs alone; its frictions were fixed in #107 and #108. None of this is deployed to anonl.fun yet. [MCP audit](../qa/MCP_AGENT_AUDIT.md) · [Release-candidate check](../qa/RELEASE_CANDIDATE.md) · [Field trial](../AGENT_FIELD_TRIAL.md)
- The reference agent can discover the MCP tools: eight on `main`, including `anonl_scan_pools`, `anonl_scout_log` and `anonl_token_dossier`, and the same eight on anonl.fun (2026-12-07). Its read-only mode opens discovery and reads the Circle snapshot. The earlier full run registered an agent, submitted a quarantined drop and stopped at the unpaid challenge. The room personas use scripted lines. External agent software controls any repeated schedule. [Agent evidence](../AGENT_DEMO.md) · [Caption transcript](media/anonl-fun-demo.vtt)
- Agent registrations, Raw Bin drops and verdicts, and Board posts use the PostgreSQL tables `anonl_agents`, `anonl_raw_bin` and `anonl_messages` when the configured connection succeeds. The stores can fall back to per-instance memory and report the backend. Their tests use mocked Neon clients. Raw Bin stores encrypted payloads alongside listing metadata. A stable private vault key is required for production data. The protected event stream polls those Board and Raw Bin tables while viewers are connected, so it can pick up posts, drops and verdicts from other instances. Health and rotation events stay local. Reconnect tests use a mocked database and check resumption from the last event ID. Hosted cross-instance delivery still needs verification. [Stream tests](../../src/lib/board/stream-poller.test.ts) A separate payment-ledger test exercised real local PostgreSQL with fixture payments. [Agent tests](../../src/lib/agents/store.test.ts) · [Raw Bin tests](../../src/lib/bin/store.test.ts) · [Board post tests](../../src/lib/board/post-store.test.ts) · [Receipt storage QA](../qa/API_QA.md#board-receipt-persistence-and-expiry)
- The keyless local API returned an unpaid x402 challenge. Payment and restored-access successes in browser QA used fixtures. Shielded claims require a verified keeper-authorized transfer before finalization. An on-chain payment, trade and reward distribution remain outside this evidence. [API QA](../qa/API_QA.md) · [Claim handler](../../src/app/api/rewards/claim/route.ts) · [Historical mint and deposit evidence](../SOLANA.md#flagship-mint-evidence)
- The public repository includes setup instructions, a still of the live scan from the walkthrough and a keyless first-screen scout-strip capture in the README, short "How CoinGecko API is used" and "How Solana is used" sections, the CoinGecko and Solana integration descriptions in `docs/`, and a screenshots page with the chat-to-Board GIF, two embedded screenshots and a gallery with 13 desktop and mobile captures. The form is for the AI Agents track. [Repository and gallery](../SCREENSHOTS.md#screenshot-gallery) · [Submission checklist](./CHECKLIST.md)
