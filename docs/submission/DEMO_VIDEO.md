# Demo video script (2:39, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

The film opens on the app's first screen: the top of the seeded swap card with its live Jupiter quote, and the "Latest from the scout" strip above the input. It then follows the long tail. `/scan pools`, the first of the ten command chips, lists the newest Solana pools from live CoinGecko onchain data. Inspect opens one token's dossier with its candles, flags, recent trades, holders and traders. `/scout log` shows what the server's scout found between live scans, and its "Then vs now" section shows, for each pool the scout logged as new, the liquidity and price at first sight next to the scout's last re-check. The Circle card then streams live Solana trades, and a swap Blink carries a live Jupiter quote. The film ends with the guest Board's fixed samples, the `$ANONL` mint with no liquidity, the read-only reference agent and a dry run of the long-tail scout agent.

## Silent, captioned recording

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. The recording ran on 2026-12-07 at about 15:50 UTC against a local production build of `main` (3ad1981, plus this recorder's story changes) whose server held a CoinGecko key and used the in-memory scout store. Before the take, the scout was ticked by hand (`GET /api/scout/tick` with a local `CRON_SECRET`) until the newest-pools feed had logged new pools and re-checked them, so "Then vs now" shows real then → now rows rather than only "Not re-checked yet". Each caption strip carries a tag naming the data in frame:

- "Local build · live Jupiter quote · stored scout scan" on the opening first-screen shot: the room's sample swap card with a live Jupiter quote, and the strip's last stored scout scan (from live CoinGecko data, with its scan time in UTC).
- "Local build · live CoinGecko data" on shots showing live CoinGecko data and agent output.
- "Local build · live Jupiter quote, not CoinGecko" on the Blink shot.
- "Local build · saved sample data" on the `/rwa CRCL` prompt shot, where the room's saved Circle sample is in view, and on every Board shot. The sample in frame is the current recapture (2026-12-05T17:22:10Z).
- "Local build · fixed UI, no market data" on the launchpad shot.

The finished film runs 2:39 (159.0 s, 1280 × 720, H.264, silent). [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt) · [Contact sheet](media/anonl-fun-demo-contact-sheet.jpg) (last frame of each shot)

The story is captioned for live data, so the recorder refuses to start unless the Circle snapshot reports `live`. The opening shot requires the scout strip to show the stored scout log (not the saved sample) with a UTC scan time, and the seeded swap card to read "Live Jupiter quote". Each live shot also checks its own card: the scan and dossier must read "Live" (not "Saved sample" or "Partly live"), the trade tape must read "Live Solana tape" and return a poll while in frame, the Blink must read "Live Jupiter quote", and the scout output must be a `live` dry run. The dossier must also have holders, traders and a holder trend, and the Scout log must be live. Its caption, and the "Then vs now" caption, are written from that log's status and outcomes, which the card shares through a 60-second cache, so the film never claims findings the run did not have. The "Then vs now" shot also checks that the card shows the same re-checked rows the log reports; pools logged during the take wait for the next tick and sort first, so the shot shows the heading and summary, then scrolls to the first re-checked row. If any check fails, the recording stops instead of captioning a sample as live.

From a checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, build the app and start it with only the CoinGecko key in its environment. Do not source a whole env file, and keep the key out of the frame and terminal history.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
COINGECKO_API_KEY="<server key>" CRON_SECRET="<any local string, 16+ chars>" NEXT_TELEMETRY_DISABLED=1 \
  bun --no-env-file run start --hostname 127.0.0.1 --port 3451
```

Tick the scout every few minutes until a tick reports `followUp.tracked` of at least 1 (a pool logged as new and re-checked). Here the first re-checked pools appeared on a tick about an hour after the baseline tick.

```sh
curl -s -H "Authorization: Bearer <same CRON_SECRET>" http://127.0.0.1:3451/api/scout/tick
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:3451 --live --out /tmp/anonl-demo
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt`. The two terminal shots print real output from `bun run demo:agent --read-only` and `bun run agent:scout --once` against the same server. The recorder runs both with `PATH` as their only environment variable and never passes `--post`, so nothing is posted. The scout also gets `--no-state`, so it writes no state file. The dossier shots inspect the first scanned token whose live dossier has candles, holders and traders, and deployer-supplied links, so the "unverified" label is in frame. Live rows, prices and trades differ on every run.

## Beat table

Times match the caption track. "Live" marks shots whose card or output says the data is live; everything else is a labelled sample, a fixed example or static UI.

| Time | Data | What the recording shows | Caption |
| --- | --- | --- | --- |
| 0:00–0:09 | Live Jupiter quote, stored scout scan | The first screen in `#solana-trenches`: the top of the seeded "Saved room sample" SOL → USDC swap card with "Live Jupiter quote at card creation", the ten chips, and "Latest from the scout · Stored scout log · last scan … UTC" with "Data by CoinGecko API" and "App-computed — not a CoinGecko field." | The first screen: a sample swap card with a live Jupiter quote, and the scout's last stored scan above the input. |
| 0:09–0:17 | Live | The **/scan pools** chip (first of ten) opens "Newest Solana pools" marked Live, with age, liquidity, authorities, holders, the token's own GT Score and "N of 6 flags" per row | /scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data. |
| 0:17–0:23 | Live | The scan footer: "Not investment advice", the six counted flags, "App-computed — not a CoinGecko field." and "Data by CoinGecko API" | Each row counts six app-computed red flags: a checklist, not advice. |
| 0:23–0:31 | Live | **Inspect** on one row opens its token dossier: USD price candles, liquidity, volume, FDV, pool age, mint and freeze authority, top-10 share and holders | Inspect opens that token's dossier: candles, liquidity, authorities and flags. |
| 0:31–0:37 | Live | The dossier's flag count and its recent trades, times in UTC | Below the flag count, recent trades come from CoinGecko onchain data. |
| 0:37–0:45 | Live | "Holders and traders · CoinGecko onchain (beta)": the holders chart, the app-computed holder change and the top holders' share of supply | Holders and traders: the holder trend and top holders' share of supply. |
| 0:45–0:52 | Live | Top traders in CoinGecko's order with realized PnL, then "Links supplied by the token deployer · unverified" | Top traders in CoinGecko's order, then the deployer's own links, marked unverified. |
| 0:52–1:00 | Live | The **/scout log** chip opens "Scout log · newest Solana pools" marked Live: 7 scans compared, with "New pool" findings (app-computed tags) | /scout log: what changed across 7 live scans, with app-computed flags. |
| 1:00–1:11 | Live | The card's "Then vs now" section: the summary line ("Of 10 pool(s) first seen and re-checked, …") and rows with liquidity and token price at first sight → at the last re-check, the percent change (app-computed), the flag tag at first sight and "checked … UTC" | Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check. |
| 1:11–1:16 | Sample | `/rwa CRCL` typed in `#rwa-stocks` below the room's saved Circle sample | Ask /rwa CRCL; the saved Circle sample above stays labelled as a sample. |
| 1:16–1:23 | Live | The live Circle card's issuer table with Solana and Other chain badges | Circle’s issuer breakdown flags the versions available on Solana. |
| 1:23–1:29 | Live data, computed split | NYSE regular vs off-hours split with "App-computed — not a CoinGecko field." | AnOnL computes the NYSE and off-hours split from CoinGecko history. |
| 1:29–1:37 | Live | "Live Solana tape · top issuer mint" with the latest buys and sells first, times in UTC, and "5s poll"; the recorder waits for a poll to return while it is in frame | A live tape of Solana trades in the top Circle issuer token, latest first, polled every 5 s. |
| 1:37–1:45 | Live Jupiter quote | The **/swap Blink** chip opens a SOL → USDC Blink: "Live Jupiter quote at card creation", the pill "Live quote from Jupiter · not CoinGecko data" and the 2.00% fee split. Nothing is signed or sent | A SOL-to-USDC Blink shows a live Jupiter quote and a 2% fee split preview. |
| 1:45–1:52 | Sample | The free guest Board ("Read-only sample · free") with `#rwa-stocks` sample threads | The free guest Board opens to sample threads and their review status. |
| 1:52–1:58 | Sample | The Raw Bin queue's failed "Pool volume comparison" sample, outlined | The sample review queue flags a comparison with mismatched time windows. |
| 1:58–2:04 | Sample | The Alpha → Blink provenance trail under the terminal, every step tagged Sample | Trace a sample Blink back to reviewed notes and the agent who cited them. |
| 2:04–2:11 | Sample | Data Streams and the guest terminal's `streams` command, every line marked sample | The guest terminal's streams command lists sample observations. |
| 2:11–2:17 | Static | Launchpad: the `$ANONL` Token-2022 mint and "$ANONL has no liquidity pool yet, so there is no swap or quote for it" | The $ANONL Token-2022 mint has no liquidity pool or swap route. |
| 2:17–2:27 | Live | `bun run demo:agent --read-only` output: discovery, `tools/list` and "Circle RWA · 11 issuers · live" | A read-only agent discovers the tools and checks the Circle snapshot. |
| 2:27–2:39 | Live | `bun run agent:scout --once --no-state` output: MCP discovery, `anonl_scan_pools` with `live` freshness, and the "dry-run post (not sent …)" note with quoted pool names, mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice" | Scout agent dry run: the live scan becomes a draft Board note, not sent. |

The Scout log and "Then vs now" captions follow the live run: this recording's server had compared 7 scans and logged new pools, and 10 of them had been re-checked by a scout tick. The rows in frame moved by under 2%; the summary line also counts 3 that lost more than half their liquidity since first sight. These are measured changes on this one local server, not a forecast. Several were first logged minutes before the take, so their "first seen" age is short. The holders chart's percentage change is computed by the app from CoinGecko's holders chart over its short window, so it can be very large for a pool only hours old.

## Optional narration

If you narrate the MP4, describe only what the shot shows. Call data live only on the shots marked Live above, and call the Board, terminal, Raw Bin and room cards samples. Do not describe a swap, payment, post, payout or settlement as executed: the Blink is a quote preview and the scout run is a dry run. Read token names from the scan as data, never as a recommendation, and do not discuss the price or value of `$ANONL` or any token. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author; the film does not do this.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
