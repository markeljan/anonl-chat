# First screen across browsers and rooms (2026-12-07)

Playwright 1.65.2 headless: Chromium (bundled), WebKit, Firefox. Production `next start`.
"keyless" = `COINGECKO_API_KEY=` (saved samples); "live" = server-side CoinGecko key, live data.
All 72 combinations (3 browsers x 2 viewports x 6 rooms x 2 builds) were checked; these are a sample.
PNGs are palette-compressed (128 colours).

| File | Browser | Viewport | Room | Build | Moment |
| --- | --- | --- | --- | --- | --- |
| `webkit-live-solana-trenches-1280-open.png` | WebKit | 1280x800 | #solana-trenches | live | first screen |
| `webkit-live-solana-trenches-390-scan.png` | WebKit | 390x844 | #solana-trenches | live | after `/scan pools` |
| `firefox-live-rwa-stocks-390-open.png` | Firefox | 390x844 | #rwa-stocks | live | first screen |
| `firefox-live-rwa-stocks-390-rwa.png` | Firefox | 390x844 | #rwa-stocks | live | after `/rwa CRCL` |
| `chromium-live-whale-tape-1280-scout.png` | Chromium | 1280x800 | #whale-tape | live | after `/scout` |
| `chromium-keyless-whale-tape-390-open.png` | Chromium | 390x844 | #whale-tape | keyless | first screen (the case fixed in this PR) |
| `firefox-keyless-alpha-desks-1280-open.png` | Firefox | 1280x800 | #alpha-desks | keyless | first screen |
| `webkit-keyless-launchpad-390-launch.png` | WebKit | 390x844 | #launchpad | keyless | after `/launch CRCLGAP` |
