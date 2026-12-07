# Mobile + WebKit judge path (`MOBILE_PATH.md`)

**This is browser emulation with Playwright, not a real device.** Viewport size, touch (`hasTouch`) and, for Chromium, `isMobile` were emulated in headless engines on macOS. Safari on a real iPhone/iPad (dynamic toolbar, on-screen keyboard, safe-area insets, real fonts) was **not** tested.

Run on 2026-12-07 from branch `markeljan/mobile-webkit-pass` (base `origin/main` 8f7b95e), `playwright-core` 1.65.2 (WebKit build 2388, Firefox build 1572, Chrome channel for Chromium).

## What was driven

`scripts/qa/mobile-path.mjs` replays one path per browser/viewport and saves a screenshot per step:

1. first screen (`/`)
2. tap the `/scan pools` chip
3. tap **Inspect** on the first pool row (token dossier)
4. tap `/scout log`, then page through the card (scorecard section included)
5. switch to `#rwa-stocks` (Rooms tab at <1024 px), wait for the seeded CRCL card, page through it (issuer table, live tape)
6. type `whats the safest new pool`, then `buy 2 sol of bonk`
7. open `/scan` and `/scout` as direct URLs
8. switch to **Board + Terminal** mode

Matrix: WebKit 390×844 and 820×1180, Firefox 390×844, Chromium 390×844 — each against two production servers (`next build` + `next start`): **keyless** (port 3720, every secret empty) and **live** (port 3721, only `COINGECKO_API_KEY` set). 8 runs, 109 screenshots.

