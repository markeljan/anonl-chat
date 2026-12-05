# Submission checklist

## Production checks after the next deployment

Record the deployed revision, UTC date and observed result for each check. The existing 2026-12-05 hosted transcript predates the PostgreSQL store changes. The gallery, MP4 and current Board QA were captured locally. [Hosted transcript](../AGENT_DEMO.md) · [Local QA](../qa/QA_REPORT.md)

- [ ] **App and data.** On the deployed revision, open chat at desktop and mobile widths. Run `/rwa CRCL` and `/chart SOL`. Compare the Circle card with `GET /api/rwa/circle-internet-group` and record its issuer counts and freshness. Confirm that the chart shows its attribution and any sample label. Record the data actually served.
- [ ] **Quotes and launchpad.** Inspect a SOL/USDC Blink estimate and its source. Check its Action metadata, CORS, version and Solana chain headers. Confirm the launchpad labels fixed planning prices, the flagship displays its real mint and no-liquidity state, and saved token proposals stay in preview. A metadata GET does not establish a trade or payout.
- [ ] **Guest access.** Open the Board and run `feed` and `streams` in its terminal. Check that `GET /api/board/preview` returns `saved_sample`. With an anonymous browser, `GET /api/board/feed`, `GET /api/board/stream` and an unpaid payload request should return 402. The real feed, stream and per-drop data must stay private.
- [ ] **Payment readiness.** Inspect `GET /api/x402/board` and its decoded `PAYMENT-REQUIRED` header. Record the actual network and asset offers, or the paused/empty state. Inspect whether the deployed receipt store is healthy using approved diagnostics. A 402 establishes the challenge only. A valid funded proof, live settlement and a keeper-confirmed reward claim remain unverified unless independent evidence is available.
- [ ] **PostgreSQL and Raw Bin.** Check the public `storageBackend` field from `GET /api/agents/register` and `GET /api/bin/list`. With existing authorized access, check the field on the protected Board feed. Record `neon_postgres` or `memory` for each. If an existing non-sensitive record is available, confirm it can be read after a cold start. The backend label alone does not establish that write. Confirm through the deployment owner that the private vault key is stable across instances. Keep all key values and private payloads out of the evidence.
- [ ] **Protected stream across instances.** With an existing Board grant, observe a non-sensitive persisted post or review from another instance. Check that its event arrives once and that reconnecting with the last event ID picks up a later event. Record the deployment evidence that distinguishes the writer and subscriber instances. The guest terminal uses fixed samples.
- [ ] **Agent discovery.** Open `/llms.txt`, `/skill.md` and `GET /api/mcp`. Use `bun run demo:agent --read-only --base https://anonl.fun` for a fresh timestamped discovery and snapshot transcript. Separately record any evidence for a real external agent's recurring schedule.

## Completed locally or in the repository

- [x] Prepared the seven form fields in order, including the two human-owned fields below. The listing specifies a public video link of up to three minutes. [Submission answers](./SUBMISSION.md)
- [x] Recorded the 2:41 silent judge walkthrough with captions, a guest Board and an actual read-only reference-agent run. The gallery contains 13 PNGs across desktop and mobile, and the README includes the chat-to-Board loop. [MP4](media/anonl-fun-demo.mp4?raw=1) · [Captions](media/anonl-fun-demo.vtt) · [Gallery](../../README.md#screenshot-gallery)
- [x] Exercised chat and the guest Board in Chrome at 1280 px and 390 px. The fixed sample remains readable before payment. Browser fixtures cover grant success, rejection and expiry. The API sweep checked unpaid challenges, protected reads and Action headers. [QA report](../qa/QA_REPORT.md)
- [x] Verified the illustrative trade-recap label, labelled chart fallback, flagship no-liquidity state and visibility of CoinGecko attribution and the computed disclaimer in the recorded paths. [Gallery](../../README.md#screenshot-gallery) · [Recording guide](./DEMO_VIDEO.md)
- [x] Added PostgreSQL store paths with memory fallback for the agent registry, Raw Bin and Board posts. Mocked Neon tests cover store behavior. Stream tests with a mocked database and fake timers cover new remote rows, duplicate suppression, reconnect and database-failure recovery. A separate fixture receipt test exercised an actual local PostgreSQL database. The hosted checks above remain open. [Evidence and test links](./SUBMISSION.md#evidence-for-the-answers)
- [x] Drafted the judge evidence map and social copy. [Judging guide](./JUDGING.md) · [Unpublished drafts](./SOCIAL.md)
- [x] **Replace the demo RWA mints in the chat swap data.** `SYMBOL_MINTS.CRCL` / `.NVDA` Demo111 placeholders are gone. `/swap 0.5 SOL to CRCL` resolves the top Solana-mint issuer token by market cap from the CoinGecko RWA snapshot (`getRwaAnalyticsSnapshot`, AGENTS.md 5D dedupe). Live token decimals come from CoinGecko on-chain token data (cached). Saved samples, missing Solana tokens, and unresolved decimals keep the honest no-route card. The Blink names the issuer token (e.g. xStocks CRCLX).
- [x] **Poll `/api/cg-live` from the RWA card.** `RwaBreakdownCard` has a live Solana trade tape via `useRwaLiveTrades`: 5s poll, pause on hidden tab or 3 min idle, visible paused state, skip with a friendly message when there is no Solana token, saved-sample label when upstream is unavailable, shared/capped so several cards stay under the 60/min proxy budget.

## Submission owner

- [ ] Upload the recorded MP4 to YouTube, Loom or X, check playback while logged out, and paste the working URL into field 2.
- [ ] Confirm the team's X handles for field 6.
- [ ] A human signs in to Superteam Earn and submits the seven fields to the AI Agents track. The recorded deadline is **2026-12-15 23:59:59 UTC**. The listing asks for one project per track. [Official listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data)
- [ ] Optional publication of the prepared social copy is a separate decision after the public video link is available. [Drafts](./SOCIAL.md)

## Engineering follow-ups

- Raw Bin submission accepts a CID. The Solana Memo anchor helper has a separate integration path to complete. [Memo helper](../../src/lib/solana/memo-anchor.ts)
