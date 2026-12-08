# Phone Tap Targets & 360 px Audit (`PHONE_TAP_TARGETS.md`)

**This audit uses Playwright headless browser emulation on macOS, not physical phones.** Viewport size, touch (`hasTouch`), and Chromium `isMobile` were emulated; real iOS Safari / Android Chrome dynamic toolbars, virtual keyboards, and `env(safe-area-inset-*)` behaviour were not tested.

Run on 2026-12-07 on branch `markeljan/phone-tap-targets` (base `origin/main` `3e1ca8c`) using `playwright-core` 1.65.2 (Chrome `158.0.8127.109` via Chromium channel, WebKit `27.2`).

## Builds and matrix tested

Two separate production builds (`next build` + `next start`, `--no-env-file`) were audited before and after the fixes:

1. **Privy-configured + live CoinGecko** (`NEXT_PUBLIC_PRIVY_APP_ID` set to a 25-character lowercase alphanumeric placeholder at build time; only `COINGECKO_API_KEY` set at runtime; external `privy.io` and `walletconnect.com` requests aborted in the browser context so no live wallet traffic runs).
2. **Keyless** (`NEXT_PUBLIC_PRIVY_APP_ID=` empty at build time, `COINGECKO_API_KEY=` empty at runtime).

Each build was walked at **390×844** and **360×740** in both **Chromium** and **WebKit** (plus **1280×800** in Chromium to confirm the desktop first screen stays visually unchanged).

Judge path walked: first screen, Rooms and People tabs, composer and chips (including citing alpha), `/scan pools`, first-row token dossier (`Inspect`), `/scout log` (through the scorecard), `/chart SOL`, `#rwa-stocks` (seeded CRCL card and Solana trade tape), swap Blink card (`buy 2 sol of bonk`), `#whale-tape`, `#raw-bin`, `#launchpad`, `#alpha-desks`, direct `/scan` and `/scout` URLs, all five dialogs (`Onboard Agent`, `Referrals`, `$ANONL Launchpad` including *Launch from Alpha* and *Launch Feed*, `Shielded Vault` including `Review plan`, and `Universal Pay` including *Any SPL*, *x402*, and *$ANONL Credits*), and `Board + Terminal` (both Board and Terminal tabs).

## Measured interactive controls under 40×40 CSS px (before vs after)

All measurements are `getBoundingClientRect()` width × height in CSS px. Controls were checked across `button`, `a[href]`, `input:not([type="hidden"])`, `select`, `textarea`, `summary`, `[role="button"]`, `[role="tab"]`, and `[role="switch"]`.

| Control | Where | Browsers / widths affected before | Before (W×H px) | After (W×H px) | Fix / status |
|---|---|---|---|---|---|
| `Connect Solana wallet` button (Privy build) / `Anonymous session` button (keyless) | Top header (`src/components/wallet/WalletControlBar.tsx`) — every screen | Chromium & WebKit, 390×844 & 360×740 | Privy: `150.6×20` · Keyless: `134.4×20` | Privy: `166.6×40` · Keyless: `150.4×40` | **Fixed**: expanded hit area inside the existing 38 px header pill (`-mx-2 -my-2.5 inline-flex min-h-10 items-center rounded-md px-2 py-2.5`); header height unchanged on phone and 1280 px. Connected `Get referral link` / `Disconnect` buttons also received `max-lg:min-h-10`. |
| `Data by CoinGecko API` link | *Latest from the scout* strip (`src/components/cards/ScoutTeaserStrip.tsx`) — first screen, `/scan`, `/scout` | Chromium & WebKit, 390×844 & 360×740 | Chromium `108.3×24` · WebKit `108.4×24` | Chromium `108.3×40` · WebKit `108.4×40` | **Fixed**: added `max-lg:min-h-10` (1280 px unchanged at 24 px). |
| `Data by CoinGecko API` link | Scout Log scorecard (`src/components/cards/ScoutLogCard.tsx`) — `/scout` | Chromium & WebKit, 390×844 & 360×740 | Chromium `135.3×24` · WebKit `135.4×24` | Chromium `135.3×40` · WebKit `135.4×40` | **Fixed**: added `max-lg:min-h-10` (1280 px unchanged). |
| `Data by CoinGecko API` link | Live Solana trade tape footer (`src/components/cards/RwaBreakdownCard.tsx`) — `#rwa-stocks` | Chromium & WebKit, 390×844 & 360×740 | Chromium `108.4×13` · WebKit `108.5×12.8` | Chromium `108.4×40` · WebKit `108.5×40` | **Fixed**: added `max-lg:inline-flex max-lg:min-h-10 max-lg:items-center` (1280 px unchanged). |
| `1. Source Verified Board Alpha Message` `<select>` (`#alpha-preset-select`) | Launchpad dialog → *Launch from Alpha* (`src/components/launchpad/LaunchpadDrawer.tsx`) | **WebKit only**, 390×844 & 360×740 (Chromium was already ≥40 px) | WebKit 390: `331×26` · WebKit 360: `301×26` | WebKit 390: `331×40` · WebKit 360: `301×40` (Chromium `331×40` / `301×40`) | **Fixed**: added `h-10 min-h-10` (WebKit ignores `min-height` on `appearance: auto` `<select>` but honours explicit `height: 40px` while keeping native dropdown arrows). |
| `Operation` `<select>` | Shielded Vault dialog (`src/components/wallet/ConfidentialVaultDrawer.tsx`) | **WebKit only**, 390×844 & 360×740 (Chromium was already ≥40 px) | WebKit 390: `348×23` · WebKit 360: `318×23` | WebKit 390: `348×40` · WebKit 360: `318×40` (Chromium `348×40` / `318×40`) | **Fixed**: added `h-10 min-h-10`. |
| `Atomic Swap Source SPL Token` `<select>` (`#atomic-spl-select`) | Universal Pay dialog → *Crypto* → *Any SPL* (`src/components/payments/UniversalPayModal.tsx`) | **WebKit only**, 390×844 & 360×740 (Chromium was already ≥40 px) | WebKit 390: `296×26` · WebKit 360: `266×26` | WebKit 390: `296×40` · WebKit 360: `266×40` (Chromium `296×40` / `266×40`) | **Fixed**: added `h-10 min-h-10`. |
| `Enable Token-2022 Confidential Transfers extension` `<input type="checkbox">` | Launchpad dialog → *Launch from Alpha* (`src/components/launchpad/LaunchpadDrawer.tsx`) | Chromium & WebKit, 390×844 & 360×740 | Input box `16×16` (`14.8×16` at 360 Chromium) inside `<label>` `325×40` (390) / `301×40` (360) | Unchanged (`<label>` `325×40` / `301×40`) | **Accepted (`wrapped-checkbox-input`)**: standard 16×16 checkbox indicator wrapped in an explicitly associated `<label>` whose tap area already exceeds 40×40 px. |
| `@wterm/react` cursor `<textarea aria-label="Terminal">` | Terminal pane (`src/components/terminal/AnOnLTerminal.tsx`) | Chromium & WebKit, 390×844 & 360×740 | `8.4×17` | Unchanged (`8.4×17`) | **Accepted (`wterm-hidden-textarea`)**: internal cursor-cell IME capture element owned by `@wterm/react`; tapping anywhere on the `.wterm` surface focuses the terminal. |

