# Pitch deck

Eleven 1920x1080 slides for the Long Tail: AI Agents with CoinGecko Data submission.

- Source: [deck.html](deck.html), one self-contained page. Fonts (Space Grotesk, IBM Plex Mono, Pixelify Sans, SIL Open Font License, latin subset from Google Fonts) and screenshots sit in [fonts/](fonts/) and [img/](img/); the page makes no network requests.
- Output: [../media/anonl-fun-deck.pdf](../media/anonl-fun-deck.pdf) and [../media/deck/slide-NN.png](../media/deck/).
- Claims: [CLAIMS.md](CLAIMS.md) maps every number and statement to a file and line or a command output.

## Rebuild

```sh
bun install
node scripts/deck/build.mjs
```

Needs Google Chrome installed (`playwright-core` with `channel: "chrome"`, as in `scripts/qa`; set `CHROME_PATH` to override). The build fails if the page makes any non-file request, a font or image does not load, or any slide's text leaves its frame.

## Retake the screenshots

Start a local build of `main` with only the CoinGecko key (never source the whole env file), then capture:

```sh
COINGECKO_API_KEY=… PORT=3590 bun dev
QA_BASE_URL=http://localhost:3590 node scripts/deck/capture.mjs first scan dossier scout
```

Each PNG gets a JSON sidecar with its capture time and whether the card read live or saved sample. Update the slide captions and [CLAIMS.md](CLAIMS.md) to match, then rebuild. The scout's "Then vs now" fills after at least two live scans (a minute or more apart) with a new pool in between: either open `/scout` (or call MCP `anonl_scout_log`) so read-through re-checks run in the background, or set an optional local `CRON_SECRET` and call `GET /api/scout/tick` with `Authorization: Bearer …`.
