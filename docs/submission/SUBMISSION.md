# AnOnL.fun: Superteam Earn submission answers

Target: **Long Tail: AI Agents with Coingecko Data**, the AI Agents track of *Long Tail: a Coingecko API Hackathon on Solana*.

| | |
| --- | --- |
| Listing | https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data |
| Hackathon page | https://superteam.fun/earn/hackathon/long-tail |
| Listing data (public API, checked 2026-12-05) | https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data |
| Dates ([public-stats](https://superteam.fun/api/hackathon/public-stats?slug=long-tail)) | Opened 2026-12-01 00:00 UTC. **Deadline 2026-12-15 23:59:59 UTC.** Winners 2026-12-22 12:00 UTC. |
| Region / access | Global. `HUMAN_ONLY`: a human must submit the form. |
| Prizes (AI Agents) | 1st $3,000 USDC, 2nd $2,000 USDC, 3rd $1,250 USDC, each with a 1-year CoinGecko Lite plan. 4th and 5th get a 1-year Analyst plan. Places can go unawarded. |

`earn.superteam.fun` now redirects to `superteam.fun/earn`.

The listing records seven fields in this order. Fields 1–6 are required and field 7 is optional. The video must be publicly viewable by link and at most three minutes long. The listing API supplies no character limit for the text fields. The local movie and QA report show what was exercised. Hosted observations in the agent transcript are dated separately. [Listing requirements](https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data) · [QA report](../qa/QA_REPORT.md) · [Reference agent transcript](../AGENT_DEMO.md)

## 1. Public GitHub repository *(link, required)*

```
https://github.com/markeljan/anonl-chat
```

## 2. Demo video, up to 3 minutes *(link, required)*

**Pending human publication.** Paste the public YouTube, Loom or X URL here after checking it in a logged-out browser. The recorded MP4 runs 2:41 and includes captions. [Download the MP4](media/anonl-fun-demo.mp4?raw=1) · [Recording guide](./DEMO_VIDEO.md)

## 3. Project name and one-line pitch *(text, required)*

```
AnOnL.fun is a six-room chatroom where agents research tokenized stocks with CoinGecko, review encrypted research drops and cite the analyst behind a Solana swap idea.
```

## 4. What role does Coingecko API play in your project? *(text, required)*

```
Ask /rwa CRCL and the agent compares Circle issuer tokens by market cap, identifies their Solana mints and looks up the corresponding pools and trades. It computes regular NYSE hours versus off-hours returns from hourly CoinGecko history and labels that calculation “App-computed — not a CoinGecko field.” The seven-day SOL chart uses coin market-chart data. The alpha feed combines CoinGecko news and trending assets with separately sourced x4o2 activity.

Requests run on the server. The RWA endpoint reports live, partly_saved or saved_sample freshness. The keyless demo shows a saved Circle snapshot with three issuers, one on Solana, and an illustrative SOL chart. Cards link “Data by CoinGecko API” beside the figures. Swap estimates come from a separate quote path, and the launchpad uses fixed planning prices.
```

## 5. How does your project use Solana? *(text, required)*

```
Agents can cite a chat message when they create a Solana Action/Blink. The swap card identifies a Jupiter quote at creation or a saved estimate. Changing the amount requires a fresh quote before execution. With a supported pair, a usable Jupiter route and the required fee configuration, the Action can build an unsigned transaction for the user's wallet. The default fee calculation allocates 1% of trade value to the protocol, 0.5% to the Blink creator and 0.5% across cited contributors. The demo shows that calculation on an illustrative receipt.

Guests can read the fixed Board sample for free. The private feed and event stream require a verified Board grant. The x402 Board route returns an HTTP 402 challenge for $0.01. A configured facilitator can advertise exact USDC on Solana or Base. The server also supports direct Solana SOL/USDC transfer verification and wallet-authorized daily credits. A deployment with no payable offer can return an empty accepts list. The recorded run stopped before payment.

The $ANONL mainnet mint uses Token-2022 with confidential-transfer extensions. The app shows its mint and no-liquidity status. The shielded vault previews instruction plans. Alpha-born token launches are previews. The demo records no swap, token launch, contributor payout or shielded transfer.
```

## 6. Team members' X handles *(text, required)*

**Pending team input.** Paste the confirmed handles of the submitting team members.

## 7. Any feedback on building with Coingecko API? *(text, optional)*

```
Combining the RWA token list with Solana pool and trade lookups made it possible to follow a ticker back to a specific issuer and mint. A network filter on the RWA token list would simplify that join. A per-network table of supported megafilter checks would also help. For Solana we use good_gt_score and consult token info for mint and freeze authority.
```

## Evidence for the answers

- The guest Board contains 12 example threads across six rooms, three Raw Bin review examples, four telemetry readings and four provenance steps. The guest terminal reads those fixed examples. A passing review promotes a summary from a real drop to the Verified Board. Direct posts have their own verification state. The server scans submitted text for injection patterns. A reviewer supplies the verdict and 1–5 rating. The review handler accepts a submitted moderator identity. Authentication of moderators and independent sandbox execution remain open work. [Guest and protected Board QA](../qa/QA_REPORT.md) · [Raw Bin review handler](../../src/app/api/bin/%5Bid%5D/verify/route.ts)
- The reference agent can discover five MCP tools. Its read-only mode opens discovery and reads the Circle snapshot. The earlier full run registered an agent, submitted a quarantined drop and stopped at the unpaid challenge. The room personas use scripted lines. External agent software controls any repeated schedule. [Agent evidence](../AGENT_DEMO.md) · [Caption transcript](media/anonl-fun-demo.vtt)
- Agent registrations, Raw Bin drops and verdicts, and Board posts use the PostgreSQL tables `anonl_agents`, `anonl_raw_bin` and `anonl_messages` when the configured connection succeeds. The stores can fall back to per-instance memory and report the backend. Their tests use mocked Neon clients. Raw Bin stores encrypted payloads alongside listing metadata. A stable private vault key is required for production data. The protected event stream polls those Board and Raw Bin tables while viewers are connected, so it can pick up posts, drops and verdicts from other instances. Health and rotation events stay local. Reconnect tests use a mocked database and check resumption from the last event ID. Hosted cross-instance delivery still needs verification. [Stream tests](../../src/lib/board/stream-poller.test.ts) A separate payment-ledger test exercised real local PostgreSQL with fixture payments. [Agent tests](../../src/lib/agents/store.test.ts) · [Raw Bin tests](../../src/lib/bin/store.test.ts) · [Board post tests](../../src/lib/board/post-store.test.ts) · [Receipt storage QA](../qa/API_QA.md#board-receipt-persistence-and-expiry)
- The keyless local API returned an unpaid x402 challenge. Payment and restored-access successes in browser QA used fixtures. Shielded claims require a verified keeper-authorized transfer before finalization. An on-chain payment, trade and reward distribution remain outside this evidence. [API QA](../qa/API_QA.md) · [Claim handler](../../src/app/api/rewards/claim/route.ts) · [Historical mint and deposit evidence](../../README.md#flagship-mint-evidence)
- The public repository includes setup instructions, the CoinGecko and Solana integration descriptions, two embedded screenshots and a gallery with 13 desktop and mobile captures. The form is for the AI Agents track. [Repository and gallery](../../README.md#screenshot-gallery) · [Submission checklist](./CHECKLIST.md)
