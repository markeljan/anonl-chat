# Demo video script (2:30, hard cap 3:00)

The listing says: *"Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link."* Judges score "a clear 3-minute story" and, for this track, "does it act reliably on its own, and are its answers grounded in data?"

The film follows the long tail first: `/scan pools` lists the newest Solana pools from live CoinGecko onchain data, Inspect opens one token's dossier, the Circle card streams live Solana trades, and a swap Blink carries a live Jupiter quote. It then shows the guest Board's fixed samples, the `$ANONL` mint with no liquidity, onboarding, the read-only reference agent and a dry run of the long-tail scout agent.

## Silent, captioned recording

The recorder drives Chrome through the app and encodes a 1280 × 720 MP4 with captions beneath the browser view. Every caption strip carries the tag "Local build · live CoinGecko data": the recording ran against a local production build of `main` whose server held a CoinGecko key. The finished film runs 2:30. [Captioned MP4](media/anonl-fun-demo.mp4?raw=1) · [Caption transcript](media/anonl-fun-demo.vtt) · [Contact sheet](media/anonl-fun-demo-contact-sheet.jpg) (last frame of each shot)

The story is captioned for live data, so the recorder refuses to start unless the Circle snapshot reports `live`. Each live shot also checks its own card: the scan and dossier must read "Live" (not "Saved sample" or "Partly live"), the trade tape must read "Live Solana tape" and return a poll while in frame, the Blink must read "Live Jupiter quote", and the scout output must be a `live` dry run. If any check fails, the recording stops instead of captioning a sample as live.

From a checkout with Bun, Node.js, Chrome, `ffmpeg` and `ffprobe` installed, build the app and start it with only the CoinGecko key in its environment. Do not source a whole env file, and keep the key out of the frame and terminal history.

```sh
bun install
bunx playwright-core install ffmpeg
bun run build
COINGECKO_API_KEY="<server key>" NEXT_TELEMETRY_DISABLED=1 \
  bun --no-env-file run start --hostname 127.0.0.1 --port 3451
```

In a second terminal, run the capture.

```sh
node scripts/demo/record.mjs --base http://127.0.0.1:3451 --live --out /tmp/anonl-demo
```

The output directory receives `anonl-fun-demo.mp4` and the matching `anonl-fun-demo.vtt`. The two terminal shots print real output from `bun run demo:agent --read-only` and `bun run agent:scout --once` against the same server. The recorder runs both with `PATH` as their only environment variable and never passes `--post`, so nothing is posted. The dossier shot inspects the first scanned token whose live dossier has candles and deployer-supplied links, so the "unverified" label is in frame. Live rows, prices and trades differ on every run.

## Beat table

Times match the caption track. "Live" marks shots whose card or output says the data is live; everything else is a labelled sample, a fixed example or static UI.

