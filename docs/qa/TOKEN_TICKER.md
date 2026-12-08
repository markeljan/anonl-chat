# `/token <catalog ticker>` is no longer a dead end

Branch `markeljan/token-ticker`, based on `main` at `7d98ece` (#115, #116). Checked 2026-12-08 on local dev servers (keyless on port 3961, keyed on 3962). Nothing deployed.

## What changed

Before, `/token BONK`, `/token wif`, `/token JUP`, `/token SOL` and `/token USDC` all answered with one fixed line and no card, keyless or keyed:

> Send /token followed by a Solana mint address (32 to 44 base58 characters).

Now:

| Ask | Answer |
| --- | --- |
| `/token <catalog SPL ticker>` (BONK, JUP, WIF and their aliases: `$WIF`, `dogwifhat`, `jupiter`, any case), also `/dossier` and `/inspect` | One sentence naming the catalog mint, then exactly the reply `/token <that mint>` gives (same card, same stub, same text). |
| `/token SOL`, `/token USDC`, `/token USDT` (also `solana`, `tether`, `$`-prefixed) | Text only: why there is no dossier for it, and what to send instead (`/chart SOL` for SOL's price; a mint or a name such as `/token moodeng`). No card, no CoinGecko call. |
| Bare `/token` | The old "Send /token followed by a Solana mint address" line (unchanged). |

## Decisions

1. **Which tickers.** The app's own swap catalog (`SWAP_ASSETS` in `src/lib/ai/swap-assets.ts`) and the chart router's aliases for it. Any catalog SPL token whose mint is not wrapped SOL or USDC gets the catalog-mint dossier, so a token added to the catalog later is handled the same way. Only the whole `/token` argument counts: `/token wif holders` still runs the name search.
2. **USDT has no catalog mint.** `/token usdt` used to run a name search. It now gets the stablecoin text reply, as the task asked. It makes no CoinGecko call.
3. **The note.** "`WIF is in AnOnL's token list as mint EKpQ…zcjm; using that mint. Other Solana tokens can share the ticker: send /token with a mint to inspect a different one.`" It says "using", not "showing", because keyless BONK shows nothing. The full mint is in the card or the stub.
4. **No model narration.** With AI Gateway credentials, `/token <catalog ticker>` and `/token SOL` still use the deterministic reply (`src/app/api/chat/route.ts`). That way the catalog sentence is always there and no figure is stated that the dossier path would not state. Since 2026-12-08 `/token <mint>` is deterministic too: every slash command is (`isSlashCommand` in the same file), and only free text reaches the model.
5. **Unchanged.** Free text: "what about bonk" opens the chart, "who holds popcat" the candidates card, "who holds PEPE" its old reply. MCP `anonl_token_dossier`: `query` still never returns a dossier, and there are still eight tools (no changes under `src/lib/agents/`). Calls: the ticker path calls `lookupTokenDossierForAnswer` with the catalog mint, so it makes the same CoinGecko calls as `/token <mint>` (a unit test compares the request URLs). There is no new endpoint and no search call.

## Evidence (real runs, `/api/chat` on `bun --no-env-file dev`)

Keyless (`COINGECKO_API_KEY= PORT=3961`):

```
/token wif   [deterministic, TokenDossierCard]
WIF is in AnOnL's token list as mint EKpQ…zcjm; using that mint. Other Solana tokens can share the ticker: send /token with a mint to inspect a different one. Live CoinGecko data is unavailable, so this is a saved WIF sample, not live data.

/token BONK  [deterministic, no card]
BONK is in AnOnL's token list as mint DezX…B263; using that mint. Other Solana tokens can share the ticker: send /token with a mint to inspect a different one. DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 was not looked up: live CoinGecko data is unavailable, so nothing is shown for this mint. For the labelled saved sample (a different token), send /token EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm.

/token sol   [deterministic, no card]
SOL is Solana's native coin, so there is no token dossier for it: a dossier inspects one long-tail SPL token (holders, traders, mint and freeze authority). For its price, send /chart SOL. To inspect a token, send /token with its mint address, or a name such as /token moodeng.

/token USDC  [deterministic, no card]
USDC is a dollar stablecoin that most Solana pools quote against, so there is no token dossier for it: a dossier inspects one long-tail SPL token (holders, traders, mint and freeze authority). To inspect a token, send /token with its mint address, or a name such as /token moodeng.
```

`/token $WIF` gave the same reply as `/token wif`, and `/dossier bonk` the same as `/token BONK`. "what about bonk" opened a ChartCard (saved sample). "/token moodeng" and "who holds popcat" said live token search is unavailable, as before.

Keyed (only `COINGECKO_API_KEY` passed to the one command, `PORT=3962`):

```
/token wif     [deterministic, TokenDossierCard]
WIF is in AnOnL's token list as mint EKpQ…zcjm; using that mint. Other Solana tokens can share the ticker: send /token with a mint to inspect a different one. Dossier for $WIF from CoinGecko onchain data: 0 of 6 flags (app-computed red-flag count, not advice).

/token BONK    [deterministic, TokenDossierCard]
BONK is in AnOnL's token list as mint DezX…B263; using that mint. Other Solana tokens can share the ticker: send /token with a mint to inspect a different one. Dossier for Bonk from CoinGecko onchain data: 0 of 6 flags (app-computed red-flag count, not advice).

/token DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263   [deterministic, TokenDossierCard]
Dossier for Bonk from CoinGecko onchain data: 0 of 6 flags (app-computed red-flag count, not advice).

/token jup     [deterministic, TokenDossierCard]
JUP is in AnOnL's token list as mint JUPy…DvCN; using that mint. … Dossier for JUP from CoinGecko onchain data: 1 of 6 flags (app-computed red-flag count, not advice).

/token sol     [deterministic, no card]  (same text as keyless)
```

On the keyed server, "what about bonk" opened a ChartCard (CoinGecko market history), and "who holds popcat" opened a TokenSearchCard with 5 candidates.

## Tests and checks

- New `src/lib/ai/token-ticker.test.ts`. It covers the intent for each ticker form; keyless WIF and BONK replies equal to `/token <mint>` plus the sentence; the keyed JUP request URLs equal to the mint path's, with no search; and no CoinGecko call for SOL, USDC or USDT. On `origin/main` the file fails to load: the exports do not exist.
- `src/app/api/chat/dossier-evidence.test.ts`: with gateway credentials, `/token WIF` is answered deterministically, with the catalog mint. This fails on `origin/main`.
- `src/lib/coingecko/token-search.test.ts`: the `/token BONK` keyless assertion now checks for the catalog sentence and "not looked up" instead of the old line. This fails on `origin/main`.
- `scripts/freetext-cases.ts`: cases 408 and 410 now expect `token_catalog_dossier` (catalog mint, sentence, never the old line or a name search) and 409 expects `token_no_dossier`. New cases: 434 `/token WIF`, 435 `/token Bonk`, 436 `/token $WIF`, 437 `/dossier bonk`, 438 `/token jup`, 439 `/token sol`, 440 `/token USDC`, 441 `/token usdt`, and 442 bare `/token` (keeps the mint line).
- `scripts/grounding/cases.ts`: added `/token WIF`, `/dossier bonk` and `/token sol` (the last with `expectNoFigures`).
- Results: `bun test` 994 pass, 10 skip, 0 fail, 1004 tests across 107 files; `typecheck`, `lint` and `build` clean; `qa:freetext` 284/284; `qa` 0 findings; `qa:grounding` 0 untraced or unlabelled. I did not run `qa:faults`: it uses mints only and nothing on that path changed.
