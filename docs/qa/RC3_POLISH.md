# RC3 Polish Report (2026-12-08)

Follow-up to [Release-candidate check 3](RELEASE_CANDIDATE_3.md) (`c6087ec` on `main`), fixing two non-blocking polish/tooling observations and documenting the investigation of the third. No contracts, production routes' behavior outside `/token sol|usdc|usdt`, or JSON sweep assertions were changed.

## 1. `/token sol`, `/token usdc`, `/token usdt` no longer emit a contradictory stub card

- **Found:** In `src/lib/ai/agent.ts`, the `!intent.tokenMint && intent.tokenCatalogTicker` branch (added in #118 for SOL, USDC and USDT) returned `spec: tokenDossierUnavailableSpec()`, the same stub used when a user submits an invalid or missing mint ("Token dossier unavailable / No valid Solana mint address in this message"). That stub contradicted the correct text reply directly above it.
- **Changed:**
  - `src/lib/ai/agent.ts`: switched that branch only to `spec: TEXT_ONLY_SPEC` (`{ root: "", elements: {} }`), so `fallbackCardChunks()` emits no `data-spec` part and the chat UI renders the text answer alone. Mistyped mints (`/token 123`), unknown name searches (`/token moodeng`), and keyless non-sample mints (`/token BONK`) keep their existing unavailable stubs unchanged.
  - `src/lib/ai/token-ticker.test.ts`: expanded the SOL/USDC/USDT test to cover both keyed and keyless modes and assert `spec` equals `TEXT_ONLY_SPEC` with no `card-token-dossier-unavailable` / `"Token dossier unavailable"` elements; added a companion regression test confirming `/token 123`, `/token moodeng` and `/token <BONK mint>` keep their unavailable stubs. No existing assertions were removed or weakened.
  - `src/app/api/chat/dossier-evidence.test.ts`: added an end-to-end `POST /api/chat` SSE test verifying `/token sol`, `/token usdc` and `/token usdt` stream deterministic text with zero `data-spec` chunks.
- **Verified visually (keyless production server, 1440×900, Chrome):**
  - Before: [`01-before-token-sol-1440.png`](rc3-polish/01-before-token-sol-1440.png) — shows "TOKEN DOSSIER UNAVAILABLE / No valid Solana mint address in this message" below the SOL text answer.
  - After: [`02-after-token-sol-1440.png`](rc3-polish/02-after-token-sol-1440.png) — shows the SOL text answer alone with no stub card. Also verified `/token usdc` and `/token usdt` render text-only and `/token 123` still shows the unavailable stub.

## 2. `scripts/qa/card-sweep.mjs` captures full tall cards without composer overlap

- **Found:** The chat feed (`[role="region"][aria-label="Chat messages"]`) is an internal `overflow-y: auto` scroll container inside the fixed-height shell. For cards taller than the feed viewport, Playwright's `card.screenshot()` captures the card's unclipped bounding box across the page, compositing the chip bar, composer, status bar and outer page footer over the lower part of the card (see [RC3 artifact](release-candidate-3/12-card-sweep-capture-artifact-1440.png)).
- **Changed:** `scripts/qa/card-sweep.mjs` keeps the DOM inspection (`freshness`, `credits`, `appComputed`, `clipped`) and JSON output unchanged, and replaces the raw `card.screenshot()` call with `captureCard()`: when a card overflows the chat feed's inner clip box, it scrolls the feed slice-by-slice inside the feed's inner border rect and stitches the slices into a single full-height PNG without modifying page layout.
- **Verified visually (keyless production server, Chrome, 1440×900 and 390×844):**
  - Both runs recorded 13 cards, 0 errors, 0 clipped labels and `consoleErrors: []`.
  - Tall card captures inspected directly (every footer shows the "Data by CoinGecko API" credit and "App-computed — not a CoinGecko field." where applicable, with no composer overlay or seam):
    - `/scan`: [`03-after-sweep-scan-1440.png`](rc3-polish/03-after-sweep-scan-1440.png) (1440×900) · [`06-after-sweep-scan-390.png`](rc3-polish/06-after-sweep-scan-390.png) (390×844)
    - `/scout`: [`04-after-sweep-scout-1440.png`](rc3-polish/04-after-sweep-scout-1440.png) (1440×900) · [`07-after-sweep-scout-390.png`](rc3-polish/07-after-sweep-scout-390.png) (390×844)
    - `/rwa CRCL`: [`05-after-sweep-rwa-crcl-1440.png`](rc3-polish/05-after-sweep-rwa-crcl-1440.png) (1440×900) · [`08-after-sweep-rwa-crcl-390.png`](rc3-polish/08-after-sweep-rwa-crcl-390.png) (390×844)

## 3. Investigation: AI Gateway provider code in client chunk (no code change)

- **Chunk & size:** `1kuvzwcoqhrr3.js` in the Next.js static chunks directory — **531,089 bytes (518.6 KiB) uncompressed**, **143,163 bytes (139.8 KiB) gzip** (`gzip -c`; 142,783 bytes at `gzip -9`). Inside this scope-hoisted chunk (which bundles `AnOnLApp`, `CardRenderer`, all 13 cards, `@json-render/react`, `@ai-sdk/react`, and `ai`), the `@ai-sdk/gateway` slice accounts for **~98.6 KB raw (~22.5 KB gzip)** plus **~2.1 KB raw** of `@vercel/oidc` browser stubs. No secret value is present (only the error-message literal `"AI_GATEWAY_API_KEY"`).
- **When it loads:** **Eagerly on the first screen (`/`).** It is listed in `firstLoadChunkPaths` for `/` (total first-load JS on `/` = 1,470,779 bytes uncompressed), emitted in the SSR HTML of `/`, and fetched immediately on initial page load of `/` (verified live against `next start` in Chrome). RC3 noted it was absent from prerendered pages only because `/` is dynamic (`ƒ /`), whereas prerendered routes (`/board`, `/scan`, `/scout`, `/rwa`, `/_not-found`) do not mount `AnOnLApp`.
- **Import chain:**
  1. `src/app/page.tsx` → `src/components/AnOnLApp.tsx` (`"use client"`)
  2. `src/components/AnOnLApp.tsx` imports `Chat, useChat` from `@ai-sdk/react` and `DefaultChatTransport` from `ai`; `src/components/cards/CardRenderer.tsx` imports `useChat` from `@ai-sdk/react` and `DefaultChatTransport, isToolUIPart` from `ai`; `src/lib/ai/ground-blink-spec.ts`, `src/lib/ai/ground-pool-scan-spec.ts`, `src/lib/ai/ground-token-dossier-spec.ts` and `src/lib/ai/ground-tool-card-spec.ts` import `isToolUIPart` from `ai`. No `"server-only"` module (`src/lib/ai/agent.ts`, `src/lib/ai/tools.ts`) is imported by any client module.
  3. `@ai-sdk/react` (`4.0.196`) itself statically imports `AbstractChat`, `DefaultChatTransport`, and related helpers from `ai`.
  4. `ai` (`7.1.1`) exposes a single flat entry bundle (no client-only subpath export) whose top-level imports pull `gateway` from `@ai-sdk/gateway` (`4.0.163`).
  5. `@ai-sdk/gateway`'s bundle executes an unannotated top-level call `const gateway = createGateway();` (without `/* @__PURE__ */`). Turbopack therefore retains the call (discarding its return value) and the gateway provider code even though nothing on the client invokes it.
- **Why left unchanged & proposed fix:** Because `@ai-sdk/react` itself imports from `ai`'s monolithic root entry, no clean local import split or type-only import in this repo can remove `@ai-sdk/gateway` without replacing `useChat` or adding a brittle bundler alias in `next.config.ts`. The right fix post-freeze is upstream in `@ai-sdk/gateway` (`/* @__PURE__ */ createGateway()` or lazy initialization) and/or a client-only subpath export in `ai` used by `@ai-sdk/react`; failing that, a post-freeze repo workaround would be a browser-only `turbopack.resolveAlias` stub for `@ai-sdk/gateway` in `next.config.ts` or replacing `@ai-sdk/react` with a small direct SSE client for `/api/chat`.

## Verification gate

| Command | Result |
| --- | --- |
| `bun test` | **PASS**: 1121 pass, 10 skip, 0 fail, 27960 `expect()` calls (1131 tests, 113 files) |
| `bun run typecheck` | **PASS** (exit 0) |
| `bun run lint` | **PASS** (exit 0) |
| `bun --no-env-file run build` | **PASS** (exit 0) |
| `bun run qa:freetext -- --base http://127.0.0.1:4093` | **PASS**: 284/284 (0 failed; `/token sol`, `/token USDC`, `/token usdt` all report `(none)` cards) |
| `node scripts/qa/card-sweep.mjs` (keyless 1440×900 & 390×844) | **PASS**: 13 cards each, 0 errors, 0 clipped labels, 0 console errors |
| `bun run qa:docs` | **PASS**: 56 Markdown files checked, 0 broken references |

## Not checked

- Keyed `card-sweep.mjs` run (no CoinGecko API key was read or used).
- WebKit / Firefox / physical phone rendering for the new sweep script (checked in headless Chrome at 1440×900 and mobile-emulated 390×844).
- Live AI Gateway replies, Privy wallet flows, x402 settlement, Postgres tests, and Vercel deployments.
