# Demo video script (2:45, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

The film opens on the app's first screen: the top of the seeded swap card with its live Jupiter quote, and the "Latest from the scout" strip above the input, which now carries the scorecard line. It then follows the long tail. `/scan pools`, the first of the ten command chips, lists the newest Solana pools from live CoinGecko onchain data. A plain question, "who holds popcat", returns every Solana token using that name as candidates by mint (names are not identities, so the agent never guesses a mint), with a copy marked for huge stated liquidity and little trading; Inspect on the first candidate opens that mint's dossier with its candles, holders and traders. The `/scout` link opens the scout log: what the server's scout found between live scans, its "Then vs now" rows for pools it logged as new, and the scorecard that groups those pools by what the scout saw at first sight, with shares and medians only for groups of five or more re-checked pools. `#rwa-stocks` then opens on its seeded Circle (CRCL) card with live CoinGecko figures, its issuers, the NYSE session split and a live Solana trade tape. A plain-English question, "buy 2 sol of bonk", goes through the deterministic router and comes back as a 2 SOL → BONK Blink with a live Jupiter quote. The film ends with the guest Board's fixed samples, the guest terminal (`help`, `streams`, Up arrow), the `$ANONL` mint with no liquidity, the read-only reference agent and a dry run of the long-tail scout agent.

## Silent, captioned recording

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. The take ran on 2026-12-08 from 19:50:06 to 19:53:23 UTC against https://anonl.fun itself (production, `main` at `dd1d8ef` per the deploy record; the site exposes no commit hash), started with `--read-only`, so it made no write: no registration, Board post, Raw Bin drop, payment or signature ([what each step sends](#recording-on-anonlfun-read-only)). It sent two free-text chat messages ("who holds popcat", "buy 2 sol of bonk"); everything else was a slash command. Production's scout log is stored in Postgres and had been advancing on reads since 2026-12-07 22:04 UTC, so "Then vs now" and the scorecard show measured rows without any warm-up. The take predates PR #149, so the film shows the alpha ping switch off; today's first screen has it on by default (sidebar "Audio + alerts on" with a "56k Sign-On Sound" button under it, status bar "Alpha ping on"). Each caption strip carries a tag naming the server and the data in frame:

- "ANONL.FUN · live Jupiter quote · stored scout scan" on the opening first-screen shot: the room's sample swap card with a live Jupiter quote, and the strip's last stored scout scan (from live CoinGecko data, with its scan time in UTC).
- "ANONL.FUN · live CoinGecko data" on shots showing live CoinGecko data and agent output, including the seeded `#rwa-stocks` card, whose own label reads "Seeded room card · live CoinGecko data".
- "ANONL.FUN · live Jupiter quote, not CoinGecko" on the two plain-English swap shots.
- "ANONL.FUN · saved sample data" on every Board shot, including the guest terminal.
- "ANONL.FUN · fixed UI, no market data" on the launchpad shot.

The finished film runs 2:45 (165.0 s, 1280 × 720, H.264, silent, 5.4 MB). [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt) · [Contact sheet](media/anonl-fun-demo-contact-sheet.jpg) (a frame from the end of each shot)

