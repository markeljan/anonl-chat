# Submission checklist

**Deadline: 2026-12-15 23:59:59 UTC.** Source: https://superteam.fun/api/hackathon/public-stats?slug=long-tail

The free Analyst API key form closes **2026-12-12 23:59 UTC** (listing description). Fill it in if production should use the hackathon key.

## Done in this PR

- [x] Researched the listing, form fields, criteria, prizes and eligibility, with sources in [SUBMISSION.md](./SUBMISSION.md).
- [x] Wrote ready-to-paste answers for form fields 1, 3, 4, 5 and 7.
- [x] Mapped each judging criterion to evidence and live curls in [JUDGING.md](./JUDGING.md).
- [x] Wrote the demo script and recording checklist in [DEMO_VIDEO.md](./DEMO_VIDEO.md).
- [x] Drafted launch copy in [SOCIAL.md](./SOCIAL.md). Not posted.
- [x] Added a judge quickstart to the README and fixed its inaccurate claims (fee range, memo anchoring, launchpad scope, seeded personas).

## Agent can do (follow-up PRs, no secrets or money needed)

- [ ] **Label or remove the `/recap` sample.** `fetchTradeRecapProps` in `src/lib/ai/data-sources.ts` returns a fixed trade and a made-up tx signature, and the card shows no "sample" label. The listing excludes "fabricated results". Add an explicit `Illustrative sample` badge or drop the chip from the quick actions.
- [ ] **Remove `referencePriceUsd: 0.042` for `$ANONL` from UI and API output.** It appears in `GET /api/launchpad` `tokenomics.referencePriceUsd` and in the Launchpad drawer's "Est. ~N $ANONL" subtitle. It reads like price talk.
- [ ] **Point the in-app `$ANONL` config at the real mint.** It currently uses `QUOTE_ASSET_CONFIGS.ANONL.mint` = deterministic placeholder `rSp2zt…`, and `SYMBOL_MINTS.ANONL` in `src/lib/ai/data-sources.ts`. The real mint is `CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i`. This changes app constants only, not on-chain settings.
- [ ] **Lock down `/api/coingecko/[...path]`.** It is an open pass-through to the Pro API (`/api/coingecko/ping` → 200), so anyone can spend the key's quota. Add a path allowlist and a per-IP rate limit.
- [ ] **Wire the `/chart` internal fetch.** `fetchChartCardProps` calls `${origin}/api/coingecko?coinId=…`, which has no matching route, so it always falls back to the direct Pro fetch. This is harmless but dead code.
- [ ] **Optionally wire `buildMemoAnchorTransaction`** (`src/lib/solana/memo-anchor.ts`) into Raw Bin submit, so "memo CID anchoring" becomes a shipped feature rather than a helper.
- [ ] **Optionally poll `/api/cg-live`** from the RWA card, giving a live trade tape with hidden-tab and idle pause as specified in `AGENTS.md`. The route exists, but no component calls it.

## Needs a human

- [ ] **Record the demo video** (≤ 3:00) from [DEMO_VIDEO.md](./DEMO_VIDEO.md). Upload it as Unlisted/public, check it in a logged-out window, and paste the link into SUBMISSION.md §2.
- [ ] **Decide whether to show a real x402 payment** in the video. It costs about $0.01 USDC from a real wallet. Otherwise show the modal or say "preview mode".
- [ ] **Fill in the team X handles** (form field 6).
- [ ] **Sign in to Superteam Earn** at https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data and submit to **AI Agents only** (one project per track). The listing is `HUMAN_ONLY`.
- [ ] **Confirm production has a working `COINGECKO_API_KEY`** shortly before judging. Check that `curl -s https://anonl.fun/api/rwa/circle-internet-group | grep -o '"dataFreshness":"[a-z_]*"'` → `live`.
- [ ] **Merge this PR** and any follow-ups. Redeploy to Vercel so the README and live site match.
- [ ] **Optionally post** the [SOCIAL.md](./SOCIAL.md) thread from the project's X account, tagging `@coingecko_api` and `@superteam`.
- [ ] **Optionally attach Postgres** (`DATABASE_URL`) in production, so Raw Bin drops and registered agents survive restarts. Today `/api/bin/list` is empty after each cold start.
