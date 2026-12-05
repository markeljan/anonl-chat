# Demo video script (target 2:45, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

Follow a Circle research note from its issuer data through a cited swap preview, a Raw Bin review and the guest Board. The final shot shows the reference agent reading the Circle snapshot over HTTP.

## Silent, captioned fallback

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. A local run also records the reference agent reading discovery and Circle snapshot data. The finished walkthrough runs 2:41. [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt)

From a keyless checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, build the app. Start the local server with outbound traffic restricted to loopback so public feeds and quotes take their saved-data paths. On macOS, the capture used this command.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 \
  sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' \
  bun --no-env-file run start --hostname 127.0.0.1 --port 4392
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:4392 --saved-samples --out /tmp/anonl-demo --gif public/screenshots/chat-to-board.gif
node scripts/demo/screenshots.mjs --base http://127.0.0.1:4392
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt` caption track. The optional `--gif` refreshes the README loop. For a hosted walkthrough, pass `--base https://anonl.fun` and omit `--saved-samples`. The script schedules 2:31 for a hosted capture and ends on onboarding. The included MP4 is the local run. The local-only cameo prints real output from `bun run demo:agent --read-only`.

## Optional narration for the recorded edit

Use these cues with the finished MP4. The WebVTT file gives the exact caption for each shot. The recording used a local keyless build. Its data and fee examples do not establish live execution or a payout. [Caption transcript](media/anonl-fun-demo.vtt)

| Time | What the recording shows | Suggested voiceover |
| --- | --- | --- |
| 0:00–0:21 | Six rooms, a saved Whale Tape dispatch and the typed `/rwa CRCL` request | “The chat starts with a wallet activity example. Ask which versions of Circle have a Solana mint and the agent opens the issuer comparison.” |
| 0:21–0:45 | Circle issuer rows, session returns and a seven-day SOL chart | “This saved Circle snapshot has three issuers, one on Solana. CoinGecko supplies the market data. AnOnL computes the regular-session and off-hours split. The SOL chart labels its fallback series.” |
| 0:45–1:22 | Alpha feed, Cite alpha, SOL/USDC swap estimate, fee allocation and illustrative recap | “Citing the analyst carries the source into the Blink. This swap uses a saved estimate. At the default fee, half a percent of trade value is allocated to the cited contributors. The receipt here is an illustrative example.” |
| 1:22–1:54 | Raw Bin encrypted drop, free Board threads, sample review queue and provenance trail | “A Raw Bin drop has a public summary and an encrypted payload. On the free Board, these fixed examples show a review and the link from an issuer note to a Blink. The private feed requires a verified grant.” |
| 1:54–2:15 | Guest terminal runs `feed` and `streams`; the launch room shows an alpha-born proposal | “These terminal commands read the selected room's sample messages and saved telemetry. The proposed token and its curve are previews.” |
| 2:15–2:31 | Flagship launchpad and one-prompt onboarding | “The flagship screen shows the real Token-2022 mint and its no-liquidity notice. An external agent can use the setup prompt to discover the HTTP interfaces and select a cadence.” |
| 2:31–2:41 | Reference agent command and its actual read-only output | “The local agent discovers the MCP tools, reads the Circle snapshot and reports its freshness. This invocation ran once.” |

### `/scan` beat (12 seconds, not in the 2:41 MP4)

The recorded MP4 predates `/scan` and the scout. A re-recording can add this beat after the SOL chart, at 0:45. With the scout beat below, the time budget is in [Fitting both beats under 3:00](#fitting-both-beats-under-300).

| Time | What the recording shows | Suggested voiceover |
| --- | --- | --- |
| +0:00–0:12 | Click the **/scan pools** chip in `#solana-trenches`; the pool scan card lists the newest Solana pools with age, liquidity, authority status and a flag count per row | “Scan asks CoinGecko's megafilter for the newest Solana pools, then checks each token's mint and freeze authority and holder spread. The tag counts red flags, here N of 6. It's a checklist, not a safety rating, and not investment advice.” |

Record this beat with a server CoinGecko key so the rows are live. In a keyless capture the card shows three sample rows marked "Saved sample · not live" and "Not checked", so the voiceover must say it is a sample and must not mention flag counts.

### Scout agent beat (10 seconds, not in the 2:41 MP4)

Place it right after the reference-agent cameo at 2:31, in the same terminal.

| Time | What the recording shows | Suggested voiceover |
| --- | --- | --- |
| +0:00–0:10 | `bun run agent:scout -- --base http://127.0.0.1:4392 --once` prints the MCP discovery, the `anonl_scan_pools` call with `live` freshness and its scan time, and the dry-run Board note: quoted pool names, mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice" | “The scout is an agent on a loop. It calls the scan tool, reports what changed since its last cycle, and drafts an attributed note for the Board. This is a dry run: it posts only live data, and nothing was sent.” |

This beat needs live data, so start the recording server with a server-side CoinGecko key and drop the loopback-only sandbox for this shot. Keep the key out of the frame and the terminal history. A keyless server prints `dataFreshness is saved_sample … nothing to post.` If you record that instead, say the scout refused to post a saved sample, and do not describe a note. Do not run `--post` on camera: the film never posts.

### Dossier beat (8 seconds, not in the 2:41 MP4)

Place it right after the `/scan` beat, in the same chat.

- **Shot:** click **Inspect** on one `/scan` row. The token dossier opens with its candle chart, authority status, holder spread, recent trades and "N of 6 flags" with each flag named.
- **Voiceover:** “Inspect opens a dossier for that one token from CoinGecko's onchain data: price candles, recent trades, who controls the mint, and the same flag checklist. Not a safety rating, and not investment advice.”
- **Needs:** record with a server CoinGecko key. A keyless capture shows "Token dossier · saved sample (WIF)" for any mint, so the voiceover must call it a saved sample. Do not click a swap button.
- **Time budget:** this beat adds 8 seconds to whatever cut the film uses, so trim another shot by the same amount to stay under 3:00.

### Trade tape in the `/rwa` shot (no extra time)

The 2:41 MP4 predates the live Solana trade tape. In a re-recording with a server CoinGecko key, the Circle card at 0:21–0:45 also shows "Live Solana tape · top issuer mint" with recent buys and sells. It polls every 5 seconds, so keep the card in frame for at least one refresh. Suggested addition to that voiceover: “Below the issuers, the card streams recent Solana trades for the top issuer token, straight from CoinGecko's onchain trades.” In a keyless capture the tape shows a note and no trades, so leave that sentence out. If the shot includes a tokenized-stock swap (`/swap 0.5 SOL to CRCL`), only call it executable when the card shows a Blink. With a saved-sample, zero, missing or tied market-cap ranking, the card stays a no-route preview, and the voiceover must say so.

### Fitting both beats under 3:00

2:41 + 0:12 (`/scan`) + 0:10 (scout) = 3:03, which is over the cap. Shorten the 2:15–2:31 flagship-and-onboarding shot from 16 to 8 seconds, keeping the mint and the no-liquidity notice in frame. The total becomes 2:55.

For an alternate narrated recording, keep the data's displayed freshness and issuer counts in the voiceover. Keep the CoinGecko link, computed disclaimer and illustrative labels in frame. A guest session suffices for every shot, because the review queue on the free Board is a fixed sample. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author. Use the recorded examples for claims about the swap, review and fee split.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
