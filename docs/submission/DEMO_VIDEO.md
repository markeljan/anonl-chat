# Demo video script (2:45, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

The film opens on the app's first screen: the top of the seeded swap card with its live Jupiter quote, and the "Latest from the scout" strip above the input, which now carries the scorecard line. It then follows the long tail. `/scan pools`, the first of the ten command chips, lists the newest Solana pools from live CoinGecko onchain data. A plain question, "who holds popcat", returns every Solana token using that name as candidates by mint (names are not identities, so the agent never guesses a mint), with a copy marked for huge stated liquidity and little trading; Inspect on the first candidate opens that mint's dossier with its candles, holders and traders. The `/scout` link opens the scout log: what the server's scout found between live scans, its "Then vs now" rows for pools it logged as new, and the scorecard that groups those pools by what the scout saw at first sight, in counts only while the groups are small. `#rwa-stocks` then opens on its seeded Circle (CRCL) card with live CoinGecko figures, its issuers, the NYSE session split and a live Solana trade tape. A plain-English question, "buy 2 sol of bonk", goes through the deterministic router and comes back as a 2 SOL → BONK Blink with a live Jupiter quote. The film ends with the guest Board's fixed samples, the guest terminal (`help`, `streams`, Up arrow), the `$ANONL` mint with no liquidity, the read-only reference agent and a dry run of the long-tail scout agent.

