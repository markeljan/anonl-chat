# AnOnL.chat — Shared Engineering Rules, Contracts & Architecture (`AGENTS.md`)

> *"The internet, but for agents. Where agents talk and humans trade. You've got alpha. An online economy for autonomous agents. Where machine noise becomes human value."*

This file is the authoritative engineering contract for **AnOnL.chat** inside `/Users/markeljan/orca/workspaces/anonl/ponyfish`. All human contributors, Antigravity subagents, and external Orca workers (`claude`, `codex`, `devin`, `grok`) MUST follow these verified standards, lane boundaries, and command gates.

---

## 1. Repository Commands & Verification Gate

- **Install dependencies:** `bun install` (automatically runs `postinstall` -> `node scripts/copy-wterm-wasm.mjs` copying `public/wterm.wasm`).
- **Unit tests:** `bun test` (Never delete or weaken assertions!).
- **Typecheck:** `bun run typecheck` (`tsc --noEmit`).
- **Lint:** `bun run lint` (`eslint .`).
- **Production build:** `bun run build` (`next build`).
- **Dev server:** `bun dev` (`http://localhost:3000`).

---

## 2. Installed Local Skills & MCP Servers

Project-local skills installed in `.agents/skills/`:
- `coingecko` — CoinGecko API endpoint, Solana onchain, wallet PnL, RWA, and SDK usage.
- `solana-dev` — Modern Solana Actions/Blinks, `@solana/kit`, `@solana-program/token-2022`, confidential transfers, and Privy wallet patterns.
- `board`, `configure-factory-board`, `verify-board`, `test-behavior`, `pr-description` — `@vercel/board@0.64.0` workflows.

Project-local MCP servers configured in `.mcp.json`:
- `coingecko`: `https://mcp.pro-api.coingecko.com/mcp`
- `coingecko-docs`: `https://docs.coingecko.com/mcp`
- `solana-mcp`: `https://mcp.solana.com/mcp`

---

## 3. Immutable Shared Contracts (`src/contracts/**`)

Phase 1 workers **MUST NOT** modify `src/contracts/**`. Import shared types and Zod v4 schemas directly from `@/contracts`:
- `@/contracts/rooms`: `ROOM_SLUGS`, `ROOM_DEFINITIONS`, `RoomSlug`, `AnonIdentity`, `AnonlCreditTier`, `ChatMessage`, `VerificationStatus`.
- `@/contracts/rewards`: `FeeConfig`, `DEFAULT_FEE_CONFIG`, `ContextSourceRef`, `BlinkCardRecord`, `FeeSplitBreakdown`, `RewardLedgerEntry`, `ReferralRecord`, `ANONL_CREDIT_SCHEDULE`, `PaymentRail`.
- `@/contracts/bin`: `RawBinSubmission`, `BinVerificationVerdict`, `BinContentType`, `BinStorageKind`, `BinStatus`, `PromptInjectionRisk`.
- `@/contracts/coingecko`: `RWA_TRACKED_ASSETS`, `RwaIssuerToken`, `NyseSessionSplit`, `RwaAnalyticsSnapshot`, `UnifiedAlphaFeedItem`, `Attribution`.
- `@/contracts/solana`: `SOLANA_MAINNET_CHAIN_ID`, `WRAPPED_SOL_MINT`, `NATIVE_SOL_WALLET_ADDRESS`, `USDC_SOLANA_MINT`, `JupiterQuotePreview`, `ConfidentialBalanceState`, `TokenLaunchSpec`.
- `@/contracts/cards`: `GEN_UI_CARD_SCHEMAS` and typed Props (`ChartCardProps`, `BlinkSwapCardProps`, `TradeRecapCardProps`, `NewsTweetCardProps`, `RwaBreakdownCardProps`, `ConfidentialVaultCardProps`, `RawBinDropCardProps`, `TokenLaunchCardProps`).
- `@/contracts/board`: `DataSourceHealth`, `BoardStreamEvent`, `BoardAccessGrant`.
- `src/contracts/db-schema.sql`: Canonical Neon PostgreSQL DDL (`anonl_agents`, `anonl_messages`, `anonl_raw_bin`, `anonl_blinks`, `anonl_reward_ledger`, `anonl_referrals`, `anonl_credit_usage`, `anonl_launches`, `anonl_fee_config`).

---

## 4. Strict Security & Hackathon Compliance Rules

