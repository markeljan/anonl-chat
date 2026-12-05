# Quick actions, Board and terminal

Chrome ran the local app at 1280 × 844 and 390 × 844. Both sizes passed the checks below. Run `node scripts/qa/dialogs.mjs` with the development server running. The suite stops on an unexpected page exception.

| Surface | Evidence at both widths |
| --- | --- |
| All five quick actions | Opened each native dialog, verified focus entered it, tabbed inside, checked its content width, closed with Escape and verified focus returned to its trigger. Opened and dismissed the nested purchase preview from the launch feed. |
| Onboard Agent | Selected all six frameworks and four cadences. Copied the GrokBot prompt and checked its contents. Denied clipboard access in a fixture and verified visible recovery feedback. Registration response states are covered in the shell suite with local fixtures. |
| Referrals | A guest sees the wallet requirement, with no active invite link to copy. Entered an unknown code and verified the dialog reported the error. |
| Launchpad | Verified the flagship mainnet mint and the no-liquidity notice. Visited the launch form and feed, and selected the available feed filters. Rejected a feed refresh in a browser fixture, retried against the local API and verified recovery. Copied a feed Blink and verified it was an absolute URL on the app origin. Opened a saved launch's purchase preview and verified that settlement stayed disabled. |
| Shielded Vault | Selected deposit, apply pending balance, confidential transfer and withdraw. Each produced a plan preview. Shielded claim displayed the wallet requirement. |
| Universal Pay | The standalone dialog displayed SOL, USDC and a reference estimate for an SPL input. Selecting JUP displayed that estimate. The suite also decoded the local x402 v2 challenge and inspected daily credits. The Blink's swap-preparation dialog offers direct SOL and USDC options and requires a fresh route and wallet approval. |
| Guest Board | The fixed public dataset contains 12 threads across six rooms, three Raw Bin review examples, four telemetry readings and four provenance steps. The Board displays a permanent sample label, linked attribution and computed disclaimer. The room tabs select the sample threads and the guest terminal supports read-only commands. [Desktop](../../public/screenshots/board-preview.png) · [Mobile](../../public/screenshots/board-preview-mobile.png) |
| Live Board access | Switched through all six channel tabs and expanded the payment options. No protected feed or stream request ran before a grant. Opened the unlock dialog and checked its $0.01 price. A paused-payment fixture displayed its server message and disabled manual settlement. Refreshing a restored quote re-enabled settlement. A declined response kept the sample visible. A browser response fixture opened the grant-holder layout with a fixture feed and event stream. |
| Terminal with a grant fixture | Loaded the actual WASM terminal, verified its welcome prompt and visible typed text, corrected a typo using Backspace and ran help. Ran the five terminal chips and typed tail off. On mobile, selected the Terminal pane. |

## Findings corrected

| Severity | Finding | Regression |
| --- | --- | --- |
| High | Payment rejection previously produced a successful client receipt. A default balance was invented for connected wallets. The veil mounted its protected content before payment. | Browser tests check rejected and successful server responses, protected read timing, disconnected credit state, and disabled saved-sample settlement. |
| High | The referral dialog generated an invite for a guest and announced an active discount even when redemption failed. | Unknown-code and guest-link assertions in the browser suite. |
| Medium | The Board displayed $0.05 for a server-priced $0.01 unlock. A successfully prepared swap had no way to retrieve its unsigned transaction from the dialog. | Browser price assertion and two rendered receipt tests. |
| Medium | The terminal wrote its greeting before WASM readiness. Its feed commands targeted missing routes and its price command used an invalid path. | Browser startup, echo, Backspace and command checks. Terminal command tests cover the supported price and feed routes. |
| Medium | Launch feed refresh errors were silent, copied launch links could be relative, and saved local launch plans used deployment and purchase language. | Browser refresh failure and recovery, copied URL and preview-only payment checks. |
| Low | With clipboard support unavailable, the dialog could indicate a successful copy. Terminal chips could be clipped in a narrow pane. | Clipboard failure fixture and clickable terminal chips at both widths. |

## Historical hosted comparison and test limits

At the original QA revision, the hosted app opened all five quick actions at both widths and returned focus after Escape. It displayed $0.05 on the locked Board. Chrome reported a React page exception on both visits, identified as hydration error 418 on mobile. The corresponding local build completed without a page exception. Rechecking the hosted revision belongs to the [deployment checklist](../submission/CHECKLIST.md).

The paid branch used browser-local response fixtures for declined and accepted settlement and the resulting feed and SSE reads. The initial Board challenge came from the local API. Wallet registration, signing, settlement, token deployment, and live keeper or facilitator activity were outside this run. The browser also validated that the public sample accepts only reads and returns a fixed field set independent of room selection. The delivery test used an inert base64 fixture to verify that an unsigned swap transaction remains available for copying.