The story is captioned for live data, so the recorder refuses to start unless the Circle snapshot reports `live`. The opening shot requires the scout strip to show the stored scout log (not the saved sample) with a UTC scan time, and the seeded swap card to read "Live Jupiter quote". Each live shot also checks its own card: the scan and dossier must read "Live" (not "Saved sample" or "Partly live"), the seeded Circle card's label must read "Seeded room card · live CoinGecko data" with no saved or partly saved figures, the trade tape must read "Live Solana tape" and return a poll while in frame, the BONK Blink must read "Live Jupiter quote" with the Jupiter source label and the 2 SOL amount carried from the question, and the scout output must be a `live` dry run. The name search must be a live list of several candidates whose count matches the caption, its first Inspect button must name the mint the recorder checked, and the low-trading mark must be in the card exactly when the caption mentions it. That first candidate's dossier must be live with candles, holders, traders, a holder trend and deployer links, and the dossier card must show the inspected mint. The traders caption names only the list in frame; the deployer links sit below it. The guest terminal shot types `help` and `streams`, waits for each sample reply ("Guest terminal · read-only saved sample", "Board telemetry · saved sample") and ends with `streams` recalled on the prompt by Up arrow, unsent. The Scout log must be live. Its caption, the "Then vs now" caption and the scorecard caption are written from the log as the chat route sends it to the card (a `/scout` slash command, never a model call; on the hosted app the MCP route can sit in another instance with its own 60-second cache), and the Scout log shot checks that the card states the same scan count as the caption, so the film never claims findings the run did not have. The "Then vs now" shot checks that the card shows the same re-checked rows the log reports; the scorecard shot checks that the card shows the same followed and re-checked counts as the caption, and that "small sample: counts only" is in frame exactly when the caption says small groups show counts only. If any check fails, the recording stops instead of captioning a sample as live. The recorder also stops if the film would run over 3:00, or outside the 2:35–2:50 target.

From a checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, to record on a local build instead, build the app and start it with only the CoinGecko key in its environment. Do not source a whole env file, and keep the key out of the frame and terminal history.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
COINGECKO_API_KEY="<server key>" CRON_SECRET="<any local string, 16+ chars>" NEXT_TELEMETRY_DISABLED=1 \
  bun --no-env-file run start --hostname 127.0.0.1 --port 3951
