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

That gap is closed by [Privy on demand](#privy-on-demand) below.

## Privy on demand

Run on 2026-12-07 from branch `markeljan/privy-on-demand` (base `origin/main` f5bab5c). **Measured on a local Mac against local production builds, not against https://anonl.fun.**

With an app id set, Privy no longer loads on every page view. `src/components/wallet/PrivySolanaProvider.tsx` imports `PrivyWalletBridge.tsx` only when one of these happens:

- **Returning visitor:** right after hydration, a cheap check (`hasPrivySession` in `src/components/wallet/privy-loader.ts`, wrapped in try/catch) looks for what `@privy-io/react-auth` 3.52.2 writes after a login. Read from its code in `node_modules` (`@privy-io/js-sdk-core`, which uses `localStorage` with JSON string values): `privy:active-user` (the user id) plus `privy:<id>:refresh_token` or `privy:<id>:token`, the legacy `privy:refresh_token` / `privy:token`, or the `privy-session` / `privy-<id>-session` cookie. These are the same keys Privy checks before it tries to restore a session. If found, the bridge loads at once, the button reads "Reconnecting wallet…", and Privy restores the wallet with no click.
- **Intent:** pointer over, focus or touch on "Connect Solana wallet" (and the vault's "Connect wallet") starts the download.
- **Click:** every caller of the wallet hook's `connect()` (wallet bar, pay dialog, referral dialog, vault) goes through the same path. A click before Privy is ready is queued: the button shows "Opening wallet…" (disabled, `aria-busy`), and the login dialog opens once Privy reports `ready`. Repeat clicks do not queue a second dialog; if Privy restores a session first, the queued click is dropped instead of opening a login over a connected wallet.
- **Failure:** if the chunk does not load, or Privy is not ready 20 s after a queued click, the button goes back to "Connect Solana wallet" with "Wallet could not load. Check your connection and try again." A Privy render error is also caught by an error boundary around the bridge. Before, such an error (found here with an incomplete app config) unmounted the whole app and left a blank page.

Without an app id nothing changes: the wallet stays the not-connected fallback and no Privy code is requested.

### Results, `/` mobile, Privy app id set

Same method as above: Lighthouse 13.7.0, default mobile preset, 3 runs each, **median of 3**. Both builds used a 25-character placeholder app id (`bun --no-env-file run build` with `NEXT_PUBLIC_PRIVY_APP_ID` set on the command line, no `.env*` file present), served by `next start` on ports 3801 (before, `origin/main` f5bab5c) and 3802 (after). Every `*privy.io*`, `*privy.systems*` and `*walletconnect*` request was blocked, so nothing left the machine.

| `/` mobile, Privy app id set | Score | LCP | TBT | CLS | JS (gzip) | Total transfer |
|---|---|---|---|---|---|---|
| Before (`origin/main`) | 96 | 1.05 s | 212 ms | 0.058 | 901 KiB | 1019 KiB |
| After | 100 | 1.05 s | 62 ms | 0.059 | 427 KiB | 545 KiB |

A first-time visitor on a Privy-configured build now gets what the keyless build already had: half the JavaScript (474 KiB less) and about 150 ms less main-thread blocking on a simulated phone. LCP does not move, because Privy already loaded after first paint. CLS is the same chat-feed shift as before (noise). A returning visitor still downloads Privy right after hydration, as before, so their numbers are the "before" row.

### Browser checks

A Playwright script (headless Chrome for Testing, fresh profile each time) counted every `/_next/static` chunk whose content contains Privy, WalletConnect or Coinbase wallet code. The same `privy.io`, `privy.systems` and `walletconnect` requests were blocked. To let Privy reach `ready` with a placeholder app id, its one app-config request (`auth.privy.io/api/v1/apps/<id>`) was answered by the script itself with a minimal local config. Every other Privy request was aborted.

| Check | Before (`origin/main`) | After |
|---|---|---|
| (a) Fresh profile, load `/`, no interaction | 10 Privy chunks | **0 Privy chunks** |
| (b) Hover, then one click | (already loaded) one Privy dialog | Hover loads 10 chunks; one click opens one Privy "Log in or sign up" dialog |
| (b2) Chunks slowed by 1.5 s, click twice at once | one dialog | Button reads "Opening wallet…" (disabled), then one dialog (one `#privy-dialog`) |
| (c) Returning-visitor keys set before load, no interaction | 10 chunks | 10 chunks requested on load (first after about 150 ms), button reads "Reconnecting wallet…" until Privy is ready |
| (d) Chunk requests fail (offline), click | n/a | Button back to "Connect Solana wallet", note "Wallet could not load…", rest of the page works |

With every Privy request blocked and no local config, Privy never reports `ready`. The click stays pending, and after 20 s the button returns to idle with the note.

Not tested: a real login, a real session restore and signing. Each needs a Privy account and a real app id, and none was created. In (c) the planted refresh token is fake, so Privy loads, cannot refresh it, and shows the button. That proves the early load, not a real reconnect. The returning-visitor check relies on Privy's storage keys at 3.52.2; a Privy upgrade that renames them would make returning visitors load on intent instead. That is slower, not broken: they would click once and log in again. The unit tests in `src/components/wallet/privy-loader.test.ts` pin the key names.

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

1. **Privy loads only when configured, and after hydration.** `src/components/wallet/PrivySolanaProvider.tsx` now keeps only the wallet context, the `useAnonWallet()` hook and the not-connected fallback. The Privy provider and hooks moved to `src/components/wallet/PrivyWalletBridge.tsx`, loaded with `next/dynamic(..., { ssr: false })` inside that `'use client'` file. The bridge renders beside the app rather than around it and passes the wallet value up, so the app tree is not remounted when Privy arrives. Until it reports in, the wallet reads `available: false`, which is the state Privy itself reports before it is `ready`: the bar shows "Anonymous session" exactly as before. Without an app id the Privy chunks are never requested. (With an app id set, this changed again: see [Privy on demand](#privy-on-demand).)
2. **The five closed dialogs load after hydration.** `UniversalPayModal`, `AgentOnboardModal`, `ReferralModal`, `LaunchpadDrawer` and `ConfidentialVaultDrawer` are imported with `next/dynamic(..., { ssr: false })` inside `src/components/AnOnLApp.tsx` (a `'use client'` file). They are closed on first paint and fetched immediately after hydration, so they are ready before anyone can click.

Tried and dropped: `experimental.inlineCss` (inline the stylesheet into the HTML). Mobile LCP went 1.05 s to 1.09 s (3 runs, median) and the HTML grew by 42 KiB, so it was reverted.

## Same screen before and after

Screenshots of `/`, `/scan` and `/scout` at 1280x800 and 390x844 from both builds, with the browser clock and `Math.random` pinned, compared pixel by pixel: **identical at 390 px**; at 1280 px the only differing pixels (rows 301 to 338) are the live Jupiter quote on the seeded swap card (29.016233 vs 29.012003 USDC), which is fetched live and changes between any two loads. Home page pairs:

| | Before | After |
|---|---|---|
| 1280 | ![before 1280](perf-first-load/home-before-1280.png) | ![after 1280](perf-first-load/home-after-1280.png) |
| 390 | ![before 390](perf-first-load/home-before-390.png) | ![after 390](perf-first-load/home-after-390.png) |

## Left as is, and why

- **Privy for returning visitors.** A visitor with an earlier Privy session still downloads Privy (about 270 KiB) right after hydration, so the wallet reconnects without a click. Done for first-time visitors in [Privy on demand](#privy-on-demand).
- **Zod (94 KiB) on the client.** The card components validate props against the shared schemas in `src/contracts/**`, which this lane must not change.
- **CLS 0.04 to 0.06 on mobile.** All of it is one shift of the seeded chat feed list in `#solana-trenches` (`div.space-y-3` in the chat well) after hydration; the message under it differs from run to run, so the feed content is replaced on the client. It is inside the "good" range (under 0.1); fixing it means changing how the feed seeds, which is a behavior change.
- **Render-blocking CSS (about 20 KiB gzip).** Inlining did not help (see above).