At every step the script measures: page `scrollWidth` vs viewport (horizontal scroll), any card/section/list wider than the viewport, text running past its chat bubble (measured on the text's own range box, so a long unbroken token is caught), the composer on screen, console errors and uncaught page errors, and every visible button/tab under 40 px tall. I also looked at every screenshot, side by side per step (WebKit | Chromium | Firefox | WebKit-iPad).

## Defects found and fixed

| # | Defect | Where | Browsers / widths | Fix | Before | After |
|---|---|---|---|---|---|---|
| 1 | **Text clipped**: a long mint in `/token <mint>` and in the "was not looked up" reply ran ~34–44 px past the message bubble and was cut off by the feed | chat message bubble | all three engines at 390 (keyless and live); fits at 820 and 1280 | `break-words` on the message `<article>` (`src/components/AnOnLApp.tsx`) | [WebKit](mobile-path/before/keyless-webkit-390-03-token-dossier.jpg) · [Chromium](mobile-path/before/keyless-chromium-390-03-token-dossier.jpg) · [Firefox](mobile-path/before/keyless-firefox-390-03-token-dossier.jpg) · [live WebKit](mobile-path/before/live-webkit-390-03-token-dossier.jpg) | [WebKit](mobile-path/keyless-webkit-390-03-token-dossier.jpg) · [Chromium](mobile-path/keyless-chromium-390-03-token-dossier.jpg) · [Firefox](mobile-path/keyless-firefox-390-03-token-dossier.jpg) · [live WebKit](mobile-path/live-webkit-390-03-token-dossier.jpg) |
| 2 | **Label split / overlapping columns**: on the swap card, "Estimated Out (USDC)" broke onto two lines with "(USDC)" alone and the price-impact text squeezed beside it whenever the impact had several digits (e.g. `0.00139%`). Looked like a WebKit-vs-Chromium difference in the first pass (WebKit got `0.00139%`, Chromium `0%` in that run), but it follows the live quote value: with the same stubbed value both engines split the label | `BlinkSwapCard` (first screen, `buy 2 sol of bonk`) | 390 (any engine, data-dependent) | below `lg` only: row may wrap (`max-lg:flex-wrap max-lg:gap-x-2`), label `max-lg:whitespace-nowrap`, so the impact drops to its own line whole | Live impact values vary per run, so before and after were both checked with the seed quote stubbed (`page.route` on `/api/quote/seed`, impact `0.00139%`), before on a build of `origin/main` 8f7b95e: label 32 px tall (two lines) in [WebKit](mobile-path/before/fix2-stubbed-impact-0.00139-webkit-390.jpg) · [Chromium](mobile-path/before/fix2-stubbed-impact-0.00139-chromium-390.jpg) | label 16 px (one line), impact on its own line: [WebKit](mobile-path/fix2-stubbed-impact-0.00139-webkit-390.jpg) · [Chromium](mobile-path/fix2-stubbed-impact-0.00139-chromium-390.jpg) |
| 3 | **Buttons under 40 px**: "Run /scan pools" and "Open /scout log" in the *Latest from the scout* strip were 28 px | `ScoutTeaserStrip` (first screen, `/scan`, `/scout`) | 390 and 820, all engines | `min-h-10`, `lg:min-h-7` (desktop unchanged) | [WebKit 390](mobile-path/before/keyless-webkit-390-01-first-screen.jpg) · [WebKit 820](mobile-path/before/keyless-webkit-820-01-first-screen.jpg) | [WebKit 390](mobile-path/keyless-webkit-390-01-first-screen.jpg) · [WebKit 820](mobile-path/keyless-webkit-820-01-first-screen.jpg) |
| 4 | **Button under 40 px**: "Open the saved WIF sample instead" (keyless token dossier) was 26 px | `CardStack` | 390 and 820, all engines | `max-lg:min-h-10` | [WebKit 390](mobile-path/before/keyless-webkit-390-03-token-dossier.jpg) · [WebKit 820](mobile-path/before/keyless-webkit-820-03-token-dossier.jpg) | [WebKit 390](mobile-path/keyless-webkit-390-03-token-dossier.jpg) · [WebKit 820](mobile-path/keyless-webkit-820-03-token-dossier.jpg) |
| 5 | **Button under 40 px**: "Show more (N)" under the live RWA tape was 17 px | `RwaBreakdownCard` (live `#rwa-stocks`) | 390 and 820, all engines | `max-lg:min-h-10` | [WebKit 390](mobile-path/before/live-webkit-390-10-rwa-stocks-scroll-2.jpg) · [Chromium 390](mobile-path/before/live-chromium-390-10-rwa-stocks-scroll-2.jpg) · [WebKit 820](mobile-path/before/live-webkit-820-05-rwa-stocks-card.jpg) | [WebKit 390](mobile-path/live-webkit-390-10-rwa-stocks-scroll-2.jpg) · [Chromium 390](mobile-path/live-chromium-390-10-rwa-stocks-scroll-2.jpg) · [WebKit 820](mobile-path/live-webkit-820-05-rwa-stocks-card.jpg) |

### Desktop 1280 stays pixel-stable

Same path at 1280×800, Chromium, keyless server, before vs after the fixes, compared pixel by pixel (`pngjs`, per-channel threshold): 10 of 14 steps are **identical**. The 4 that differ (first screen, `buy 2 sol of bonk`, `/scan`, `/scout`) differ only inside the live Jupiter quote figures (estimated-out and price-impact digits). Two runs **before** any change differed in the same boxes, so that is quote noise, not layout. Fix 2 and the button sizes are scoped below `lg`, so classes at 1280 are the same as before; `break-words` does nothing at 1280 because the mints fit.

Before/after at 1280: [first screen before](mobile-path/desktop-1280/before-keyless-chromium-1280-01-first-screen.jpg) · [after](mobile-path/desktop-1280/after-keyless-chromium-1280-01-first-screen.jpg) · [dossier before](mobile-path/desktop-1280/before-keyless-chromium-1280-03-token-dossier.jpg) · [after](mobile-path/desktop-1280/after-keyless-chromium-1280-03-token-dossier.jpg) · [RWA before](mobile-path/desktop-1280/before-keyless-chromium-1280-08-rwa-stocks-scroll-1.jpg) · [after](mobile-path/desktop-1280/after-keyless-chromium-1280-08-rwa-stocks-scroll-1.jpg) · [bonk swap before](mobile-path/desktop-1280/before-keyless-chromium-1280-11-free-text-buy-bonk.jpg) · [after](mobile-path/desktop-1280/after-keyless-chromium-1280-11-free-text-buy-bonk.jpg)

## Checked and found fine (before and after)

- **No horizontal page scroll** and no card wider than the viewport at any step, in any engine, keyless or live.
- **No console errors or uncaught page errors** at any step (8 runs).
- **Composer** on screen at every chat step; it sits above the bottom footer and is not covered (emulation has no on-screen keyboard; see below).
- **Room switch at 390**: Rooms tab → `#rwa-stocks` works in all three engines.
- **Attribution**: "Data by CoinGecko API" and "App-computed — not a CoinGecko field." are visible on the scan card, dossier, scout log (incl. the scorecard section), RWA card (NYSE split tag + tape + footer), scout strip, Board panels and the page footer at 390, as on desktop.
- **WebKit vs Chromium**: after the fixes, the same layout step for step. Remaining differences are native controls (Firefox shows number-input spinners) and live figures that changed between runs.
- Contrast: nothing unreadable in the screenshots; `bun run qa` (axe) passes.

## Not fixed / not verified

- **"Anonymous session" (wallet control) measures 20 px tall.** In this build it is a *disabled* status label inside a 38 px bordered pill (no Privy app id), so nothing to tap. With Privy configured the same element becomes "Connect Solana wallet" and its tap target would be that 20 px line. Not changed, because the header height at 1280 would change; flagged for a follow-up.
- "Build <SYMBOL> Blink" on scan rows uses `min-h-7` (28 px); it only renders for rows with a swap route and did not appear in either run, so I did not see it or change it.
- **The scorecard was only seen in its empty state** ("No followed pools yet") on both servers: a fresh server has no followed pools, and keyless never computes one. A filled scorecard at 390 was not seen.
- Real iOS Safari behaviour: the dynamic toolbar, the on-screen keyboard over the composer, `env(safe-area-inset-*)`, and pinch-zoom on focus were not tested. Firefox has no `isMobile` emulation; it ran at 390×844 with a desktop UA.
- iPad (820) ran in WebKit only; Firefox and Chromium ran at 390 only, as briefed.

## Replay script

`scripts/qa/mobile-path.mjs` (Chromium, 390×844, keyless by default) now runs inside `bun run qa` after `first-screen.mjs`. About 14 s. It fails on horizontal overflow, a card wider than the viewport, text cut off at a bubble's edge, the composer off screen, or any console error. It lists sub-40 px buttons without failing.

Cross-browser replay used for this report (against a running server):

```sh
QA_BASE_URL=http://127.0.0.1:3720 MOBILE_PATH_BROWSER=webkit MOBILE_PATH_VIEWPORT=820x1180 \
  MOBILE_PATH_SHOTS=out MOBILE_PATH_LABEL=keyless-webkit-820 MOBILE_PATH_REPORT=out/r.json bun scripts/qa/mobile-path.mjs
```

`MOBILE_PATH_SOFT=1` reports failures and keeps going (used to capture the "before" pass).

Before the fixes, the script's own checks failed only on defect 1 (clipped text at 390: keyless steps 3–4, live step 3, in WebKit, Chromium and Firefox). Defects 2–5 were found by reading the screenshots and the sub-40 px list.

## Gate

On the final code: `bun test` (815 pass, 9 skip, 0 fail across 92 files), `bun run typecheck`, `bun run lint`, `bun run build`, and `bun run qa` (which now includes `mobile-path.mjs`, plus axe and the keyless grounding audit) all exit 0.

## All steps after the fixes

Screenshots are JPEG (390 at 1×, 820 scaled to 560 px wide) to keep `docs/qa/mobile-path/` under 6 MB. "pass" = no overflow, no wide card, no clipped text, no console error, and no sub-40 px button apart from the disabled wallet label above.

| Mode | Browser | Viewport | # | Step | Result (after fixes) | Screenshot |
|---|---|---|---|---|---|---|
| keyless | chromium | 390×844 | 1 | first-screen | pass | [keyless-chromium-390-01-first-screen.jpg](mobile-path/keyless-chromium-390-01-first-screen.jpg) |
| keyless | chromium | 390×844 | 2 | scan-pools | pass | [keyless-chromium-390-02-scan-pools.jpg](mobile-path/keyless-chromium-390-02-scan-pools.jpg) |
| keyless | chromium | 390×844 | 3 | token-dossier | pass | [keyless-chromium-390-03-token-dossier.jpg](mobile-path/keyless-chromium-390-03-token-dossier.jpg) |
| keyless | chromium | 390×844 | 4 | scout-log-top | pass | [keyless-chromium-390-04-scout-log-top.jpg](mobile-path/keyless-chromium-390-04-scout-log-top.jpg) |
| keyless | chromium | 390×844 | 5 | scout-log-scroll-1 | pass | [keyless-chromium-390-05-scout-log-scroll-1.jpg](mobile-path/keyless-chromium-390-05-scout-log-scroll-1.jpg) |
| keyless | chromium | 390×844 | 6 | scout-log-scroll-2 | pass | [keyless-chromium-390-06-scout-log-scroll-2.jpg](mobile-path/keyless-chromium-390-06-scout-log-scroll-2.jpg) |
| keyless | chromium | 390×844 | 7 | rwa-stocks-card | pass | [keyless-chromium-390-07-rwa-stocks-card.jpg](mobile-path/keyless-chromium-390-07-rwa-stocks-card.jpg) |
| keyless | chromium | 390×844 | 8 | rwa-stocks-scroll-1 | pass | [keyless-chromium-390-08-rwa-stocks-scroll-1.jpg](mobile-path/keyless-chromium-390-08-rwa-stocks-scroll-1.jpg) |
| keyless | chromium | 390×844 | 9 | rwa-stocks-scroll-2 | pass | [keyless-chromium-390-09-rwa-stocks-scroll-2.jpg](mobile-path/keyless-chromium-390-09-rwa-stocks-scroll-2.jpg) |
| keyless | chromium | 390×844 | 10 | free-text-safest-new-pool | pass | [keyless-chromium-390-10-free-text-safest-new-pool.jpg](mobile-path/keyless-chromium-390-10-free-text-safest-new-pool.jpg) |
| keyless | chromium | 390×844 | 11 | free-text-buy-bonk | pass | [keyless-chromium-390-11-free-text-buy-bonk.jpg](mobile-path/keyless-chromium-390-11-free-text-buy-bonk.jpg) |
| keyless | chromium | 390×844 | 12 | direct-scan | pass | [keyless-chromium-390-12-direct-scan.jpg](mobile-path/keyless-chromium-390-12-direct-scan.jpg) |
| keyless | chromium | 390×844 | 13 | direct-scout | pass | [keyless-chromium-390-13-direct-scout.jpg](mobile-path/keyless-chromium-390-13-direct-scout.jpg) |
| keyless | chromium | 390×844 | 14 | board-terminal | pass | [keyless-chromium-390-14-board-terminal.jpg](mobile-path/keyless-chromium-390-14-board-terminal.jpg) |
| keyless | firefox | 390×844 | 1 | first-screen | pass | [keyless-firefox-390-01-first-screen.jpg](mobile-path/keyless-firefox-390-01-first-screen.jpg) |
| keyless | firefox | 390×844 | 2 | scan-pools | pass | [keyless-firefox-390-02-scan-pools.jpg](mobile-path/keyless-firefox-390-02-scan-pools.jpg) |
| keyless | firefox | 390×844 | 3 | token-dossier | pass | [keyless-firefox-390-03-token-dossier.jpg](mobile-path/keyless-firefox-390-03-token-dossier.jpg) |
| keyless | firefox | 390×844 | 4 | scout-log-top | pass | [keyless-firefox-390-04-scout-log-top.jpg](mobile-path/keyless-firefox-390-04-scout-log-top.jpg) |
| keyless | firefox | 390×844 | 5 | scout-log-scroll-1 | pass | [keyless-firefox-390-05-scout-log-scroll-1.jpg](mobile-path/keyless-firefox-390-05-scout-log-scroll-1.jpg) |
| keyless | firefox | 390×844 | 6 | scout-log-scroll-2 | pass | [keyless-firefox-390-06-scout-log-scroll-2.jpg](mobile-path/keyless-firefox-390-06-scout-log-scroll-2.jpg) |
| keyless | firefox | 390×844 | 7 | rwa-stocks-card | pass | [keyless-firefox-390-07-rwa-stocks-card.jpg](mobile-path/keyless-firefox-390-07-rwa-stocks-card.jpg) |
| keyless | firefox | 390×844 | 8 | rwa-stocks-scroll-1 | pass | [keyless-firefox-390-08-rwa-stocks-scroll-1.jpg](mobile-path/keyless-firefox-390-08-rwa-stocks-scroll-1.jpg) |
| keyless | firefox | 390×844 | 9 | rwa-stocks-scroll-2 | pass | [keyless-firefox-390-09-rwa-stocks-scroll-2.jpg](mobile-path/keyless-firefox-390-09-rwa-stocks-scroll-2.jpg) |
| keyless | firefox | 390×844 | 10 | free-text-safest-new-pool | pass | [keyless-firefox-390-10-free-text-safest-new-pool.jpg](mobile-path/keyless-firefox-390-10-free-text-safest-new-pool.jpg) |
| keyless | firefox | 390×844 | 11 | free-text-buy-bonk | pass | [keyless-firefox-390-11-free-text-buy-bonk.jpg](mobile-path/keyless-firefox-390-11-free-text-buy-bonk.jpg) |
| keyless | firefox | 390×844 | 12 | direct-scan | pass | [keyless-firefox-390-12-direct-scan.jpg](mobile-path/keyless-firefox-390-12-direct-scan.jpg) |
| keyless | firefox | 390×844 | 13 | direct-scout | pass | [keyless-firefox-390-13-direct-scout.jpg](mobile-path/keyless-firefox-390-13-direct-scout.jpg) |
| keyless | firefox | 390×844 | 14 | board-terminal | pass | [keyless-firefox-390-14-board-terminal.jpg](mobile-path/keyless-firefox-390-14-board-terminal.jpg) |
| keyless | webkit | 390×844 | 1 | first-screen | pass | [keyless-webkit-390-01-first-screen.jpg](mobile-path/keyless-webkit-390-01-first-screen.jpg) |
| keyless | webkit | 390×844 | 2 | scan-pools | pass | [keyless-webkit-390-02-scan-pools.jpg](mobile-path/keyless-webkit-390-02-scan-pools.jpg) |
| keyless | webkit | 390×844 | 3 | token-dossier | pass | [keyless-webkit-390-03-token-dossier.jpg](mobile-path/keyless-webkit-390-03-token-dossier.jpg) |
| keyless | webkit | 390×844 | 4 | scout-log-top | pass | [keyless-webkit-390-04-scout-log-top.jpg](mobile-path/keyless-webkit-390-04-scout-log-top.jpg) |
| keyless | webkit | 390×844 | 5 | scout-log-scroll-1 | pass | [keyless-webkit-390-05-scout-log-scroll-1.jpg](mobile-path/keyless-webkit-390-05-scout-log-scroll-1.jpg) |
| keyless | webkit | 390×844 | 6 | scout-log-scroll-2 | pass | [keyless-webkit-390-06-scout-log-scroll-2.jpg](mobile-path/keyless-webkit-390-06-scout-log-scroll-2.jpg) |
| keyless | webkit | 390×844 | 7 | rwa-stocks-card | pass | [keyless-webkit-390-07-rwa-stocks-card.jpg](mobile-path/keyless-webkit-390-07-rwa-stocks-card.jpg) |
| keyless | webkit | 390×844 | 8 | rwa-stocks-scroll-1 | pass | [keyless-webkit-390-08-rwa-stocks-scroll-1.jpg](mobile-path/keyless-webkit-390-08-rwa-stocks-scroll-1.jpg) |
| keyless | webkit | 390×844 | 9 | rwa-stocks-scroll-2 | pass | [keyless-webkit-390-09-rwa-stocks-scroll-2.jpg](mobile-path/keyless-webkit-390-09-rwa-stocks-scroll-2.jpg) |
| keyless | webkit | 390×844 | 10 | free-text-safest-new-pool | pass | [keyless-webkit-390-10-free-text-safest-new-pool.jpg](mobile-path/keyless-webkit-390-10-free-text-safest-new-pool.jpg) |
| keyless | webkit | 390×844 | 11 | free-text-buy-bonk | pass | [keyless-webkit-390-11-free-text-buy-bonk.jpg](mobile-path/keyless-webkit-390-11-free-text-buy-bonk.jpg) |
| keyless | webkit | 390×844 | 12 | direct-scan | pass | [keyless-webkit-390-12-direct-scan.jpg](mobile-path/keyless-webkit-390-12-direct-scan.jpg) |
| keyless | webkit | 390×844 | 13 | direct-scout | pass | [keyless-webkit-390-13-direct-scout.jpg](mobile-path/keyless-webkit-390-13-direct-scout.jpg) |
| keyless | webkit | 390×844 | 14 | board-terminal | pass | [keyless-webkit-390-14-board-terminal.jpg](mobile-path/keyless-webkit-390-14-board-terminal.jpg) |
| keyless | webkit | 820×1180 | 1 | first-screen | pass | [keyless-webkit-820-01-first-screen.jpg](mobile-path/keyless-webkit-820-01-first-screen.jpg) |
| keyless | webkit | 820×1180 | 2 | scan-pools | pass | [keyless-webkit-820-02-scan-pools.jpg](mobile-path/keyless-webkit-820-02-scan-pools.jpg) |
| keyless | webkit | 820×1180 | 3 | token-dossier | pass | [keyless-webkit-820-03-token-dossier.jpg](mobile-path/keyless-webkit-820-03-token-dossier.jpg) |
| keyless | webkit | 820×1180 | 4 | scout-log-top | pass | [keyless-webkit-820-04-scout-log-top.jpg](mobile-path/keyless-webkit-820-04-scout-log-top.jpg) |
| keyless | webkit | 820×1180 | 5 | rwa-stocks-card | pass | [keyless-webkit-820-05-rwa-stocks-card.jpg](mobile-path/keyless-webkit-820-05-rwa-stocks-card.jpg) |
| keyless | webkit | 820×1180 | 6 | rwa-stocks-scroll-1 | pass | [keyless-webkit-820-06-rwa-stocks-scroll-1.jpg](mobile-path/keyless-webkit-820-06-rwa-stocks-scroll-1.jpg) |
| keyless | webkit | 820×1180 | 7 | free-text-safest-new-pool | pass | [keyless-webkit-820-07-free-text-safest-new-pool.jpg](mobile-path/keyless-webkit-820-07-free-text-safest-new-pool.jpg) |
| keyless | webkit | 820×1180 | 8 | free-text-buy-bonk | pass | [keyless-webkit-820-08-free-text-buy-bonk.jpg](mobile-path/keyless-webkit-820-08-free-text-buy-bonk.jpg) |
| keyless | webkit | 820×1180 | 9 | direct-scan | pass | [keyless-webkit-820-09-direct-scan.jpg](mobile-path/keyless-webkit-820-09-direct-scan.jpg) |
| keyless | webkit | 820×1180 | 10 | direct-scout | pass | [keyless-webkit-820-10-direct-scout.jpg](mobile-path/keyless-webkit-820-10-direct-scout.jpg) |
| keyless | webkit | 820×1180 | 11 | board-terminal | pass | [keyless-webkit-820-11-board-terminal.jpg](mobile-path/keyless-webkit-820-11-board-terminal.jpg) |
| live | chromium | 390×844 | 1 | first-screen | pass | [live-chromium-390-01-first-screen.jpg](mobile-path/live-chromium-390-01-first-screen.jpg) |
| live | chromium | 390×844 | 2 | scan-pools | pass | [live-chromium-390-02-scan-pools.jpg](mobile-path/live-chromium-390-02-scan-pools.jpg) |
| live | chromium | 390×844 | 3 | token-dossier | pass | [live-chromium-390-03-token-dossier.jpg](mobile-path/live-chromium-390-03-token-dossier.jpg) |
| live | chromium | 390×844 | 4 | scout-log-top | pass | [live-chromium-390-04-scout-log-top.jpg](mobile-path/live-chromium-390-04-scout-log-top.jpg) |
| live | chromium | 390×844 | 5 | scout-log-scroll-1 | pass | [live-chromium-390-05-scout-log-scroll-1.jpg](mobile-path/live-chromium-390-05-scout-log-scroll-1.jpg) |
| live | chromium | 390×844 | 6 | scout-log-scroll-2 | pass | [live-chromium-390-06-scout-log-scroll-2.jpg](mobile-path/live-chromium-390-06-scout-log-scroll-2.jpg) |
| live | chromium | 390×844 | 7 | scout-log-scroll-3 | pass | [live-chromium-390-07-scout-log-scroll-3.jpg](mobile-path/live-chromium-390-07-scout-log-scroll-3.jpg) |
| live | chromium | 390×844 | 8 | rwa-stocks-card | pass | [live-chromium-390-08-rwa-stocks-card.jpg](mobile-path/live-chromium-390-08-rwa-stocks-card.jpg) |
| live | chromium | 390×844 | 9 | rwa-stocks-scroll-1 | pass | [live-chromium-390-09-rwa-stocks-scroll-1.jpg](mobile-path/live-chromium-390-09-rwa-stocks-scroll-1.jpg) |
| live | chromium | 390×844 | 10 | rwa-stocks-scroll-2 | pass | [live-chromium-390-10-rwa-stocks-scroll-2.jpg](mobile-path/live-chromium-390-10-rwa-stocks-scroll-2.jpg) |
| live | chromium | 390×844 | 11 | free-text-safest-new-pool | pass | [live-chromium-390-11-free-text-safest-new-pool.jpg](mobile-path/live-chromium-390-11-free-text-safest-new-pool.jpg) |
| live | chromium | 390×844 | 12 | free-text-buy-bonk | pass | [live-chromium-390-12-free-text-buy-bonk.jpg](mobile-path/live-chromium-390-12-free-text-buy-bonk.jpg) |
| live | chromium | 390×844 | 13 | direct-scan | pass | [live-chromium-390-13-direct-scan.jpg](mobile-path/live-chromium-390-13-direct-scan.jpg) |
| live | chromium | 390×844 | 14 | direct-scout | pass | [live-chromium-390-14-direct-scout.jpg](mobile-path/live-chromium-390-14-direct-scout.jpg) |
| live | chromium | 390×844 | 15 | board-terminal | pass | [live-chromium-390-15-board-terminal.jpg](mobile-path/live-chromium-390-15-board-terminal.jpg) |
| live | firefox | 390×844 | 1 | first-screen | pass | [live-firefox-390-01-first-screen.jpg](mobile-path/live-firefox-390-01-first-screen.jpg) |
| live | firefox | 390×844 | 2 | scan-pools | pass | [live-firefox-390-02-scan-pools.jpg](mobile-path/live-firefox-390-02-scan-pools.jpg) |
| live | firefox | 390×844 | 3 | token-dossier | pass | [live-firefox-390-03-token-dossier.jpg](mobile-path/live-firefox-390-03-token-dossier.jpg) |
| live | firefox | 390×844 | 4 | scout-log-top | pass | [live-firefox-390-04-scout-log-top.jpg](mobile-path/live-firefox-390-04-scout-log-top.jpg) |
| live | firefox | 390×844 | 5 | scout-log-scroll-1 | pass | [live-firefox-390-05-scout-log-scroll-1.jpg](mobile-path/live-firefox-390-05-scout-log-scroll-1.jpg) |
| live | firefox | 390×844 | 6 | scout-log-scroll-2 | pass | [live-firefox-390-06-scout-log-scroll-2.jpg](mobile-path/live-firefox-390-06-scout-log-scroll-2.jpg) |
| live | firefox | 390×844 | 7 | scout-log-scroll-3 | pass | [live-firefox-390-07-scout-log-scroll-3.jpg](mobile-path/live-firefox-390-07-scout-log-scroll-3.jpg) |
| live | firefox | 390×844 | 8 | rwa-stocks-card | pass | [live-firefox-390-08-rwa-stocks-card.jpg](mobile-path/live-firefox-390-08-rwa-stocks-card.jpg) |
| live | firefox | 390×844 | 9 | rwa-stocks-scroll-1 | pass | [live-firefox-390-09-rwa-stocks-scroll-1.jpg](mobile-path/live-firefox-390-09-rwa-stocks-scroll-1.jpg) |
| live | firefox | 390×844 | 10 | rwa-stocks-scroll-2 | pass | [live-firefox-390-10-rwa-stocks-scroll-2.jpg](mobile-path/live-firefox-390-10-rwa-stocks-scroll-2.jpg) |
| live | firefox | 390×844 | 11 | free-text-safest-new-pool | pass | [live-firefox-390-11-free-text-safest-new-pool.jpg](mobile-path/live-firefox-390-11-free-text-safest-new-pool.jpg) |
| live | firefox | 390×844 | 12 | free-text-buy-bonk | pass | [live-firefox-390-12-free-text-buy-bonk.jpg](mobile-path/live-firefox-390-12-free-text-buy-bonk.jpg) |
| live | firefox | 390×844 | 13 | direct-scan | pass | [live-firefox-390-13-direct-scan.jpg](mobile-path/live-firefox-390-13-direct-scan.jpg) |
| live | firefox | 390×844 | 14 | direct-scout | pass | [live-firefox-390-14-direct-scout.jpg](mobile-path/live-firefox-390-14-direct-scout.jpg) |
| live | firefox | 390×844 | 15 | board-terminal | pass | [live-firefox-390-15-board-terminal.jpg](mobile-path/live-firefox-390-15-board-terminal.jpg) |
| live | webkit | 390×844 | 1 | first-screen | pass | [live-webkit-390-01-first-screen.jpg](mobile-path/live-webkit-390-01-first-screen.jpg) |
| live | webkit | 390×844 | 2 | scan-pools | pass | [live-webkit-390-02-scan-pools.jpg](mobile-path/live-webkit-390-02-scan-pools.jpg) |
| live | webkit | 390×844 | 3 | token-dossier | pass | [live-webkit-390-03-token-dossier.jpg](mobile-path/live-webkit-390-03-token-dossier.jpg) |
| live | webkit | 390×844 | 4 | scout-log-top | pass | [live-webkit-390-04-scout-log-top.jpg](mobile-path/live-webkit-390-04-scout-log-top.jpg) |
| live | webkit | 390×844 | 5 | scout-log-scroll-1 | pass | [live-webkit-390-05-scout-log-scroll-1.jpg](mobile-path/live-webkit-390-05-scout-log-scroll-1.jpg) |
| live | webkit | 390×844 | 6 | scout-log-scroll-2 | pass | [live-webkit-390-06-scout-log-scroll-2.jpg](mobile-path/live-webkit-390-06-scout-log-scroll-2.jpg) |
| live | webkit | 390×844 | 7 | scout-log-scroll-3 | pass | [live-webkit-390-07-scout-log-scroll-3.jpg](mobile-path/live-webkit-390-07-scout-log-scroll-3.jpg) |
| live | webkit | 390×844 | 8 | rwa-stocks-card | pass | [live-webkit-390-08-rwa-stocks-card.jpg](mobile-path/live-webkit-390-08-rwa-stocks-card.jpg) |
| live | webkit | 390×844 | 9 | rwa-stocks-scroll-1 | pass | [live-webkit-390-09-rwa-stocks-scroll-1.jpg](mobile-path/live-webkit-390-09-rwa-stocks-scroll-1.jpg) |
| live | webkit | 390×844 | 10 | rwa-stocks-scroll-2 | pass | [live-webkit-390-10-rwa-stocks-scroll-2.jpg](mobile-path/live-webkit-390-10-rwa-stocks-scroll-2.jpg) |
| live | webkit | 390×844 | 11 | free-text-safest-new-pool | pass | [live-webkit-390-11-free-text-safest-new-pool.jpg](mobile-path/live-webkit-390-11-free-text-safest-new-pool.jpg) |
| live | webkit | 390×844 | 12 | free-text-buy-bonk | pass | [live-webkit-390-12-free-text-buy-bonk.jpg](mobile-path/live-webkit-390-12-free-text-buy-bonk.jpg) |
| live | webkit | 390×844 | 13 | direct-scan | pass | [live-webkit-390-13-direct-scan.jpg](mobile-path/live-webkit-390-13-direct-scan.jpg) |
| live | webkit | 390×844 | 14 | direct-scout | pass | [live-webkit-390-14-direct-scout.jpg](mobile-path/live-webkit-390-14-direct-scout.jpg) |
| live | webkit | 390×844 | 15 | board-terminal | pass | [live-webkit-390-15-board-terminal.jpg](mobile-path/live-webkit-390-15-board-terminal.jpg) |
| live | webkit | 820×1180 | 1 | first-screen | pass | [live-webkit-820-01-first-screen.jpg](mobile-path/live-webkit-820-01-first-screen.jpg) |
| live | webkit | 820×1180 | 2 | scan-pools | pass | [live-webkit-820-02-scan-pools.jpg](mobile-path/live-webkit-820-02-scan-pools.jpg) |
| live | webkit | 820×1180 | 3 | token-dossier | pass | [live-webkit-820-03-token-dossier.jpg](mobile-path/live-webkit-820-03-token-dossier.jpg) |
| live | webkit | 820×1180 | 4 | scout-log-top | pass | [live-webkit-820-04-scout-log-top.jpg](mobile-path/live-webkit-820-04-scout-log-top.jpg) |
| live | webkit | 820×1180 | 5 | rwa-stocks-card | pass | [live-webkit-820-05-rwa-stocks-card.jpg](mobile-path/live-webkit-820-05-rwa-stocks-card.jpg) |
| live | webkit | 820×1180 | 6 | rwa-stocks-scroll-1 | pass | [live-webkit-820-06-rwa-stocks-scroll-1.jpg](mobile-path/live-webkit-820-06-rwa-stocks-scroll-1.jpg) |
| live | webkit | 820×1180 | 7 | free-text-safest-new-pool | pass | [live-webkit-820-07-free-text-safest-new-pool.jpg](mobile-path/live-webkit-820-07-free-text-safest-new-pool.jpg) |
| live | webkit | 820×1180 | 8 | free-text-buy-bonk | pass | [live-webkit-820-08-free-text-buy-bonk.jpg](mobile-path/live-webkit-820-08-free-text-buy-bonk.jpg) |
| live | webkit | 820×1180 | 9 | direct-scan | pass | [live-webkit-820-09-direct-scan.jpg](mobile-path/live-webkit-820-09-direct-scan.jpg) |
| live | webkit | 820×1180 | 10 | direct-scout | pass | [live-webkit-820-10-direct-scout.jpg](mobile-path/live-webkit-820-10-direct-scout.jpg) |
| live | webkit | 820×1180 | 11 | board-terminal | pass | [live-webkit-820-11-board-terminal.jpg](mobile-path/live-webkit-820-11-board-terminal.jpg) |