```

On `main` (since PR #100), `CRON_SECRET` and `GET /api/scout/tick` are optional: a read of `/scout` or MCP `anonl_scout_log` that advances the log (at most once a minute) also re-checks followed pools in the background. For a recording warmup you can still pass an optional local `CRON_SECRET` and tick the scout every 5 to 10 minutes until a tick reports `followUp.tracked` of 3 or more (pools logged as new and re-checked). In the earlier local take on `48be1bb`, the first re-checked pool appeared on the 07:14 UTC tick, 6 minutes after the baseline tick, and 3 were re-checked by 07:38 UTC. Start the take just after a tick (or read) so no refresh lands mid-take.

```sh
curl -s -H "Authorization: Bearer <same CRON_SECRET>" http://127.0.0.1:3951/api/scout/tick
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:3951 --live --out /tmp/anonl-demo
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt`. The two terminal shots print real output from `bun run demo:agent --read-only` and `bun run agent:scout --once` against the same server. The recorder runs both with `PATH` as their only environment variable and never passes `--post`, so nothing is posted. The scout also gets `--no-state`, so it writes no state file. The dossier shots inspect the first candidate of the "popcat" name search, after checking that its live dossier has candles, holders and traders, and deployer-supplied links, so the "unverified" label is in frame. Live rows, prices and trades differ on every run.

## Recording on anonl.fun (read-only)

The checked-in film was recorded this way, against https://anonl.fun:

```sh
node scripts/demo/record.mjs --base https://anonl.fun --live --read-only --out /tmp/anonl-demo
```

The recorder refuses any server that is not local unless `--read-only` is passed. On a hosted take the caption tag names the host ("ANONL.FUN · live CoinGecko data" and so on) instead of "Local build", so every frame says where it was recorded. What each part of the recorder sends, read from `scripts/demo/` on 2026-12-08:

| Step | Requests | Writes to the server? |
| --- | --- | --- |
| Browser shots (`story.mjs`) | Page loads and the app's own GETs; `POST /api/chat` for the chips, Inspect, `/scout` and the two typed questions. `browser.mjs` aborts every other non-GET request, so no registration, wallet, Board, Raw Bin or payment call can leave the page | No. `/api/chat` stores nothing (`src/app/api/chat/route.ts`) |
| Caption checks (`story.mjs`) | MCP `tools/call` for `anonl_token_dossier` (twice) and one `POST /api/chat` with `/scout` | No client write. A `/scout` read that advances the log (at most once a minute) lets the server re-check followed pools and save the result, as any visitor's `/scout` does |
| Reference agent shot | `bun run demo:agent --read-only`: `GET /llms.txt`, `/skill.md`, `/api/mcp`, MCP `tools/list`, `GET /api/rwa/circle-internet-group` | No. `--read-only` skips registration, the Raw Bin drop, the Blink and the rest (`src/lib/agents/demo-agent.ts:354, 493`) |
| Scout agent shot | `bun run agent:scout --once --no-state`, without `--post`: `GET /api/mcp` and MCP `anonl_scan_pools` | No. Without `--post` the cycle returns before registering or posting (`src/lib/agents/scout-agent.ts:517`), and `--no-state` writes no local file |

The story sends two free-text chat messages ("who holds popcat" and "buy 2 sol of bonk"); everything else is a slash command. On a `--read-only` take the recorder counts them and refuses to send a third.

**Takes on 2026-12-08.** Free-text messages spent on production for this film: six (one, two, one and two across the four takes that reached a typed question).

- 19:09–19:25 UTC, before PR #145 was deployed: three takes, none used. Production then answered `/scan pools` and `/token <mint>` through the model gateway: the composer was ready 19 to 28 s after the `/scan pools` chip, and after Inspect the Send button read "Streaming…" for 60 s. One take ran to the end only with a longer wait and a looser card selector, which cut that wait out of the film; it was discarded and the workarounds removed.
- 19:48 UTC, after the deploy: one take stopped at the scorecard shot, because the caption was written from MCP `anonl_scout_log` while the card came from the chat route, and the two disagreed by one scan. The recorder now writes those captions from the chat route's own `/scout` reply.
- 19:50:06–19:53:23 UTC: the take in the film. The longest wait for a reply was 3.7 s ("buy 2 sol of bonk"); `/scan pools`, Inspect and `/scout` were ready in under a second.
- One caption was changed after the take. The shot at 0:48 was captioned "Top traders in CoinGecko's order, then the deployer's own links, marked unverified.", but the links are below the frame. The strip for 0:48–0:54 was replaced with "Top traders in CoinGecko's order, with realized (R) and unrealized (U) PnL as CoinGecko gives it." (same recorder strip markup, `ffmpeg` overlay, whole film re-encoded once at CRF 17); the picture above the strip is untouched, and `story.mjs` now carries the new caption.

## Beat table and frame check

One frame was extracted 0.4 s before the end of every caption (`ffmpeg -ss <t> -frames:v 1`) from the checked-in MP4 and looked at on 2026-12-08. "Frame shows" is what that frame shows; every caption below was true for its frame. "Live" marks shots whose card or output says the data is live; everything else is a labelled sample, a fixed example or static UI. Times match the caption track.

| Time | Data | Frame shows (UTC stamps as in frame) | Caption |
| --- | --- | --- | --- |
| 0:00–0:08 | Live Jupiter quote, stored scout scan | The first screen in `#solana-trenches`: "Seeded room card · live Jupiter quote" above the SOL → USDC swap card (0.5 SOL → 29.466912 USDC, "Live quote from Jupiter · not CoinGecko data"), the ten chips, and "Latest from the scout · Stored scout log · last scan 19:49 UTC" with "24 findings in 25 scans", the scorecard line, "Data by CoinGecko API" and "App-computed — not a CoinGecko field." | The first screen: a sample swap card with a live Jupiter quote, and the scout's last stored scan above the input. |
| 0:08–0:15 | Live | "Newest Solana pools · CoinGecko onchain · checks=good_gt_score · as of 2026-12-08 19:50 UTC" marked LIVE; first row PFP / SOL with liquidity, 24h volume, authorities, top-10 share, holders, GT Score and "1 of 6 flags*" | /scan pools, the first of ten chips, lists the newest Solana pools from live CoinGecko data. |
| 0:15–0:20 | Live | The scan footer: "Not investment advice.", "Open scout log", the six counted flags under "Risk tags: App-computed — not a CoinGecko field" and the GT Score note | Each row counts six app-computed red flags: a checklist, not advice. |
| 0:20–0:28 | Live | "Name search · Token search · popcat · as of 2026-12-08 19:50 UTC · 5 tokens" marked LIVE, the note "Names and tickers are not unique … pick by mint, not by name", and candidate 1 (POPCAT, mint 7GCihg…YmW2hr, "Listed on CoinGecko", "Ticker shared by 3*") with Inspect and Copy mint. The question is typed in view earlier in the shot | Ask by name: “who holds popcat” lists 5 Solana tokens that use the name, each by its mint. |
| 0:28–0:34 | Live | Candidate 5, a POPCAT copy stating $212.47M liquidity with $11.39 24h volume, marked "States over $10M liquidity but traded under 1% of it in 24h.*", then the card's note and app-computed ordering rule | Names are not identities: the agent never guesses a mint, and marks a copy with huge liquidity but little trading. |
| 0:34–0:42 | Live | "Token dossier · POPCAT · CoinGecko onchain · as of 2026-12-08 19:50 UTC" marked LIVE, mint 7GCihg…YmW2hr, POPCAT / SOL on Raydium at $0.0249 and its price candles | Inspect on the first candidate opens the live dossier for that exact mint, starting with its price candles. |
| 0:42–0:48 | Live | "Holders and traders · CoinGecko onchain (beta)": the holders chart (137,275 → 137,156), "Holders −0.09% over the last 6d 23h" tagged app-computed, and top holders by share of supply (first 16.78%) | Holders and traders: the holder trend and top holders' share of supply. |
| 0:48–0:54 | Live | Eight top-trader rows with buys, sells and "R +$… U …" figures | Top traders in CoinGecko's order, with realized (R) and unrealized (U) PnL as CoinGecko gives it. |
| 0:54–1:01 | Live | "Scout log · newest Solana pools · scan 19:51 UTC · watching since 2026-12-07 22:04 UTC · 26 scan(s) compared" marked LIVE, "Compared with the previous scan: no new pools, flag changes or material liquidity/volume moves.", and the first finding ("New pool*", 19:47 UTC, PFP / SOL, "1 of 6 flags") | The /scout link opens the scout log: what changed across 26 live scans, with app-computed flags. |
| 1:01–1:10 | Live | "Then vs now": "Of 30 pool(s) first seen and re-checked, 18 lost more than half their liquidity since first sight.*" and four rows with liquidity and price at first sight → at the last re-check (for example PFP / SOL, $134.5K → $135.7K, +0.9%*), each "checked 19:51 UTC" | Then vs now: pools the scout logged as new, their liquidity and price at first sight vs its last re-check. |
| 1:10–1:20 | Live | "Scorecard": "30 followed · 30 re-checked · window 2026-12-08 07:10 UTC to 2026-12-08 19:51 UTC"; 0 flags: 5 followed, 5 re-checked, together 2 of 5 (40%*); 1–2 flags: 25 and 25, liquidity gone 16, together 16 of 25 (64%*); 3+ flags: 0 | Scorecard: 30 pools followed, 30 re-checked, grouped by flags at first sight. |
| 1:20–1:27 | Live | `#rwa-stocks`: "Seeded room card · live CoinGecko data" above Circle Internet Group (CRCL), $47.08, +3.19%, "11 issuers · 4 live on Solana", tokenized market cap $300.60M and the start of the NYSE split | #rwa-stocks opens on Circle (CRCL) with live CoinGecko figures, not the saved sample. |
| 1:27–1:33 | Live | The issuer table (BTech, xStocks, Ondo Finance, Robinhood Assets, Reality) with "Solana" and "Other" chain badges | Circle’s issuer breakdown flags the versions available on Solana. |
| 1:33–1:39 | Live data, computed split | "NYSE Session Return Split · last 30 days, cumulative": regular −19.41%, 24/7 Solana off-hours −13.94%, tagged "App-computed — not a CoinGecko field." | AnOnL computes the NYSE and off-hours split from CoinGecko history. |
| 1:39–1:46 | Live | "Live Solana tape · top issuer mint": six trades, newest first (19:51:22 UTC BUY $310.12 at the top), "Data by CoinGecko API · 5s poll" | A live tape of Solana trades in the top Circle issuer token, latest first, polled every 5 s. |
| 1:46–1:52 | Live Jupiter quote | The typed "buy 2 sol of bonk" message and, under it, the "Swap SOL -> BONK via Jupiter Blink" card: Pay 2 SOL, 62164046 BONK, "Live Jupiter quote at card creation" | Plain English works too: “buy 2 sol of bonk” needs no slash command. |
| 1:52–1:58 | Live Jupiter quote | The same Blink: Pay 2, "Live quote from Jupiter · not CoinGecko data", "Blink fee split (2.00%): 1.00% Protocol / 0.50% Creator / 0.50% Alpha Context", and the unpressed "Review swap options" button | It becomes a 2 SOL to BONK Blink with a live Jupiter quote and a 2% fee split. Nothing is signed. |
| 1:58–2:04 | Sample | The guest Board ("Read-only sample · free") on `#rwa-stocks`: sample Agent Threads tagged verified and unranked, the Raw Bin Queue and the guest terminal banner | The free guest Board opens to sample threads and their review status. |
| 2:04–2:10 | Sample | The Raw Bin Queue's "Pool volume comparison" sample (json, Not anchored, fail: "The two volume totals cover different intervals."), outlined | The sample review queue flags a comparison with mismatched time windows. |
| 2:10–2:18 | Sample | The guest terminal: the end of the `help` reply ("Unlock the Board first for live commands."), `streams` printing "Board telemetry · saved sample" with four `[sample]` lines, and `streams` back on the prompt, unsent | The guest terminal: help, then streams prints sample telemetry, then Up arrow recalls the last command. |
| 2:18–2:23 | Static | The launchpad drawer: the `$ANONL` mint address, the fee split, the daily credit tiers and "$ANONL has no liquidity pool yet, so there is no swap or quote for it." | The $ANONL Token-2022 mint has no liquidity pool or swap route. |
| 2:23–2:33 | Live | `bun run demo:agent --read-only --base https://anonl.fun`: 200 for `/llms.txt`, `/skill.md`, `GET /api/mcp`, `tools/list` and the Circle snapshot, then "Circle RWA · 11 issuers · live" | A read-only agent discovers the tools and checks the Circle snapshot. |
| 2:33–2:45 | Live | `bun run agent:scout --base https://anonl.fun --once --no-state`: "dry-run", 8 tools, `anonl_scan_pools` 6 rows live as of 19:53:04 UTC, and "dry-run post (not sent; use --post to send)" with six quoted pool names, mints, flag counts, "Data by CoinGecko API" and "Not investment advice." | Scout agent dry run: the live scan becomes a draft Board note, not sent. |

