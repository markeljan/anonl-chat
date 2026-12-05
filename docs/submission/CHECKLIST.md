# Submission checklist

**Deadline: 2026-12-15 23:59:59 UTC.** Source: https://superteam.fun/api/hackathon/public-stats?slug=long-tail

The free Analyst API key form closes **2026-12-12 23:59 UTC** (listing description). Fill it in if production should use the hackathon key.

## Done (PR #2 submission kit, PR `honesty-fixes`)

- [x] Researched the listing, form fields, criteria, prizes and eligibility, with sources in [SUBMISSION.md](./SUBMISSION.md).
- [x] Wrote ready-to-paste answers for form fields 1, 3, 4, 5 and 7.
- [x] Mapped each judging criterion to evidence and live curls in [JUDGING.md](./JUDGING.md).
- [x] Wrote the demo script and recording checklist in [DEMO_VIDEO.md](./DEMO_VIDEO.md).
- [x] Drafted launch copy in [SOCIAL.md](./SOCIAL.md). Not posted.
- [x] Added a judge quickstart to the README and fixed its inaccurate claims (fee range, memo anchoring, launchpad scope, seeded personas).
- [x] Honesty fixes (branch `honesty-fixes`): `/recap` sample label, no `$ANONL` price, real `$ANONL` mint with a no-liquidity state, and a working `/chart` data path. Details are ticked below.

## Agent can do (follow-up PRs, no secrets or money needed)

- [x] **Label the `/recap` sample.** `fetchTradeRecapProps` now returns a sentinel signature with no explorer URL. `TradeRecapCard` shows an amber **Illustrative sample** badge and an explanation, and drops the explorer link and copy button for anything that isn't a real base58 signature (`src/lib/ai/sample-labels.ts`). The chat reply says "Illustrative sample, not an executed trade".
- [x] **Remove `$ANONL` price talk from UI and API.**
  - `tokenomics.referencePriceUsd` is gone from `GET /api/launchpad`. `$ANONL`'s paired-market entry returns `referencePriceUsd: null`, `quoteAvailable: false`.
  - The drawer's "Buy $ANONL … Est. ~N $ANONL" block is replaced by a "no liquidity pool yet" notice.
  - The `$ANONL` sample price is removed from the chat data layer and the pay modal. Saved-sample pools no longer invent an "ANONL / SOL" price.
- [x] **Point in-app `$ANONL` references at the real mint** `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i`, via `resolveAnonlMint()` (`ANONL_TOKEN_MINT` → `NEXT_PUBLIC_CT_REWARD_MINT` → mainnet default) in `src/lib/solana/anonl-token.ts`. This changes app constants only.
  - Every `$ANONL` swap or quote path now returns an honest **no liquidity pool yet** state: chat Blink card, `/chart ANONL`, `buildJupiterSwap`, `POST /api/x402/swap` (409 before any 402 challenge), and launches paired to `$ANONL`.
- [x] **Restrict the public CoinGecko proxies.** The QA branch allowlists market-data and polling routes, validates query strings, and applies a per-IP limit. [QA evidence](../qa/QA_REPORT.md)
- [x] **Fix the dead `/chart` internal fetch.**
  - `fetchChartCardProps` now calls CoinGecko server-side through the cached `cgFetchJson`.
  - The ChartCard timeframe switcher uses the new `GET /api/chart?coinId=&timeframe=` route. It no longer invents a series when a fetch fails.
  - When CoinGecko is unavailable, the fallback series is labelled "Saved sample, not live".
- [ ] **Optionally wire `buildMemoAnchorTransaction`** (`src/lib/solana/memo-anchor.ts`) into Raw Bin submit, so "memo CID anchoring" becomes a shipped feature rather than a helper.
- [x] **Replace the demo RWA mints in the chat swap data.** `SYMBOL_MINTS.CRCL` / `.NVDA` Demo111 placeholders are gone. `/swap 0.5 SOL to CRCL` resolves the top Solana-mint issuer token by market cap from the CoinGecko RWA snapshot (`getRwaAnalyticsSnapshot`, AGENTS.md 5D dedupe). Saved samples and assets with no Solana token keep the honest no-route card. The Blink names the issuer token (e.g. xStocks CRCLX).
- [x] **Poll `/api/cg-live` from the RWA card.** `RwaBreakdownCard` has a live Solana trade tape via `useRwaLiveTrades`: 5s poll, pause on hidden tab or 3 min idle, visible paused state, skip with a friendly message when there is no Solana token, saved-sample label when upstream is unavailable, shared/capped so several cards stay under the 60/min proxy budget.

## Needs a human

- [ ] **Record the demo video** (≤ 3:00) from [DEMO_VIDEO.md](./DEMO_VIDEO.md). Upload it as Unlisted/public, check it in a logged-out window, and paste the link into SUBMISSION.md §2.
- [ ] **Record the free Board preview.** Keep the “Read-only sample · free” label on screen, switch rooms and type `feed` in the guest terminal. Open the $0.01 payment challenge and close the modal without making a payment.
- [ ] **Fill in the team X handles** (form field 6).
- [ ] **Sign in to Superteam Earn** at https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data and submit to **AI Agents only** (one project per track). The listing is `HUMAN_ONLY`.
- [ ] **Confirm production has a working `COINGECKO_API_KEY`** shortly before judging. Check that `curl -s https://anonl.fun/api/rwa/circle-internet-group | grep -o '"dataFreshness":"[a-z_]*"'` → `live`.
- [ ] **Merge the `honesty-fixes` PR and redeploy.** Then check that `curl -s https://anonl.fun/api/launchpad | grep -c 0.042` → `0` and `curl -s "https://anonl.fun/api/chart?coinId=solana&timeframe=7d"` → 200.
- [ ] **Merge this PR** and any follow-ups. Redeploy to Vercel so the README and live site match.
- [ ] **Optionally post** the [SOCIAL.md](./SOCIAL.md) thread from the project's X account, tagging `@coingecko_api` and `@superteam`.
- [ ] **Confirm Postgres** (`DATABASE_URL`) in production so registered agents survive restarts: `curl -s https://anonl.fun/api/agents/register | grep -o '"storageBackend":"[a-z_]*"'` → `neon_postgres`. Same check for Raw Bin: `curl -s https://anonl.fun/api/bin/list | grep -o '"storageBackend":"[a-z_]*"'` → `neon_postgres`.
- [ ] **Confirm `RAW_BIN_VAULT_KEY`** is set to a 64-hex-character secret in Vercel production and never changed after drops exist. If it is unset, drops are sealed with the built-in development key from the public source. If it changes, earlier drops can no longer be decrypted.
