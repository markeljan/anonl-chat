# X launch-thread media kit

Media for the seven-post thread in [SOCIAL.md](../../SOCIAL.md#x-launch-thread). Alt text for each file is on the line under its post there. Nothing here has been posted.

| File | Post | Size | Format | Source and data |
| --- | --- | --- | --- | --- |
| [post1-first-screen.jpg](post1-first-screen.jpg) | 1 | 216 KB | 1600 × 900 JPG | Local build, 2026-12-08 16:06 UTC. First screen: chatroom window and the seeded SOL → USDC Blink with a live Jupiter quote. No CoinGecko figures in the crop. |
| [post2-scan-pools.jpg](post2-scan-pools.jpg) | 2 | 138 KB | 1600 × 900 JPG | Local build with a CoinGecko key, 2026-12-08 16:07 UTC, card reads LIVE. `/scan pools` header, first row and footer labels. |
| [anonl-fun-scan.gif](anonl-fun-scan.gif) | 2 (instead of the still) | 345 KB | 800 × 450 GIF, 12 fps, 6.0 s | Cut from the [demo film](../anonl-fun-demo.mp4?raw=1) (`https://anonl.fun`, recorded 2026-12-09 00:14 UTC, live CoinGecko data): film 0:08.0–0:14.0, the `/scan pools` shot (`ACR / SOL`). |
| [post3-dossier.jpg](post3-dossier.jpg) | 3 | 140 KB | 1600 × 900 JPG | Local build with a CoinGecko key, 2026-12-08 16:07 UTC, card reads PARTLY LIVE (CoinGecko top traders unavailable at that moment). POPCAT dossier: header, authorities and flags, holders chart, footer. |
| [post4-token-search.jpg](post4-token-search.jpg) | 4 | 146 KB | 1600 × 900 JPG | Local build of `main` with a CoinGecko key, 2026-12-08 16:07 UTC, card reads LIVE. `/token popcat`: header, name warning, first candidate, footer. |
| [post5-scout-dry-run.jpg](post5-scout-dry-run.jpg) | 5 | 148 KB | 1600 × 900 JPG | Frame from the [demo film](../anonl-fun-demo.mp4?raw=1) at 2:51.5 (`bun run agent:scout --base https://anonl.fun --once --no-state`, 2026-12-09 00:17 UTC): 9 MCP tools, live CoinGecko data, one dry-run cycle (posted nothing). |
| [post6-blink-preview.jpg](post6-blink-preview.jpg) | 6 | 129 KB | 1600 × 900 JPG | Local build, 2026-12-08 16:07 UTC. "buy 2 sol of bonk" → SOL → BONK Blink with a live Jupiter quote and the 2% fee split. No CoinGecko data on the card; nothing signed. |
| [anonl-fun-teaser.mp4](anonl-fun-teaser.mp4) | 7 | 627 KB | 1280 × 720 H.264, yuv420p, faststart, silent, 26.0 s | Cut from the [demo film](../anonl-fun-demo.mp4?raw=1) (`https://anonl.fun`, recorded 2026-12-09 00:14–00:17 UTC, live CoinGecko data & Jupiter quote preview): 0:08.0–0:14.0 scan, 0:21.0–0:27.0 Inspect, 0:34.5–0:42.0 Preview a quote, 0:48.5–0:55.0 scout log, with 0.25 s fades. Captions are the film's own. |
| [contact-sheet.jpg](contact-sheet.jpg) | — | 230 KB | 1220 × 1050 JPG | All six stills at 600 px wide, the X timeline check. |

Cropped stills keep the card's LIVE or PARTLY LIVE badge, "Data by CoinGecko API" and "App-computed — not a CoinGecko field." labels. Thin divider lines mark where rows were cut out. The scout dry-run still differs from the 46-minute dry run in post 5: it is one cycle on 2026-12-09, described as such in its alt text. The teaser trims each segment inside its shot's caption window so the card or Jupiter quote preview is settled before the cut starts and every visible caption matches its frame.

## Rebuild

1. To reproduce the film-derived assets (`anonl-fun-teaser.mp4`, `anonl-fun-scan.gif`, `post5-scout-dry-run.jpg`) and `contact-sheet.jpg` from `docs/submission/media/anonl-fun-demo.mp4`, run `scripts/social/build.sh`.
2. To also rebuild the raw-capture stills (`post1`–`post4`, `post6`), start a local server with only the CoinGecko key in its environment (do not source a whole env file, do not echo the key), for example `COINGECKO_API_KEY=... PORT=4121 bun --no-env-file dev`. A keyless server works too; its cards then read "Saved sample · not live", and the alt text must say so.
3. `node scripts/social/capture.mjs --base http://127.0.0.1:4121 --out <dir>` writes 2× card captures, their text and a capture log with each card's label and time.
4. `RAW=<dir> scripts/social/build.sh` writes every file in this folder. Crop bands in the script are pixel rows of that capture; re-check them after a new capture, because live rows change height.