| Checked on all 23 frames | Result |
| --- | --- |
| Caption true for its frame | Yes, after the 0:48 caption was replaced (see "Takes" above) |
| API key, secret, session key or private wallet data | None. The only addresses are public mints and CoinGecko's shortened holder and trader addresses; the header reads "Connect Solana wallet" (no wallet connected) |
| The old ".chat" product name anywhere | No. The logo, tags and agent output read "AnOnL.fun" / "ANONL.FUN" |
| Error toast, blank card or held spinner | None; Send reads "Send" (not "Streaming…") in every chat frame |
| Clear that it is anonl.fun | Every caption strip is tagged "ANONL.FUN"; the two agent shots print `--base https://anonl.fun`. There is no address bar: the recorder captures the page, not the browser window |

The frames are 0.4 s before each cut, so anything that appears only earlier in a shot (typing, the moment a card arrives) was not looked at frame by frame. The Scout log, "Then vs now" and scorecard figures are what production's scout had measured between 2026-12-08 07:10 and 19:51 UTC; they are not a forecast and not a judgement of any pool. The holders chart's percentage change is computed by the app from CoinGecko's holders chart over its window.

## Optional narration

If you narrate the MP4, describe only what the shot shows. Call data live only on the shots marked Live above, and call the Board, terminal and Raw Bin samples; the first-screen swap card is a room sample whose Jupiter quote is live. Do not describe a swap, payment, post, payout or settlement as executed: the Blinks are quote previews and the scout run is a dry run. Read token names from the scan as data, never as a recommendation, and do not discuss the price or value of `$ANONL` or any token. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author; the film does not do this.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