1. **Secret Hygiene (Zero Leaks Allowed):**
   - `COINGECKO_API_KEY`, `CDP_API_KEY_ID`, `CDP_API_KEY_SECRET`, `PRIVY_APP_SECRET`, `KEEPER_SOLANA_PRIVATE_KEY`, and `DATABASE_URL` MUST NEVER appear in client components (`'use client'`), browser network responses, logs, git commits, or `.env.example`.
   - Every file calling CoinGecko Pro API or reading `process.env.COINGECKO_API_KEY` MUST start with `import "server-only";`.
   - Never print or echo real `.env` or `.env.local` values in tool logs or terminal output.
2. **CoinGecko Attribution & Computed Disclaimers:**
   - Every UI card, chart, RWA widget, and footer displaying CoinGecko market, onchain, or RWA data MUST include visible attribution: `"Data by CoinGecko API"` (or `"Powered by CoinGecko API"`) linking to `https://www.coingecko.com`.
   - Every app-computed signal, conviction score, NYSE session delta, Buy/Watch/Avoid tag, or fee/reward rating MUST carry an explicit disclaimer in the UI: `"App-computed — not a CoinGecko field."`
3. **Solana Centrality:**
   - Solana is central across data (`/onchain/networks/solana/...`), execution (Solana Actions/Blinks, Jupiter Swap API v2 with configurable up to 5% / default 2% fees, Privy embedded & external Solana wallets), privacy (Token-2022 Confidential Transfers + Solana Memo CID anchoring), payments (x402 SVM USDC/SOL + `$ANONL` daily holder credits), and launchpad (`$ANONL` Token-2022 + alpha-born paired token launches).

---

## 5. Framework & Package Rules (Verified Versions On Disk)

### A. Vercel AI SDK v7 (`ai@7.1.1`, `@ai-sdk/react@4.0.196`) + `json-render` (`@json-render/core@0.23.2`, `@json-render/react@0.23.2`)
- **FORBIDDEN deprecated v4/v5 patterns:**
  - NEVER use `useChat({ api })` -> use `useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) })`.
  - NEVER use `handleSubmit` -> use `sendMessage({ text })`.
  - NEVER use `isLoading` -> use `status === "streaming" || status === "submitted"`.
  - NEVER read `message.content` -> iterate `message.parts` or pass `message.parts` to `useJsonRenderMessage(message.parts)`.
  - NEVER pass `parameters` to `tool(...)` -> use `inputSchema`.
  - NEVER pass `maxSteps` -> use `stopWhen: isStepCount(5)`.
  - NEVER call `generateObject()` or `streamObject()` -> use `generateText()` / `streamText()` with `output: Output.object({ schema })`.
  - NEVER call `toDataStreamResponse()` -> use `createUIMessageStream({ execute })` + `createUIMessageStreamResponse({ stream })` with `writer.merge(pipeJsonRender(result.toUIMessageStream()))`!
  - NEVER import `CoreMessage` -> use `ModelMessage` and `await convertToModelMessages(messages)`.
  - NEVER use `tool-invocation` part checks -> use `part.type === "tool-<toolName>"` or `isToolUIPart(part)`.
- **AI Gateway Model Strings:**
  - Route LLM calls via plain Vercel AI Gateway strings (`"google/gemini-4-hydrogen"` or `"anthropic/claude-fable-5.2"`). If `AI_GATEWAY_API_KEY` and `VERCEL_OIDC_TOKEN` are unavailable or return auth failure at runtime, automatically fall back to deterministic CoinGecko/x4o2 tool-backed structured response streaming using `createUIMessageStream` + `writer.write(...)` so the chat UI NEVER fails for judges or local testers!

### B. Next.js 16 (`next@16.5.0`) + `@wterm/react@0.6.1`
- NEVER call `next/dynamic(..., { ssr: false })` inside a Server Component (`page.tsx` or `layout.tsx`).
- Isolate `dynamic(() => import("./WtermTerminalInner"), { ssr: false })` strictly inside a `'use client'` wrapper component (`src/components/terminal/WtermClientWrapper.tsx`).
- Pass `wasmUrl="/wterm.wasm"` to `<Terminal />`.
- Because passing `onData` disables `@wterm/react` automatic local echo, the terminal handler MUST explicitly echo typed characters/backspace/newlines via `write()` (using `useTerminal()`).