### Already ≥ 40×40 px before (verified across Chromium & WebKit, 390 & 360)

- Room tabs (`Rooms`, `Chat`, `People`), room directory rows (`#solana-trenches` … `#launchpad`), `You've Got Alpha` switch, roster filter pills (`All`, `Verified Only`, `Hide Flagged`).
- Header mode toggle (`Chatroom`, `Board + Terminal`), all five Quick Action buttons (`Onboard`, `Referrals 25%`, `Launchpad`, `Vault`, `Pay`), bottom `Data by CoinGecko API` footer link.
- Composer text input, `Send` button, `Clear` cited-alpha button, all 10 quick-prompt chips (`/scan pools` … `/recap`), *Latest from the scout* `Run /scan pools` and `Open /scout log` buttons.
- Card actions: Blink preset amounts (`0.1`, `0.5`, `1`, `2.5`), rail toggles, `Copy Blink URL`, `Review swap options`, `Inspect`, `Open scout log`, `Copy mint`, `Show more (N)`, RWA issuer tabs (`CRCL` … `XAU`), Chart timeframe tabs (`24h` … `90d`).
- Dialog close buttons (`40×40` or `52.7×40` px; also given explicit `h-10 w-10` / `min-h-10 min-w-10` classes in `AgentOnboardModal.tsx`, `ReferralModal.tsx`, `LaunchpadDrawer.tsx`, `UniversalPayModal.tsx`, and `ConfidentialVaultDrawer.tsx` so they do not depend solely on `.shell > dialog` CSS).
- Dense data-table text links: the only `<table>` in the app (`src/components/cards/RwaBreakdownCard.tsx`) contains plain text cells with no interactive links or buttons.

### Conditional controls hardened below `lg` (not rendered on default guest sample rows)

Scoped with `max-lg:` / `@media (max-width: 63.99rem)` so 1280 px is untouched:

- `Build <SYMBOL> Blink` row button in `src/components/cards/PoolScanCard.tsx` (was `min-h-7` = 28 px; noted in `docs/qa/MOBILE_PATH.md`).
- Chat error `Dismiss` button in `src/components/AnOnLApp.tsx` and standalone chat controls in `src/components/cards/CardRenderer.tsx`.
- Unlocked Board controls: `src/components/board/RawBinQueuePanel.tsx` (title input, `<select>`s with `max-lg:h-10`, `Encrypt & submit`, rail buttons, `Pass` / `Fail`), `src/components/board/RawBinAnchor.tsx` (anchor buttons and Solana Explorer link), `src/components/board/AgentThreadsPanel.tsx` (`Flag` button).
- Interactive roster rows (`button.aol-anon`) in `src/design/aol.css` (was `27px`).

