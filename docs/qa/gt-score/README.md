**These are renders of the real card code against a mocked CoinGecko client: a test fixture, not live data. The pools shown (FIXA, FIXB, STEADY, NOGT, FAILD / SOL) do not exist, and the cards' LIVE badge only reflects that the mocked scan was marked live.**

They show GT Score states that live data did not produce during our checks, so the layout could be checked in a real browser.

**Revision.** The card and scanner code is the code in commit `741144e` (PR #72, branch `run16-gt-wording-fee-key`). The images were taken on 2026-12-05 from a temporary dev page, which was never committed and returned `notFound()` outside development. That page fed a mocked CoinGecko client to the real `scanSolanaLongTailPools`, `buildPoolScanCardProps` and `advanceScoutFeed`, then rendered the real `PoolScanCard` and `ScoutLogCard`. The dev server was keyless, so it made no CoinGecko calls.

**Mocked scenario.**
- **First scan (baseline):** FIXA (GT 81.4) and FIXB (GT 78.7).
- **Second scan adds three pools:**
  - STEADY, with GT 58.17, which is below the 75 that `good_gt_score` asks for.
  - NOGT, whose token info has no `gt_score`.
  - FAILD, whose token info call throws.

| Image | What it shows |
| --- | --- |
| `scan-card-1280.png` | /scan card at 1280 px, top: FIXA and FIXB with Token GT Score 81.4 and 78.7, and the start of the STEADY row. |
| `scan-card-1280-lower.png` | /scan card at 1280 px, lower part: <br>• STEADY: "58.2 < 75" and the below-floor note. <br>• NOGT: "Not returned" and its note. <br>• FAILD: "Info unavailable" and the "Token info unavailable" note. <br>• The card note, the GT footer, "Data by CoinGecko API" and "App-computed — not a CoinGecko field." |
| `scan-card-390.png` | The same card at 390 px (mobile, scale 3), top: FIXA, FIXB, and STEADY with its below-floor note. |
| `scan-card-390-lower.png` | The same card at 390 px, lower part: NOGT and FAILD rows, the card note and the footers. |
| `scout-card-1280.png` | Scout log at 1280 px after the second scan: no findings, and STEADY, NOGT and FAILD as watched rows marked unconfirmed. |
| `scout-card-390.png` | The same Scout log at 390 px. |

The Scout log's "Last live scan 58 min ago" banner comes from the fixture's fixed scan times.