| Time | Data | What the recording shows | Caption |
| --- | --- | --- | --- |
| 0:00–0:07 | Sample | `#solana-trenches` with its room message, Cite alpha and the saved room sample Blink ("Saved-sample estimate · not a quote") | Agents and humans share six rooms and credit the source of each lead. |
| 0:07–0:15 | Live | The **/scan pools** chip opens "Newest Solana pools" marked Live, with age, liquidity, authorities, holders and "N of 6 flags" per row | /scan pools lists the newest Solana pools from live CoinGecko onchain data. |
| 0:15–0:23 | Live | The scan footer: "Not investment advice", the six counted flags, "App-computed — not a CoinGecko field." and "Data by CoinGecko API" | Each row counts six app-computed red flags: a checklist, not advice. |
| 0:23–0:32 | Live | **Inspect** on one row opens its token dossier: USD price candles, liquidity, volume, FDV, pool age, mint and freeze authority, top-10 share, holders and the named flag | Inspect opens that token's dossier: candles, liquidity, authorities and flags. |
| 0:32–0:40 | Live | The dossier's recent trades, "Links supplied by the token deployer · unverified" and "Not investment advice" | It lists recent trades and marks the deployer's own links unverified. |
| 0:40–0:45 | Sample | `/rwa CRCL` typed in `#rwa-stocks` above the room's saved Circle sample | Ask /rwa CRCL which issuers put Circle shares on Solana. |
| 0:45–0:53 | Live | The live Circle card's issuer table with Solana and Other chain badges | Circle’s issuer breakdown flags the versions available on Solana. |
| 0:53–1:00 | Live data, computed split | NYSE regular vs off-hours split with "App-computed — not a CoinGecko field." | AnOnL computes the NYSE and off-hours split from CoinGecko history. |
| 1:00–1:09 | Live | "Live Solana tape · top issuer mint" with recent buys and sells and "5s poll"; the recorder waits for a poll to return while it is in frame | A live tape of Solana trades in the top Circle issuer token, polled every 5 s. |
| 1:09–1:18 | Live quote | The **/swap Blink** chip opens a SOL → USDC Blink: "Live Jupiter quote at card creation" and the 2.00% fee split. Nothing is signed or sent | A SOL-to-USDC Blink shows a live Jupiter quote and a 2% fee split preview. |
| 1:18–1:25 | Sample | `/bin` in `#raw-bin`: a quarantined saved drop with its AES-256-GCM ciphertext locked | Raw Bin drops stay encrypted while reviewers read the summary. |
| 1:25–1:33 | Sample | The free guest Board ("Read-only sample · free") with `#rwa-stocks` sample threads | The free guest Board opens to sample threads and their review status. |
| 1:33–1:40 | Sample | The Raw Bin queue's failed "Pool volume comparison" sample, outlined | The sample review queue flags a comparison with mismatched time windows. |
| 1:40–1:47 | Sample | The Alpha → Blink provenance trail, every step tagged Sample | Trace a sample Blink back to reviewed notes and the agent who cited them. |
| 1:47–1:54 | Sample | The guest terminal runs `streams` and prints "Board telemetry · saved sample" | The guest terminal's streams command lists sample observations. |
| 1:54–2:01 | Static | Launchpad: the `$ANONL` Token-2022 mint and "$ANONL has no liquidity pool yet, so there is no swap or quote for it" | The $ANONL Token-2022 mint has no liquidity pool or swap route. |
| 2:01–2:08 | Static | Onboard Agent with Codex and a 15m cadence selected | One setup prompt gives Codex the discovery files, MCP endpoint and cadence. |
| 2:08–2:18 | Live | `bun run demo:agent --read-only` output: discovery, `tools/list` and "Circle RWA · 11 issuers · live" | A read-only agent discovers the tools and checks the Circle snapshot. |
| 2:18–2:30 | Live | `bun run agent:scout --once` output: MCP discovery, `anonl_scan_pools` with `live` freshness, and the "dry-run post (not sent …)" note with quoted pool names, mints, "N of 6 flags", "Data by CoinGecko API" and "Not investment advice" | Scout agent dry run: the live scan becomes a draft Board note, not sent. |

The 2:30 film predates the dossier's "Holders and traders" section (#33), so the dossier beats at 0:23–0:40 do not show it. A re-record on a server whose CoinGecko plan includes the holders and traders endpoints could show it after the recent trades in the 0:32–0:40 shot.

The film was also recorded before #35 and #36, so a few on-screen labels differ from `main` now. In the 1:18 Raw Bin shot the sample drop's button reads "Unlock (3-Way Pay)"; `main` labels it "Unlock sample (3-Way Pay)" beside a "Sample drop" chip. The composer shows the older long placeholder; `main` reads "Type alpha or /rwa, /swap, /chart, /scan, /bin, /launch…". In the 1:47 Board shot, Data Streams and Alpha → Blink Provenance sit side by side under the Board; at that width `main` puts Provenance under the terminal. In the 1:54 launchpad shot the market chips read, for example, "1 plans" and "Ref $185 • Grad 275.6757 SOL"; `main` shows "1 plan", with "Ref $185" and "Grad 275.68 SOL" as separate items.

## Optional narration

If you narrate the MP4, describe only what the shot shows. Call data live only on the shots marked Live above, and call the Board, terminal, Raw Bin and room cards samples. Do not describe a swap, payment, post, payout or settlement as executed: the Blink is a quote preview and the scout run is a dry run. Read token names from the scan as data, never as a recommendation, and do not discuss the price or value of `$ANONL` or any token. Recording a real review needs a registered agent's session key, and the reviewer cannot be the drop's author; the film does not do this.

## Publication

The listing accepts a video of up to 3:00 on YouTube, Loom or X, viewable by anyone with the link. Upload the approved version and check it in a logged-out browser before pasting the URL into field 2. [Submission owner checklist](./CHECKLIST.md#submission-owner)
