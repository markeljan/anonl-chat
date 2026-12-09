# Cross-browser walk (WebKit & Firefox) — 2026-12-09

Read-only walk of `https://anonl.fun` (`main` at `d04590a`) using `playwright-core` `1.65.2`: **WebKit desktop** (`webkit-2388`, `1440×900`), **Firefox desktop** (`firefox-1572`, Firefox `159.0`, `1440×900`), and **WebKit iPhone** (`webkit-2388`, mobile Safari UA, `390×844`, `hasTouch: true`). Production spend across runs: `0/3` model-path chats (all chips deterministic), `9/10` Jupiter quotes (`3` WebKit desktop, `3` WebKit mobile, `3` across Firefox initial + `#alpha-desks` completion run skipping duplicate `/swap Blink`), `0` writes. Fixes verified locally on keyless port `3495` against Chrome (`1440×900` & `390×844`).

## Check × browser matrix

| Check | WebKit `1440×900` | Firefox `1440×900` | WebKit iPhone `390×844` |
|---|---|---|---|
| First screen (layout, fonts, SVG logo, scout, chips, `100dvh`) | pass | pass | pass |
| `viewport-fit=cover` safe-area insets (`shell.css`) | pass | pass | **defect** → fixed |
| `"You've Got Alpha!"` ping toast overlap (`aol.css`) | pass | pass | **defect** → fixed |
| Dark card `color-scheme` input (`CardChrome.tsx`) | **defect** (dark arrows) → fixed | **defect** (white box) → fixed | **defect** → fixed |
| Ten command chips (deterministic) | pass (`10/10`) | pass (`10/10` across runs) | pass (`10/10`) |
| Room switching (6 rooms, `0` overflow) | pass | pass | pass |
| `/scan` → Inspect → `"Preview a quote"` → `/scout` | pass (`Clownflare`, `0.015578`) | pass on `#alpha-desks` run (`765 ms`; 1st run timed out) | pass (`CLAWDE`, `0.003958`) |
| `/rwa CRCL` + live Solana tape (`/api/cg-live/`) | pass (`6` rows, live) | pass (`6` rows, live) | pass (`6` rows, live) |
| `"You've Got Alpha"` audio toggle (Web Audio) | pass (`0` errors) | pass (`0` errors) | pass (`0` errors) |
| `"Connect Solana wallet"` Privy modal (no login) | pass (visual; see note) | pass (visual; see note) | pass (visual; see note) |
| Board guest samples + `@wterm/react` WASM (`help`, `streams`) | pass (`200`, `136 px`) | pass (`200`, `136 px`) | pass (`200`, `255 px`) |
| Pay dialog 3 tabs + Launchpad sticky header | pass (`beforeTop=0`, `afterTop=0`) | pass (`beforeTop=0`, `afterTop=0`) | pass (`beforeTop=0`, `afterTop=0`) |
| Clipboard `"Copy mint"` | pass (`Copied`) | pass (`Copied`) | pass (`Copied`) |
| Date/number formatting (`Invalid Date` / `NaN`) | pass (`0` / `0`) | pass (`0` / `0`) | pass (`0` / `0`) |
| CSS (`backdrop-filter`, `scrollbar-*`, `clip`, `gap`, `:has()`, `round()`) | pass | pass (`-webkit-backdrop-filter` n/a) | pass |

## Console errors & failed requests (per browser)

- **WebKit (`1440×900` & `390×844`):** `0` AnOnL.fun app JS errors and `0` failed requests. Privy third-party sign-in bundle triggered `2` CSP `style-src` messages (`1440`) / `6` (`390`), `1` `Permission policy 'Fullscreen' check failed for document with origin 'https: /auth.privy.io'` page error (`1440`), and `1` expected `402` console entry on `/api/x402/board`.
- **Firefox (`1440×900`):** `0` AnOnL.fun app JS errors, `0` page errors. Privy third-party bundle logged `2` CSP `script-src` eval messages (`auth.privy.io`), `2` Datadog CSP-report `OpaqueResponseBlocking` warnings / failed `POST`s (`NS_ERROR_DOM_NETWORK_ERR`), and `1` expected `402` on `/api/x402/board`.

## Defects & fixes

1. **Titlebar ping toast overlapped `h1` at `390×844` (WebKit mobile)**
   - **Before:** `.aol-ping-toast` (`position: absolute; right: 76px`) collided with `"AnOnL 9.0 - You've Got Alpha"` in `h1` (`x: 179` over `39..235`). [Before toast](media/cross-browser/webkit-390-toast-before.png)
   - **Fix:** Below `48rem` in `src/design/aol.css`, flow `.aol-ping-toast` inline before `.aol-winctls` (`margin-left: auto`, `aol-ping-compact` collapses after `2.8 s`). [After toast](media/cross-browser/webkit-390-toast-after.png)
2. **Dark `CardShell` inherited `color-scheme: light` (WebKit & Firefox)**
   - **Before:** `<input type="number">` in `BlinkSwapCard` showed a glaring white spinner box in Firefox and dark-on-dark arrows in WebKit (`inputColorScheme: "light"`). [WebKit before](media/cross-browser/webkit-1440-first-screen.png) · [Firefox before](media/cross-browser/firefox-1440-first-screen.png)
   - **Fix:** Added `[color-scheme:dark]` on `CardShell` and dark input border/bg styling on the `Copy manually` fallback in `src/components/cards/CardChrome.tsx` (`inputColorScheme: "dark"`). [WebKit after](media/cross-browser/webkit-1440-after.png)
3. **Missing `env(safe-area-inset-*)` with `viewport-fit=cover` (iOS WebKit)**
   - **Before:** `src/app/layout.tsx` sets `viewportFit: "cover"`, while `src/design/shell.css` used fixed `7px 12px` / `4px 8px` / `0 12px` paddings (`0px` bottom/top inset). [Mobile first screen](media/cross-browser/webkit-390-first-screen.png)
   - **Fix:** Added `env(safe-area-inset-top/right/bottom/left, 0px)` `calc(...)` paddings to `.topbar__main`, `.topbar__actions`, and `.cg-footer` plus `height: 100vh` fallback on `.shell` in `src/design/shell.css`.
4. **Chrome parity confirmed:** Local `chrome-1440` and `chrome-390` captures after all three CSS fixes match baseline rects to the pixel (`shell` `1440×900` / `390×844`, `topbar` `107 px` / `141 px`, `footer` `41 px`, `overlapsH1: false`). [Chrome unchanged](media/cross-browser/chrome-1440-after.png)

## Notes & evidence

- **Privy selector note:** HeadlessUI renders `#privy-dialog` as a `0×0` outer wrapper while `#privy-modal-content` holds the visible modal (`"Log in or sign up"`, email + wallet options); visual captures confirmed the Privy modal open across all 3 profiles before dismissal.
- **Evidence gallery:** [WebKit desktop](media/cross-browser/webkit-1440-first-screen.png) · [Firefox desktop](media/cross-browser/firefox-1440-first-screen.png) · [WebKit iPhone](media/cross-browser/webkit-390-first-screen.png) · [WebKit iPhone Board+Terminal](media/cross-browser/webkit-390-board-terminal.png)