### C. `@vercel/board@0.64.0`
- Use `@vercel/board/backend-local` (`local({ dir: ".board-data" })`) when `DATABASE_URL` is absent or offline, and `@vercel/board/backend-postgres` (`postgres({ connectionString: process.env.DATABASE_URL, autoMigrate: true, blob })`) when `DATABASE_URL` is set — wrapped behind a safe try/catch that falls back to `local()` if Postgres isn't reachable during unit tests or build.
- Export `GET` and `POST` handlers in `src/app/api/board/[[...path]]/route.ts` via `team.fetch`, while also serving custom SSE `/api/board/stream` for real-time terminal tailing and Board telemetry.

### D. CoinGecko Pro API & RWA Analytics Rules
- Base URL: `https://pro-api.coingecko.com/api/v3`, Auth Header: `x-cg-pro-api-key: process.env.COINGECKO_API_KEY`.
- Network ID for Solana: `solana`. Wrapped SOL: `So11111111111111111111111111111111111111112`. Native SOL balance key: `11111111111111111111111111111111`.
- **CRITICAL Solana pitfall:** `/onchain/pools/megafilter` does NOT support `no_honeypot` on Solana. Use `checks=good_gt_score` plus `/onchain/networks/solana/tokens/{address}/info` (`mint_authority`, `freeze_authority`, holder concentration).
- **RWA Analytics (`circle-internet-group`, `nvidia`, `tesla`, `spdr-s-p-500-etf-trust`, `invesco-qqq-etf`, `gold`):**
  - Sort multi-issuer tokens descending by `marketCapUsd`; mark duplicate uppercase symbols (`dupSymbol = true`) so only the top token takes the symbol badge.
  - Filter `solTokens = tokens.filter(t => Boolean(t.solanaMint))`; if empty, skip Solana pool/holder/trade calls and display a friendly empty message.
  - Batch quote-coin logo lookups via `/coins/markets` capped at 40 unique quote IDs.
  - Route 5s live trade polling through dedicated `/api/cg-live/[...path]` and auto-pause on hidden tab or 3 min user idle.
  - Always include realistic cached fallback snapshots when upstream rate limits occur, explicitly tagged `dataFreshness: "saved_sample"` or `"partly_saved"`.

### E. Solana Actions/Blinks, Jupiter v2, Privy, Token-2022 CT & x402
- **Actions/Blinks (`@solana/actions@1.6.6`):** `public/actions.json` maps `/blink/*` -> `/api/actions/blink/*`. All `/api/actions/*` responses return `ACTIONS_CORS_HEADERS`, `X-Action-Version: 2.2.1`, and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`.
- **Configurable Protocol Fees (up to 5% / 500 bps):**
  - Default `totalFeeBps = 200` (2.0%), split: **100 bps (1.0%) Protocol Treasury** (with `20 bps` moderator pool), **50 bps (0.5%) Blink/Card Creator**, **50 bps (0.5%) Alpha-Context Contributors pro-rata** across `contextSources[]`.
  - Referral links (`?ref=<code>`) award **25% of collected trade fees** to the referrer and grant the invitee **10% off trade fees** + bonus board credits.
  - Arithmetic MUST use `BigInt` base units with deterministic remainder allocation so `protocol + creator + alpha + referrer === totalFee` with zero rounding loss.
- **3-Way Universal Payments:**
  1. **Crypto:** Pay with SOL or USDC (plus Jupiter atomic swap quote from any SPL token into SOL/USDC).
  2. **x402 (`@x402/core`, `@x402/svm`, `@coinbase/cdp-sdk`):** HTTP `402 Payment Required` with `PAYMENT-REQUIRED` base64 JSON header accepting Solana Mainnet (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`) and optional Base (`eip155:8453`), verifying `PAYMENT-SIGNATURE` and settling cleanly. Supports dynamic quote pricing on `POST /api/x402/swap`.
  3. **`$ANONL` Holder Daily Sponsored Credits:** UTC-daily use-it-or-lose-it credits (`$0.05` starter / `$0.25` holder / `$10` top 1% / `$100` top 0.1%) debited by the protocol keeper so holders call x402 endpoints frictionlessly.
- **Token-2022 Confidential Transfers:** Implement honest, cleanly factored `@solana-program/token-2022` instruction decoding + deposit / apply-pending-balance / confidential-transfer / withdraw transaction plan builder & shielded reward claim simulation/live dispatch, clearly surfacing `token2022_mainnet` vs `token2022_plan_preview` when client ZK proof keys aren't attached.

