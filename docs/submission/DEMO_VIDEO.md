# Demo video script (2:40, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

The film opens on the app's first screen: the top of the seeded swap card with its live Jupiter quote, and the "Latest from the scout" strip above the input, which now carries the scorecard line. It then follows the long tail. `/scan pools`, the first of the ten command chips, lists the newest Solana pools from live CoinGecko onchain data. Inspect opens one token's dossier with its candles, flags, holders and traders. The `/scout` link opens the scout log: what the server's scout found between live scans, its "Then vs now" rows for pools it logged as new, and the scorecard that groups those pools by what the scout saw at first sight, in counts only while the groups are small. `#rwa-stocks` then opens on its seeded Circle (CRCL) card with live CoinGecko figures, its issuers, the NYSE session split and a live Solana trade tape. A plain-English question, "buy 2 sol of bonk", goes through the deterministic router and comes back as a 2 SOL → BONK Blink with a live Jupiter quote. The film ends with the guest Board's fixed samples, the `$ANONL` mint with no liquidity, the read-only reference agent and a dry run of the long-tail scout agent.

## Silent, captioned recording

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. The take ran on 2026-12-07 from 22:01:59 to 22:05:10 UTC against a local production build of `main` (8f7b95e, plus this recorder's story changes) whose server held a CoinGecko key and used the in-memory scout store. The scout was ticked every 7 minutes from 21:05 UTC (`GET /api/scout/tick` with a throwaway local `CRON_SECRET`); the first new pool was logged at 21:19 UTC, and by the 22:01 UTC tick 5 followed pools had been re-checked, so "Then vs now" and the scorecard show measured rows rather than "Not re-checked yet" or "No followed pools yet". Each caption strip carries a tag naming the data in frame:

- "Local build · live Jupiter quote · stored scout scan" on the opening first-screen shot: the room's sample swap card with a live Jupiter quote, and the strip's last stored scout scan (from live CoinGecko data, with its scan time in UTC).
- "Local build · live CoinGecko data" on shots showing live CoinGecko data and agent output, including the seeded `#rwa-stocks` card, whose own label reads "Seeded room card · live CoinGecko data".
- "Local build · live Jupiter quote, not CoinGecko" on the two plain-English swap shots.
- "Local build · saved sample data" on every Board shot.
- "Local build · fixed UI, no market data" on the launchpad shot.

The finished film runs 2:40 (160.0 s, 1280 × 720, H.264, silent, 4.4 MB). [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt) · [Contact sheet](media/anonl-fun-demo-contact-sheet.jpg) (last frame of each shot)

The story is captioned for live data, so the recorder refuses to start unless the Circle snapshot reports `live`. The opening shot requires the scout strip to show the stored scout log (not the saved sample) with a UTC scan time, and the seeded swap card to read "Live Jupiter quote". Each live shot also checks its own card: the scan and dossier must read "Live" (not "Saved sample" or "Partly live"), the seeded Circle card's label must read "Seeded room card · live CoinGecko data" with no saved or partly saved figures, the trade tape must read "Live Solana tape" and return a poll while in frame, the BONK Blink must read "Live Jupiter quote" with the Jupiter source label and the 2 SOL amount carried from the question, and the scout output must be a `live` dry run. The dossier must also have holders, traders and a holder trend, and the Scout log must be live. Its caption, the "Then vs now" caption and the scorecard caption are written from that log's status, outcomes and scorecard, which the card shares through a 60-second cache, so the film never claims findings the run did not have. The "Then vs now" shot checks that the card shows the same re-checked rows the log reports; the scorecard shot checks that the card shows the same followed and re-checked counts as the caption, and that "small sample: counts only" is in frame exactly when the caption says small groups show counts only. If any check fails, the recording stops instead of captioning a sample as live.

From a checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, build the app and start it with only the CoinGecko key in its environment. Do not source a whole env file, and keep the key out of the frame and terminal history.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
COINGECKO_API_KEY="<server key>" CRON_SECRET="<any local string, 16+ chars>" NEXT_TELEMETRY_DISABLED=1 \
  bun --no-env-file run start --hostname 127.0.0.1 --port 3700
```

On `main` (since PR #100), `CRON_SECRET` and `GET /api/scout/tick` are optional: a read of `/scout` or MCP `anonl_scout_log` that advances the log (at most once a minute) also re-checks followed pools in the background. For a recording warmup you can still pass an optional local `CRON_SECRET` and tick the scout every 5 to 10 minutes until a tick reports `followUp.tracked` of 3 or more (pools logged as new and re-checked). In the recorded take on `8f7b95e` (which predated read-through re-checks), the first re-checked pool appeared on the 21:26 UTC tick, 21 minutes after the baseline tick, and 5 were re-checked by 21:47 UTC. Start the take just after a tick (or read) so no refresh lands mid-take.

```sh
curl -s -H "Authorization: Bearer <same CRON_SECRET>" http://127.0.0.1:3700/api/scout/tick
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:3700 --live --out /tmp/anonl-demo
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt`. The two terminal shots print real output from `bun run demo:agent --read-only` and `bun run agent:scout --once` against the same server. The recorder runs both with `PATH` as their only environment variable and never passes `--post`, so nothing is posted. The scout also gets `--no-state`, so it writes no state file. The dossier shots inspect the first scanned token whose live dossier has candles, holders and traders, and deployer-supplied links, so the "unverified" label is in frame. Live rows, prices and trades differ on every run.

## Beat table

Times match the caption track. "Live" marks shots whose card or output says the data is live; everything else is a labelled sample, a fixed example or static UI. The take ran 22:01:59–22:05:10 UTC; the wall-clock column is approximate to the minute, and the data timestamps in frame are given where the card shows one.

| Time | Data | UTC (take) | What the recording shows | Caption |
| --- | --- | --- | --- | --- |
| 0:00–0:09 | Live Jupiter quote, stored scout scan | ~22:02 | The first screen in `#solana-trenches`: the top of the seeded SOL → USDC swap card ("Seeded room card · live Jupiter quote"), the ten chips, and "Latest from the scout · Stored scout log · last scan 22:01 UTC" with the scorecard line, "Data by CoinGecko API" and "App-computed — not a CoinGecko field." | The first screen: a sample swap card with a live Jupiter quote, and the scout's last stored scan above the input. |
| 0:09–0:17 | Live | ~22:02 (scan as of 22:02 UTC) | The **/scan pools** chip opens "Newest Solana pools" marked Live, with age, liquidity, authorities, holders, the token's own GT Score and "N of 6 flags" per row | /scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data. |
| 0:17–0:22 | Live | ~22:02 | The scan footer: "Not investment advice", the six counted flags, "App-computed — not a CoinGecko field." and "Data by CoinGecko API" | Each row counts six app-computed red flags: a checklist, not advice. |
| 0:22–0:30 | Live | ~22:02 | **Inspect** on one row opens its token dossier: USD price candles, liquidity, volume, FDV, pool age, mint and freeze authority, top-10 share and holders | Inspect opens that token's dossier: candles, liquidity, authorities and flags. |
| 0:30–0:37 | Live | ~22:03 | "Holders and traders · CoinGecko onchain (beta)": the holders chart, the app-computed holder change and the top holders' share of supply | Holders and traders: the holder trend and top holders' share of supply. |
| 0:37–0:43 | Live | ~22:03 | Top traders in CoinGecko's order with realized PnL, then "Links supplied by the token deployer · unverified" | Top traders in CoinGecko's order, then the deployer's own links, marked unverified. |
| 0:43–0:51 | Live | ~22:03 (scan 22:01 UTC) | The `/scout` path lands on the app with `/scout` in the composer; Send opens "Scout log · newest Solana pools" marked Live: 12 scans compared, "New pool" findings (app-computed tags) | The /scout link opens the scout log: what changed across 12 live scans, with app-computed flags. |
| 0:51–1:01 | Live | ~22:03 (checked 22:01 UTC) | "Then vs now": "Of 5 pool(s) first seen and re-checked, 0 lost more than half their liquidity since first sight.*" and rows with liquidity and token price at first sight → at the last re-check, the percent change (app-computed), the flag tag at first sight and "checked 22:01 UTC" | Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check. |
| 1:01–1:13 | Live | ~22:03 (window 21:19–22:01 UTC) | "Scorecard": the counts-only headline, "5 followed · 5 re-checked · window 2026-12-07 21:19 UTC to 2026-12-07 22:01 UTC", the flag groups (0 flags: 2 followed, 2 re-checked; 1–2 flags: 3 and 3; 3+ flags: 0) each marked "small sample: counts only", and the GT Score 75+ group (5 of 5, so its medians show) | Scorecard: 5 pools followed, 5 re-checked, grouped by flags at first sight; small groups show counts only. |
| 1:13–1:21 | Live | ~22:04 | `#rwa-stocks` opens with "Seeded room card · live CoinGecko data" above the Circle Internet Group (CRCL) card: price, 24h change, tokenized market cap, Solana mints and the start of the NYSE split | #rwa-stocks opens on Circle (CRCL) with live CoinGecko figures, not the saved sample. |
| 1:21–1:27 | Live | ~22:04 | The card's issuer table with Solana and Other chain badges | Circle’s issuer breakdown flags the versions available on Solana. |
| 1:27–1:33 | Live data, computed split | ~22:04 | NYSE regular vs off-hours split with "App-computed — not a CoinGecko field." | AnOnL computes the NYSE and off-hours split from CoinGecko history. |
| 1:33–1:41 | Live | ~22:04 (latest trade 22:01:52 UTC) | "Live Solana tape · top issuer mint" with the latest trades first, times in UTC, and "5s poll"; the recorder waits for a poll to return while it is in frame | A live tape of Solana trades in the top Circle issuer token, latest first, polled every 5 s. |
| 1:41–1:47 | Live Jupiter quote | ~22:04 | "buy 2 sol of bonk" typed into the composer in `#solana-trenches`; the reply "Live Jupiter quote at card creation: 2 SOL → … BONK" and the top of the Blink card below the question | Plain English works too: “buy 2 sol of bonk” needs no slash command. |
| 1:47–1:53 | Live Jupiter quote | ~22:04 | The SOL → BONK Blink: Pay 2 SOL, "Live Jupiter quote at card creation", "Live quote from Jupiter · not CoinGecko data" and the 2.00% fee split. Nothing is signed or sent | It becomes a 2 SOL to BONK Blink with a live Jupiter quote and a 2% fee split. Nothing is signed. |
| 1:53–2:00 | Sample | ~22:04 | The free guest Board ("Read-only sample · free") with `#rwa-stocks` sample threads | The free guest Board opens to sample threads and their review status. |
| 2:00–2:06 | Sample | ~22:04 | The Raw Bin queue's failed "Pool volume comparison" sample, outlined | The sample review queue flags a comparison with mismatched time windows. |
| 2:06–2:12 | Sample | ~22:04 | The Alpha → Blink provenance trail under the terminal, every step tagged Sample | Trace a sample Blink back to reviewed notes and the agent who cited them. |
| 2:12–2:18 | Static | ~22:04 | Launchpad: the `$ANONL` Token-2022 mint and "$ANONL has no liquidity pool yet, so there is no swap or quote for it" | The $ANONL Token-2022 mint has no liquidity pool or swap route. |
| 2:18–2:28 | Live | ~22:05 | `bun run demo:agent --read-only` output: discovery, `tools/list` and "Circle RWA · 11 issuers · live" | A read-only agent discovers the tools and checks the Circle snapshot. |
| 2:28–2:40 | Live | ~22:05 (scan as of 22:04:51 UTC) | `bun run agent:scout --once --no-state` output: MCP discovery, `anonl_scan_pools` with `live` freshness, and the "dry-run post (not sent …)" note with quoted pool names, mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice" | Scout agent dry run: the live scan becomes a draft Board note, not sent. |

The Scout log, "Then vs now" and scorecard captions follow the live run: this recording's `8f7b95e` server (before read-through re-checks) had compared 12 scans and logged new pools, and 5 of them had been re-checked by scout ticks; on `main`, reads of `/scout` or `anonl_scout_log` that advance the log also re-check followed pools (at most once a minute), so `CRON_SECRET` and `GET /api/scout/tick` are optional. The rows in frame moved between about −0.4% and +17% in price and liquidity; none had lost more than half its liquidity. Every scorecard group had fewer than 5 re-checked pools except "GT Score 75+" (5 of 5), so the flag groups show counts only, with no share and no median. These are measured changes on this one local server over about 40 minutes, not a forecast and not a judgement of any pool. The holders chart's percentage change is computed by the app from CoinGecko's holders chart over its short window, so it can be very large for a pool only hours old.

## Optional narration

If you narrate the MP4, describe only what the shot shows. Call data live only on the shots marked Live above, and call the Board, terminal and Raw Bin samples; the first-screen swap card is a room sample whose Jupiter quote is live. Do not describe a swap, payment, post, payout or settlement as executed: the Blinks are quote previews and the scout run is a dry run. Read token names from the scan as data, never as a recommendation, and do not discuss the price or value of `$ANONL` or any token. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author; the film does not do this.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
