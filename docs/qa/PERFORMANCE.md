# First-load performance (`PERFORMANCE.md`)

**Measured on a local Mac against a local production build, not against https://anonl.fun.** Numbers from a real phone on a real network will be different (Lighthouse simulates the mobile network and CPU). Use them to compare before and after, not as production figures.

Run on 2026-12-07 from branch `markeljan/perf-first-load` (base `origin/main` b70335b).

## Method

- Machine: Apple M3 Max, macOS 27.2, Bun 1.4.5, Node 26.13.1.
- Server: keyless production build, `bun --no-env-file run build`, then `COINGECKO_API_KEY= PORT=3780 bun --no-env-file run start`. No `.env*` file is loaded, so `NEXT_PUBLIC_PRIVY_APP_ID` is unset (see [With Privy configured](#with-privy-configured) for the other case).
- Tool: Lighthouse 13.7.0 (`npx lighthouse`), headless Chrome for Testing (Playwright build 1255), performance category only.
- Presets: default mobile (simulated slow 4G, 4x CPU slowdown, 412 px wide) and `--preset=desktop`.
- Routes: `/`, `/scan`, `/scout`. `/scan` and `/scout` are server redirects to `/?q=...`, so they load the same page with a composer prompt filled in.
- Runs: 3 per route per preset. Each figure in the tables is the **median of 3**.
- "JS KiB" is the transfer size (gzip) of every script Lighthouse saw during the load, including chunks fetched right after hydration.
- `next build` route table: Next.js 16.5 no longer prints per-route "First Load JS" sizes; its table only lists routes as static or dynamic, and that table did not change. The JS sizes below come from Lighthouse instead.

## Results

| Route, preset | Score before | Score after | LCP before | LCP after | TBT before | TBT after | CLS before | CLS after | JS before | JS after |
|---|---|---|---|---|---|---|---|---|---|---|
| `/` mobile | 96 | 100 | 1.20 s | 1.05 s | 217 ms | 63 ms | 0.050 | 0.050 | 884 KiB | 425 KiB |
| `/` desktop | 100 | 100 | 0.32 s | 0.28 s | 17 ms | 0 ms | 0.012 | 0.022 | 884 KiB | 425 KiB |
| `/scan` mobile | 98 | 100 | 1.35 s | 1.20 s | 140 ms | 64 ms | 0.041 | 0.041 | 884 KiB | 425 KiB |
| `/scan` desktop | 100 | 100 | 0.36 s | 0.32 s | 16 ms | 0 ms | 0.022 | 0.012 | 884 KiB | 425 KiB |
| `/scout` mobile | 98 | 99 | 1.35 s | 1.20 s | 145 ms | 65 ms | 0.059 | 0.050 | 884 KiB | 425 KiB |
| `/scout` desktop | 100 | 100 | 0.36 s | 0.32 s | 12 ms | 0 ms | 0.022 | 0.022 | 884 KiB | 425 KiB |

FCP equals LCP in every run (the largest element is painted in the first frame). Total transfer per load went from 1008 KiB to 543 KiB. The page was already fast; the score gain is 1 to 4 points on mobile and none on desktop. The real change is half the JavaScript and about a third of the main-thread blocking on a simulated phone. The CLS changes (for example 0.012 to 0.022 on desktop) are run-to-run noise from the chat feed shift described below, not from this change.

### With Privy configured

A deploy that sets `NEXT_PUBLIC_PRIVY_APP_ID` still downloads Privy, now right after hydration instead of before it. Measured the same way (`/` mobile, 3 runs, median) with a 25-character placeholder app id and every `privy.io`, `privy.systems` and `walletconnect` request blocked in Lighthouse, so nothing left the machine:

| `/` mobile, Privy app id set | Score | LCP | TBT | CLS | JS |
|---|---|---|---|---|---|
| Before | 96 | 1.20 s | 222 ms | 0.059 | 883 KiB |
| After | 96 | 1.05 s | 211 ms | 0.050 | 901 KiB |

So with Privy on, the gain is the earlier first paint (Privy no longer sits in the hydration bundle) and nothing else; blocking time and bytes stay about the same. Side effect found while measuring: before this change, an app id Privy rejects made the whole page return HTTP 500 during server rendering; Privy no longer runs on the server.

## Where the bytes went (before)

Lighthouse network requests on `/`, mobile, grouped by what the chunk contains (gzip transfer):

| What | KiB | Needed for first paint? |
|---|---|---|
| Privy (`@privy-io/react-auth`, its Solana connectors, WalletConnect, Coinbase wallet code), 6 chunks | about 270 | No. Without `NEXT_PUBLIC_PRIVY_APP_ID` it was never even rendered, but it was bundled into `AnOnLApp` |
| App code (chat, cards, json-render, Board, shell) including the five closed dialogs | 165 | Mostly yes; the dialogs no |
| Zod (shared contracts used by the client) | 94 | Yes, the card schemas validate on render |
| React DOM, Next.js runtime | about 120 | Yes |
| Smaller chunks | rest | Mixed |

Other checks from the same Lighthouse runs: fonts already use `font-display: swap` through `next/font` and are self-hosted (no third-party font request, so no preconnect to add); the `unsized-images` and image delivery audits report nothing. Two CSS files are render-blocking (about 20 KiB gzip).

## What changed

1. **Privy loads only when configured, and after hydration.** `src/components/wallet/PrivySolanaProvider.tsx` now keeps only the wallet context, the `useAnonWallet()` hook and the not-connected fallback. The Privy provider and hooks moved to `src/components/wallet/PrivyWalletBridge.tsx`, loaded with `next/dynamic(..., { ssr: false })` inside that `'use client'` file. The bridge renders beside the app rather than around it and passes the wallet value up, so the app tree is not remounted when Privy arrives. Until it reports in, the wallet reads `available: false`, which is the state Privy itself reports before it is `ready`: the bar shows "Anonymous session" exactly as before. Without an app id the Privy chunks are never requested.
2. **The five closed dialogs load after hydration.** `UniversalPayModal`, `AgentOnboardModal`, `ReferralModal`, `LaunchpadDrawer` and `ConfidentialVaultDrawer` are imported with `next/dynamic(..., { ssr: false })` inside `src/components/AnOnLApp.tsx` (a `'use client'` file). They are closed on first paint and fetched immediately after hydration, so they are ready before anyone can click.

Tried and dropped: `experimental.inlineCss` (inline the stylesheet into the HTML). Mobile LCP went 1.05 s to 1.09 s (3 runs, median) and the HTML grew by 42 KiB, so it was reverted.

## Same screen before and after

Screenshots of `/`, `/scan` and `/scout` at 1280x800 and 390x844 from both builds, with the browser clock and `Math.random` pinned, compared pixel by pixel: **identical at 390 px**; at 1280 px the only differing pixels (rows 301 to 338) are the live Jupiter quote on the seeded swap card (29.016233 vs 29.012003 USDC), which is fetched live and changes between any two loads. Home page pairs:

| | Before | After |
|---|---|---|
| 1280 | ![before 1280](perf-first-load/home-before-1280.png) | ![after 1280](perf-first-load/home-after-1280.png) |
| 390 | ![before 390](perf-first-load/home-before-390.png) | ![after 390](perf-first-load/home-after-390.png) |

## Left as is, and why

- **Privy still costs about 270 KiB and ~150 ms of blocking time when an app id is set.** Loading it only on first click of "Connect Solana wallet" would stop a returning user from seeing their wallet reconnect on load, and loading it at browser idle would keep the button disabled longer for everyone. Both change behavior, so neither was done here.
- **Zod (94 KiB) on the client.** The card components validate props against the shared schemas in `src/contracts/**`, which this lane must not change.
- **CLS 0.04 to 0.06 on mobile.** All of it is one shift of the seeded chat feed list in `#solana-trenches` (`div.space-y-3` in the chat well) after hydration; the message under it differs from run to run, so the feed content is replaced on the client. It is inside the "good" range (under 0.1); fixing it means changing how the feed seeds, which is a behavior change.
- **Render-blocking CSS (about 20 KiB gzip).** Inlining did not help (see above).