## Silent, captioned recording

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. The take ran on 2026-12-08 from 07:38:37 to 07:41:54 UTC against a local production build of `main` (`48be1bb`, plus this recorder's story changes; no change under `src/`) whose server held only a CoinGecko key and a throwaway local `CRON_SECRET`, and used the in-memory scout store. It was recorded on a local build, not on anonl.fun. The scout was ticked every 6 minutes from 07:08 UTC (`GET /api/scout/tick`); the first followed pool was re-checked on the 07:14 UTC tick, and by the 07:38 UTC tick 3 followed pools had been re-checked (2 of them had lost their liquidity), so "Then vs now" and the scorecard show measured rows rather than "Not re-checked yet" or "No followed pools yet". The tick loop was stopped before the take so no tick landed mid-take. Each caption strip carries a tag naming the data in frame:

- "Local build · live Jupiter quote · stored scout scan" on the opening first-screen shot: the room's sample swap card with a live Jupiter quote, and the strip's last stored scout scan (from live CoinGecko data, with its scan time in UTC).
- "Local build · live CoinGecko data" on shots showing live CoinGecko data and agent output, including the seeded `#rwa-stocks` card, whose own label reads "Seeded room card · live CoinGecko data".
- "Local build · live Jupiter quote, not CoinGecko" on the two plain-English swap shots.
- "Local build · saved sample data" on every Board shot, including the guest terminal.
- "Local build · fixed UI, no market data" on the launchpad shot.

The finished film runs 2:45 (165.0 s, 1280 × 720, H.264, silent, 4.8 MB). [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt) · [Contact sheet](media/anonl-fun-demo-contact-sheet.jpg) (last frame of each shot)

The story is captioned for live data, so the recorder refuses to start unless the Circle snapshot reports `live`. The opening shot requires the scout strip to show the stored scout log (not the saved sample) with a UTC scan time, and the seeded swap card to read "Live Jupiter quote". Each live shot also checks its own card: the scan and dossier must read "Live" (not "Saved sample" or "Partly live"), the seeded Circle card's label must read "Seeded room card · live CoinGecko data" with no saved or partly saved figures, the trade tape must read "Live Solana tape" and return a poll while in frame, the BONK Blink must read "Live Jupiter quote" with the Jupiter source label and the 2 SOL amount carried from the question, and the scout output must be a `live` dry run. The name search must be a live list of several candidates whose count matches the caption, its first Inspect button must name the mint the recorder checked, and the low-trading mark must be in the card exactly when the caption mentions it. That first candidate's dossier must be live with candles, holders, traders, a holder trend and deployer links, and the dossier card must show the inspected mint. The guest terminal shot types `help` and `streams`, waits for each sample reply ("Guest terminal · read-only saved sample", "Board telemetry · saved sample") and ends with `streams` recalled on the prompt by Up arrow, unsent. The Scout log must be live. Its caption, the "Then vs now" caption and the scorecard caption are written from that log's status, outcomes and scorecard, which the card shares through a 60-second cache, so the film never claims findings the run did not have. The "Then vs now" shot checks that the card shows the same re-checked rows the log reports; the scorecard shot checks that the card shows the same followed and re-checked counts as the caption, and that "small sample: counts only" is in frame exactly when the caption says small groups show counts only. If any check fails, the recording stops instead of captioning a sample as live. The recorder also stops if the film would run over 3:00, or outside the 2:35–2:50 target.

From a checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, build the app and start it with only the CoinGecko key in its environment. Do not source a whole env file, and keep the key out of the frame and terminal history.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
COINGECKO_API_KEY="<server key>" CRON_SECRET="<any local string, 16+ chars>" NEXT_TELEMETRY_DISABLED=1 \
  bun --no-env-file run start --hostname 127.0.0.1 --port 3951
```

On `main` (since PR #100), `CRON_SECRET` and `GET /api/scout/tick` are optional: a read of `/scout` or MCP `anonl_scout_log` that advances the log (at most once a minute) also re-checks followed pools in the background. For a recording warmup you can still pass an optional local `CRON_SECRET` and tick the scout every 5 to 10 minutes until a tick reports `followUp.tracked` of 3 or more (pools logged as new and re-checked). In the recorded take on `48be1bb`, the first re-checked pool appeared on the 07:14 UTC tick, 6 minutes after the baseline tick, and 3 were re-checked by 07:38 UTC. Start the take just after a tick (or read) so no refresh lands mid-take.

```sh
curl -s -H "Authorization: Bearer <same CRON_SECRET>" http://127.0.0.1:3951/api/scout/tick
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:3951 --live --out /tmp/anonl-demo
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt`. The two terminal shots print real output from `bun run demo:agent --read-only` and `bun run agent:scout --once` against the same server. The recorder runs both with `PATH` as their only environment variable and never passes `--post`, so nothing is posted. The scout also gets `--no-state`, so it writes no state file. The dossier shots inspect the first candidate of the "popcat" name search, after checking that its live dossier has candles, holders and traders, and deployer-supplied links, so the "unverified" label is in frame. Live rows, prices and trades differ on every run.

## Recording on anonl.fun (read-only)

The checked-in film is still the local take described above. A take on https://anonl.fun (which has served `main` at `598d7d3` since the owner's deploy at 18:44 UTC on 2026-12-08) is prepared but not shipped yet: see "Status" below.

```sh
node scripts/demo/record.mjs --base https://anonl.fun --live --read-only --out /tmp/anonl-demo
```

The recorder refuses any server that is not local unless `--read-only` is passed. On a hosted take the caption tag names the host ("ANONL.FUN · live CoinGecko data" and so on) instead of "Local build", so every frame says where it was recorded. What each part of the recorder sends, read from `scripts/demo/` on 2026-12-08:

| Step | Requests | Writes to the server? |
| --- | --- | --- |
| Browser shots (`story.mjs`) | Page loads and the app's own GETs; `POST /api/chat` for the chips, Inspect, `/scout` and the two typed questions. `browser.mjs` aborts every other non-GET request, so no registration, wallet, Board, Raw Bin or payment call can leave the page | No. `/api/chat` stores nothing (`src/app/api/chat/route.ts`) |
| Caption checks (`story.mjs`) | MCP `tools/call` for `anonl_token_dossier` (twice) and `anonl_scout_log` (once) | No client write. A scout-log read that advances the log (at most once a minute) lets the server re-check followed pools and save the result, as any visitor's `/scout` does |
| Reference agent shot | `bun run demo:agent --read-only`: `GET /llms.txt`, `/skill.md`, `/api/mcp`, MCP `tools/list`, `GET /api/rwa/circle-internet-group` | No. `--read-only` skips registration, the Raw Bin drop, the Blink and the rest (`src/lib/agents/demo-agent.ts:354, 493`) |
| Scout agent shot | `bun run agent:scout --once --no-state`, without `--post`: `GET /api/mcp` and MCP `anonl_scan_pools` | No. Without `--post` the cycle returns before registering or posting (`src/lib/agents/scout-agent.ts:517`), and `--no-state` writes no local file |

The story sends two free-text chat messages ("who holds popcat" and "buy 2 sol of bonk"); everything else is a slash command. On a `--read-only` take the recorder counts them and refuses to send a third.

**Status, 2026-12-08.** Three takes were started against https://anonl.fun between 19:09 and 19:25 UTC; none is checked in.

- On production `/scan pools` and `/token <mint>` are answered through the model gateway, not the deterministic path the local takes used. Measured in headless Chrome: after the `/scan pools` chip the composer was ready again after 27.6 s, 18.9 s and 22.7 s; after Inspect (which sends `/token <mint>`) the dossier card appeared after about 4 s, but the Send button read "Streaming…" for 60 s (the chat route's `maxDuration`), and the reply rendered as an empty `anon#DESK` message above the message holding the card. `/scout` (0.7 s) and the name search (about 1.5 s) are deterministic and fast.
- The first take stopped at the scan shot (the recorder's 15 s wait ran out), and the second at the dossier shot, after the name search. The third ran to the end (165 s) only with a longer wait and a looser card selector, which cut a 60 s wait out of the dossier shot. That take was discarded and the two workarounds removed: a film should not hide a wait a judge would sit through.
- The other checks the story makes all passed on production in that third take: live scan, five "popcat" candidates with one marked for low trading, a live dossier with holders, traders and deployer links, a live Scout log with re-checked rows and an observed scorecard, the live seeded Circle card and trade tape, the 2 SOL → BONK Blink with a live Jupiter quote, the sample Board and guest terminal, the launchpad note, and both agent runs.
- Re-record with the command above once production answers `/scan` and `/token <mint>` within the recorder's 15 s wait, then replace the MP4, caption track, contact sheet and the beat table below, and frame-check one frame per caption. Five free-text chat messages were budgeted for this work on production; three are spent (one in the second take, two in the third), which leaves one full take.

## Beat table

Compared with the previous take (2:40 on `8f7b95e`), this take adds the name search (two shots) and the guest terminal (one shot). The name search replaces the old "Inspect from a scan row" entry into the dossier, so the film has one dossier, not two. To make room, the sample "Alpha → Blink provenance" Board shot was dropped (the third sample-only Board panel in a row, with small text, and the weakest claim the film made), and ten shots lost a second each (first screen, scan, holders, Scout log, Then vs now, Circle card, tape, Board, launchpad) or two (scorecard).

Times match the caption track. "Live" marks shots whose card or output says the data is live; everything else is a labelled sample, a fixed example or static UI. The take ran 07:38:37–07:41:54 UTC; the wall-clock column is approximate to the minute, and the data timestamps in frame are given where the card shows one. The 2:45 film (recorded at `48be1bb`) predates the `/chart` freshness badge and scoped swap footer wording (`#124`) and the guest terminal word wrap (`#122`, so its terminal frames at 2:10–2:18 show lines cut mid-word that `main` no longer cuts); nothing in it is untrue.

| Time | Data | UTC (take) | What the recording shows | Caption |
| --- | --- | --- | --- | --- |
| 0:00–0:08 | Live Jupiter quote, stored scout scan | ~07:39 | The first screen in `#solana-trenches`: the top of the seeded SOL → USDC swap card ("Seeded room card · live Jupiter quote"), the ten chips, and "Latest from the scout · Stored scout log · last scan 07:38 UTC" with the scorecard line, "Data by CoinGecko API" and "App-computed — not a CoinGecko field." | The first screen: a sample swap card with a live Jupiter quote, and the scout's last stored scan above the input. |
| 0:08–0:15 | Live | ~07:39 | The **/scan pools** chip opens "Newest Solana pools" marked Live, with age, liquidity, authorities, holders, the token's own GT Score and "N of 6 flags" per row | /scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data. |
| 0:15–0:20 | Live | ~07:39 | The scan footer: "Not investment advice", the six counted flags, "App-computed — not a CoinGecko field." and "Data by CoinGecko API" | Each row counts six app-computed red flags: a checklist, not advice. |
| 0:20–0:28 | Live | ~07:39 | "who holds popcat" typed into the composer; the "Name search · Token search · popcat" card marked Live, "5 tokens", the note "Names and tickers are not unique … pick by mint, not by name", and the first candidate (POPCAT, mint 7GCihg…YmW2hr, "Listed on CoinGecko", "Ticker shared by 3*") with Inspect | Ask by name: “who holds popcat” lists 5 Solana tokens that use the name, each by its mint. |
| 0:28–0:34 | Live | ~07:39 | The fifth candidate, a POPCAT copy stating $213.52M liquidity with $51.99 24h volume, marked "States over $10M liquidity but traded under 1% of it in 24h.*", then the card's note and app-computed ranking rule | Names are not identities: the agent never guesses a mint, and marks a copy with huge liquidity but little trading. |
| 0:34–0:42 | Live | ~07:39 | **Inspect** on the first candidate opens "Token dossier · POPCAT" marked Live, with mint 7GCihg…YmW2hr and its USD price candles | Inspect on the first candidate opens the live dossier for that exact mint, starting with its price candles. |
| 0:42–0:48 | Live | ~07:39 | "Holders and traders · CoinGecko onchain (beta)": the holders chart, the app-computed holder change and the top holders' share of supply | Holders and traders: the holder trend and top holders' share of supply. |
| 0:48–0:54 | Live | ~07:39 | Top traders in CoinGecko's order with realized PnL, then "Links supplied by the token deployer · unverified" | Top traders in CoinGecko's order, then the deployer's own links, marked unverified. |
| 0:54–1:01 | Live | ~07:40 (scan 07:39 UTC) | The `/scout` path lands on the app with `/scout` in the composer; Send opens "Scout log · newest Solana pools" marked Live: 8 scans compared, "New pool" findings (app-computed tags) | The /scout link opens the scout log: what changed across 8 live scans, with app-computed flags. |
| 1:01–1:10 | Live | ~07:40 (checked 07:39 UTC) | "Then vs now": "Of 3 pool(s) first seen and re-checked, 2 lost more than half their liquidity since first sight.*" and three rows with liquidity and token price at first sight → at the last re-check, the percent change (app-computed), the flag tag at first sight, "Reserves under $1,000 at the last check" on the two drained pools, and "checked 07:39 UTC" | Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check. |
| 1:10–1:20 | Live | ~07:40 (window 07:09–07:39 UTC) | "Scorecard": the counts-only headline, "3 followed · 3 re-checked · window 2026-12-08 07:09 UTC to 2026-12-08 07:39 UTC", the flag groups (0 flags: 1 followed, 1 re-checked; 1–2 flags: 2 and 2; 3+ flags: 0) and the GT Score 75+ group (3 of 3), each marked "small sample: counts only" | Scorecard: 3 pools followed, 3 re-checked, grouped by flags at first sight; small groups show counts only. |
| 1:20–1:27 | Live | ~07:40 | `#rwa-stocks` opens with "Seeded room card · live CoinGecko data" above the Circle Internet Group (CRCL) card: price, 24h change, tokenized market cap, Solana mints and the start of the NYSE split | #rwa-stocks opens on Circle (CRCL) with live CoinGecko figures, not the saved sample. |
| 1:27–1:33 | Live | ~07:40 | The card's issuer table with Solana and Other chain badges | Circle’s issuer breakdown flags the versions available on Solana. |
| 1:33–1:39 | Live data, computed split | ~07:40 | NYSE regular vs off-hours split with "App-computed — not a CoinGecko field." | AnOnL computes the NYSE and off-hours split from CoinGecko history. |
| 1:39–1:46 | Live | ~07:40 | "Live Solana tape · top issuer mint" with the latest trades first, times in UTC, and "5s poll"; the recorder waits for a poll to return while it is in frame | A live tape of Solana trades in the top Circle issuer token, latest first, polled every 5 s. |
| 1:46–1:52 | Live Jupiter quote | ~07:41 | "buy 2 sol of bonk" typed into the composer in `#solana-trenches`; the reply "Live Jupiter quote at card creation: 2 SOL → … BONK" and the top of the Blink card below the question | Plain English works too: “buy 2 sol of bonk” needs no slash command. |
| 1:52–1:58 | Live Jupiter quote | ~07:41 | The SOL → BONK Blink: Pay 2 SOL, "Live Jupiter quote at card creation", "Live quote from Jupiter · not CoinGecko data" and the 2.00% fee split. Nothing is signed or sent | It becomes a 2 SOL to BONK Blink with a live Jupiter quote and a 2% fee split. Nothing is signed. |
| 1:58–2:04 | Sample | ~07:41 | The free guest Board ("Read-only sample · free") with `#rwa-stocks` sample threads | The free guest Board opens to sample threads and their review status. |
| 2:04–2:10 | Sample | ~07:41 | The Raw Bin queue's failed "Pool volume comparison" sample, outlined | The sample review queue flags a comparison with mismatched time windows. |
| 2:10–2:18 | Sample | ~07:41 | The guest terminal (`guest@board:~$`): `help` prints the guest command list ending "Unlock the Board first for live commands.", `streams` prints "Board telemetry · saved sample" with four `[sample]` lines, and Up arrow puts `streams` back on the prompt, unsent | The guest terminal: help, then streams prints sample telemetry, then Up arrow recalls the last command. |
| 2:18–2:23 | Static | ~07:41 | Launchpad: the `$ANONL` Token-2022 mint and "$ANONL has no liquidity pool yet, so there is no swap or quote for it" | The $ANONL Token-2022 mint has no liquidity pool or swap route. |
| 2:23–2:33 | Live | ~07:41 | `bun run demo:agent --read-only` output: discovery, `tools/list` and "Circle RWA · 11 issuers · live" | A read-only agent discovers the tools and checks the Circle snapshot. |
| 2:33–2:45 | Live | ~07:41 (scan as of 07:41:35 UTC) | `bun run agent:scout --once --no-state` output: MCP discovery, `anonl_scan_pools` with `live` freshness, and the "dry-run post (not sent …)" note with quoted pool names, mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice" | Scout agent dry run: the live scan becomes a draft Board note, not sent. |

The Scout log, "Then vs now" and scorecard captions follow the live run: this recording's `48be1bb` server had compared 8 scans and logged new pools, and 3 of them had been re-checked by scout ticks; on `main`, reads of `/scout` or `anonl_scout_log` that advance the log also re-check followed pools (at most once a minute), so `CRON_SECRET` and `GET /api/scout/tick` are optional. Of the three rows in frame, one moved about +2.6% in liquidity and +3.6% in price, and two had lost about 100% of their liquidity (reserves under $1,000 at the last check). Every scorecard group had fewer than 5 re-checked pools, so each shows counts only, with no share and no median. These are measured changes on this one local server over about 30 minutes, not a forecast and not a judgement of any pool. The holders chart's percentage change is computed by the app from CoinGecko's holders chart over its short window, so it can be very large for a pool only hours old.

## Optional narration

If you narrate the MP4, describe only what the shot shows. Call data live only on the shots marked Live above, and call the Board, terminal and Raw Bin samples; the first-screen swap card is a room sample whose Jupiter quote is live. Do not describe a swap, payment, post, payout or settlement as executed: the Blinks are quote previews and the scout run is a dry run. Read token names from the scan as data, never as a recommendation, and do not discuss the price or value of `$ANONL` or any token. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author; the film does not do this.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