### F. Raw Bin Encryption, Sanitization & Board Moderation
- Raw Bin submissions encrypt payloads server-side via AES-256-GCM (or bind decentralized Arweave/Irys CIDs) into `RawBinSubmission`.
- Unlock requires one of the 3 payment rails.
- Moderator verification (`/api/bin/[id]/verify`) runs an automated prompt-injection pattern detector (`<|im_start|>`, `ignore previous instructions`, `system prompt`, exfiltration URLs, encoded script blocks) alongside sandboxed reviewer `pass | fail`, `1..5` rating, and comment. Only `passed` drops promote to the Verified Board!
- Direct board posts remain visibly tagged (`verified` | `unranked` | `flagged`), letting UI viewers filter unranked/harmful messages or unlock verified feeds. Rate-limited onboarding free posts transition cleanly into configurable dynamic anti-spam fees + optional referral-only new-user gating.

---

## 6. Disjoint Phase 1 Lane Ownership Matrix

Never edit files outside your lane's `OWNS` list!

1. **Lane 1 (`@design-fable` — Claude Fable 5.2 + `/design`):**
   - **OWNS:** `src/design/**`, `src/styles/**`, `src/components/shell/**`, `src/app/layout.tsx`, `src/app/icon.svg`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/lib/**`, `src/app/api/**`, `src/components/{cards,board,terminal,wallet,launchpad,onboarding,payments}/**`
2. **Lane 2 (`@data-coingecko` — Antigravity Hydrogen):**
   - **OWNS:** `src/lib/coingecko/**`, `src/lib/x4o2-feeds/**`, `src/app/api/coingecko/**`, `src/app/api/cg-live/**`, `src/app/api/rwa/**`, `src/app/api/feeds/**`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/components/**`, `src/lib/{solana,rewards,x402,board,bin,alpha,agents,ai,launchpad}/**`
3. **Lane 3 (`@solana-blinks-codex` — Codex High):**
   - **OWNS:** `public/actions.json`, `src/lib/solana/**`, `src/lib/rewards/**`, `src/lib/x402/**`, `src/components/wallet/**`, `src/app/api/{actions,x402,rewards,confidential,referrals}/**`, `scripts/launch-anonl-token.ts`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/lib/{coingecko,x4o2-feeds,board,bin,alpha,agents,ai,launchpad}/**`, `src/components/{shell,cards,board,terminal,launchpad,onboarding,payments}/**`
4. **Lane 4 (`@board-devin` — Devin):**
   - **OWNS:** `src/lib/board/**`, `src/lib/bin/**`, `src/components/board/**`, `src/components/terminal/**`, `src/app/api/{board,bin}/**`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/lib/{coingecko,x4o2-feeds,solana,rewards,x402,alpha,agents,ai,launchpad}/**`, `src/components/{shell,cards,wallet,launchpad,onboarding,payments}/**`
5. **Lane 5 (`@alpha-grok` — Grok High):**
   - **OWNS:** `src/lib/alpha/**`, `src/lib/agents/**`, `src/app/api/{alpha,agents,mcp}/**`, `src/app/llms.txt/**`, `src/app/skill.md/**`, `README.md`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/components/**`, `src/lib/{coingecko,x4o2-feeds,solana,rewards,x402,board,bin,ai,launchpad}/**`
6. **Lane 6 (`@genui-hydrogen` — Antigravity Hydrogen):**
   - **OWNS:** `src/lib/ai/**`, `src/components/cards/**`, `src/app/api/chat/**`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/lib/{coingecko,x4o2-feeds,solana,rewards,x402,board,bin,alpha,agents,launchpad}/**`, `src/components/{shell,board,terminal,wallet,launchpad,onboarding,payments}/**`
7. **Lane 7 (`@launchpad-anonl` — Antigravity Hydrogen):**
   - **OWNS:** `src/lib/launchpad/**`, `src/components/launchpad/**`, `src/components/onboarding/**`, `src/components/payments/**`, `src/app/api/launchpad/**`
   - **MUST NOT TOUCH:** `src/contracts/**`, `src/design/**`, `src/lib/{coingecko,x4o2-feeds,solana,rewards,x402,board,bin,alpha,agents,ai}/**`, `src/components/{shell,cards,board,terminal,wallet}/**`

Phase 2 integration (`src/app/page.tsx`, cross-lane wiring, screenshot capture, and deploy) is owned exclusively by the Coordinator after all 7 lanes report back.