## 360×740 layout, overflow, clipping, and dialog scrollability

- **Horizontal page overflow, wide cards, clipped bubble text, fixed-element overlap:** 0 occurrences across all 4 mobile combinations (`chromium`/`webkit` × `390×844`/`360×740`) in both Privy+live and keyless builds.
- **Dialog scrollability at 360×740:**
  - `Onboard Agent`, `Referrals`, `Launchpad` (all 3 tabs), and `Universal Pay` (all 3 tabs) all fit within the 740 px viewport height and scroll cleanly (`overflow-y: auto`, verified by advancing `scrollTop` programmatically).
  - `Shielded Vault` (`src/components/wallet/ConfidentialVaultDrawer.tsx`) lacked explicit `overflow-y-auto overscroll-contain` on `<dialog>`; added so longer plans / error notices always scroll cleanly at 360×740. Also styled its unstyled `Connect wallet` button (shown on Privy builds) with explicit `min-h-10` padding and border.
- **Small 360 px spacing/clipping issues fixed:**
  - `UniversalPayModal.tsx`: `Route` and `Direct SOL transfer / Jupiter v2` collided (`RouteDirect SOL transfer / Jupiter v2`) at 360 px; added `flex-wrap gap-x-2` on the estimate rows.
  - `ReferralModal.tsx`, `LaunchpadDrawer.tsx`, `UniversalPayModal.tsx`, `AgentOnboardModal.tsx`: added `gap-2` and `min-w-0` to dialog headers so titles/badges never touch the close button at 360 px.
  - `ReferralModal.tsx`: stacked the invite-code input and `Apply Code` button below `sm` (`flex-col sm:flex-row`) so the `"Enter invite code"` placeholder is no longer clipped to `"Enter invite co"` at 360 px.

## QA regression gate (`scripts/qa/mobile-path.mjs`)

`scripts/qa/mobile-path.mjs` now:

1. Measures every visible interactive control (`button`, `a[href]`, `input:not([type="hidden"])`, `select`, `textarea`, `summary`, `[role="button"]`, `[role="tab"]`, `[role="switch"]`) on mobile viewports (`<1024 px`) and **fails** if width or height drops below `40 px`, unless matched by the named `ACCEPTED_SMALL_TARGETS` allowlist (`wterm-hidden-textarea`, `wrapped-checkbox-input` with a verified `>=40×40` `<label>`).
2. Opens all five quick-action dialogs (`Onboard Agent`, `Referrals`, `Launchpad` + *Launch from Alpha*, `Shielded Vault`, `Universal Pay` + *Any SPL*) and the mobile `Terminal` tab, failing on dialog horizontal overflow, height exceeding the viewport, or a tall dialog that cannot scroll.
3. Accepts `MOBILE_PATH_PRIVY=1` (or `NEXT_PUBLIC_PRIVY_APP_ID` in the environment) to assert that the header `"Connect Solana wallet"` button is enabled and ≥ 40×40 px on Privy-configured builds, while still passing unchanged in CI's keyless `bun run qa` (which checks the same `<button>` in its `"Anonymous session"` state).

Verified red-then-green: running the updated `scripts/qa/mobile-path.mjs` against the unfixed build failed on step 1 (`button:"Anonymous session" (134.4x20px)`, `a:"Data by CoinGecko API" (108.3x24px)`). After rebuilding with the fixes, all 8 matrix runs passed:

- Privy + live CoinGecko: Chromium `390×844` (23 steps), Chromium `360×740` (25 steps), WebKit `390×844` (23 steps), WebKit `360×740` (25 steps) — all `PASS`.
- Keyless: Chromium `390×844` (22 steps), Chromium `360×740` (26 steps), WebKit `390×844` (22 steps), WebKit `360×740` (26 steps) — all `PASS`.

## Before / after screenshots (Privy-configured + live CoinGecko)

Pixel comparison of the 1280×800 first screen before vs after shows **0 changed pixels** in the header/top bar (`y < 140`) and **0 layout shifts** across the entire viewport (the 0.23% pixel delta on Privy+live and 0.18% on keyless lies strictly inside live Jupiter quote figures and the Scout UTC scan timestamp).

| View | Before | After |
|---|---|---|
| 390×844 first screen (Privy) | ![Before 390x844](media/before-privy-390.png) | ![After 390x844](media/after-privy-390.png) |
| 1280×800 first screen (Privy) | ![Before 1280x800](media/before-privy-1280.png) | ![After 1280x800](media/after-privy-1280.png) |

## What was not tested

- Physical iOS / Android devices (real Safari toolbar collapse, virtual keyboard height, safe-area insets).
- A real Privy app ID, real wallet connection, transaction signing, or on-chain execution (the connected `Get referral link` / `Disconnect` button classes and unlocked Board controls were verified by code review and build/test checks, not with a signed-in wallet session).
- Live production `https://anonl.fun` (no deploys or writes).
