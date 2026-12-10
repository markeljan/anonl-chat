/**
 * Run 80: judge-style questions about the app, the repository link, the cost of the swap quote in
 * view, the vault in five languages, a pasted transaction signature or wallet address, and three
 * RWA card questions. Both directions, with drift tests for every sentence mirrored from a file.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { buildOpenSourceReply, detectAppAsk, LICENSE_NAME, REPOSITORY_URL } from "./app-asks";
import { translateCardPhrase } from "./entry-asks";
import { resolveChatFollowUp, type ChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { detectChatIntent } from "./intent";
import {
  PITCH_PROBLEM,
  README_LEAD,
  RUN_LOCAL_COMMAND,
  RUN_LOCAL_NODE,
  RUN_LOCAL_NO_ENV,
  RUN_LOCAL_URL,
  buildBuyQuestionReply,
  buildChainLookupReply,
  buildCompareReply,
  buildDifferentReply,
  buildFlagsTrustReply,
  buildProblemReply,
  buildRunLocalReply,
  buildSwapCostReply,
  buildTryFirstReply,
  buildVaultWhatReply,
  isBuyQuestion,
  isChainLookupFollowUp,
  isRwaHoursAsk,
  isRwaRealAsk,
  isSwapCostAsk,
  isVaultWhatAsk,
  otherProductNamed,
  parseChainLookupAsk,
  parseJudgeAsk,
  rwaRealReply,
  signatureIn,
} from "./judge-asks";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const card = (ask: string, cardType: string, props: Record<string, unknown> = {}): FollowUpHistoryMessage[] => [
  user(ask),
  { role: "assistant", parts: [{ type: "data-card-evidence", data: { cardType, props } }] },
];
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
const SCAN: FollowUpHistoryMessage[] = [user("/scan"), { role: "assistant", parts: [{ type: "data-pool-scan", data: { mode: "new", rows: [{ tokenMint: WIF }] } }] }];
const DOSSIER: FollowUpHistoryMessage[] = [user("/token wif"), { role: "assistant", parts: [{ type: "data-token-dossier", data: { mint: WIF, requestedMint: WIF } }] }];
const SWAP = card("/swap 0.1 SOL to USDC", "BlinkSwapCard", { inputSymbol: "SOL", outputSymbol: "USDC", feeBps: 499, estimatedOutUi: "987654321 USDC" });
const VAULT = card("/vault", "ConfidentialVaultCard", {});
const RWA = card("/rwa", "RwaBreakdownCard", { assetId: "tesla", symbol: "TSLA" });
const BIN = card("/bin", "RawBinDropCard", {});

function resolve(text: string, history: FollowUpHistoryMessage[] = []): ChatFollowUp | null {
  return resolveChatFollowUp(text, detectChatIntent(text), [...history, user(text)]);
}

describe("drift: sentences mirrored from README, the pitch and the submission", () => {
  test("the README lead, the quick start and the pitch's problem are still the files' own words", () => {
    const readme = read("README.md");
    expect(readme).toContain(README_LEAD);
    expect(readme).toContain(`run it locally with no API keys: \`${RUN_LOCAL_COMMAND}\`, then open [${RUN_LOCAL_URL}]`);
    expect(readme).toContain(RUN_LOCAL_NO_ENV);
    expect(readme).toContain(`and ${RUN_LOCAL_NODE}:`);
    expect(readme).toContain("```bash\nbun install\nbun dev\n```");
    expect(read("docs/submission/PITCH.md")).toContain(`**The problem.** ${PITCH_PROBLEM}`);
  });

  test("the repository link is the submission's, and the license the package's", () => {
    const submission = read("docs/submission/SUBMISSION.md");
    expect(submission.split("\n").filter((line) => line.trim() === REPOSITORY_URL).length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(read("package.json")).license).toBe(LICENSE_NAME);
    // The env var the run-locally reply names is the one the server reads; its value is never printed.
    expect(read("AGENTS.md")).toContain("COINGECKO_API_KEY");
    expect(buildRunLocalReply()).not.toMatch(/CG-[A-Za-z0-9]{6,}/);
  });

  test("the phrases and commands the replies suggest are answered", () => {
    for (const command of ["/scan pools", "/scout", "/rwa CRCL", "/chart SOL 7d", `/token ${WIF}`]) expect(detectChatIntent(command).kind).not.toBe("unknown");
    expect(resolve("the first one", SCAN)).toMatchObject({ type: "scan_row" });
    expect(resolve("is it private?", VAULT)).toEqual({ type: "vault_ask", ask: "private" });
    expect(resolve("how do i deposit?", VAULT)).toEqual({ type: "vault_ask", ask: "deposit" });
    expect(resolve("does it cost anything?", VAULT)).toEqual({ type: "feature_help", topic: "vault_cost" });
  });
});

describe("1. judge-style questions about the app", () => {
  test.each([
    ["what makes this different?", "different"],
    ["what makes this app different?", "different"],
    ["why should i use this?", "different"],
    ["what is your edge?", "different"],
    ["what's special about this app?", "different"],
    ["what problem does this solve?", "problem"],
    ["what problem are you solving?", "problem"],
    ["what is the point?", "problem"],
    ["who is this for?", "problem"],
    ["show me something cool", "try_first"],
    ["what should i try first?", "try_first"],
    ["give me a demo", "try_first"],
    ["impress me", "try_first"],
    ["can i run it myself?", "run_local"],
    ["how do i run this locally?", "run_local"],
    ["can i self-host it?", "run_local"],
    ["is the data live?", "data_live"],
  ] as const)("%s", (ask, topic) => {
    expect(parseJudgeAsk(ask)).toBe(topic);
    expect(resolve(ask)).toEqual({ type: "judge_ask", topic });
    expect(resolve(ask, SCAN)).toEqual({ type: "judge_ask", topic });
  });

  test.each([
    ["how is this better than dexscreener?", "DEX Screener"],
    ["why not just use birdeye?", "Birdeye"],
    ["is this better than geckoterminal?", "GeckoTerminal"],
    ["is this just a dexscreener clone?", "DEX Screener"],
    ["what does this do that dextools doesn't?", "DEXTools"],
  ] as const)("%s names a product and describes only this app", (ask, name) => {
    expect(otherProductNamed(ask)).toBe(name);
    expect(resolve(ask)).toEqual({ type: "judge_ask", topic: "compare", name });
  });

  test.each(["why should i trust these flags?", "can i trust the flags?", "are the red flags reliable?", "how accurate are the flags?", "do the flags actually work?"])("%s", (ask) => {
    expect(parseJudgeAsk(ask)).toBe("flags_trust");
    expect(resolve(ask, SCAN)).toEqual({ type: "judge_ask", topic: "flags_trust" });
    expect(resolve(ask)).toEqual({ type: "judge_ask", topic: "flags_trust" });
  });

  test.each([
    "is wif better than bonk?", "what makes sol different from eth?", "what problem does solana solve?", "show me something", "show me the chart", "can i run a node?", "how do i run a scan?",
    "is the data live on mainnet for my wallet and for every token i hold right now today?", "is dexscreener down?", "what is dexscreener?", "price of bonk on dexscreener", "is it live?", "what is the point of a memecoin?",
    "why should i buy this?", "can i trust this token?", "are the holders real?", "what is the difference between sol and usdc?",
  ])("not a judge ask: %s", (ask) => {
    expect(resolve(ask)?.type).not.toBe("judge_ask");
  });

  test('"how do i start?" keeps the command list, and "what do the flags mean?" its own reply', () => {
    for (const ask of ["how do i start?", "where do i start?", "how do i get started?"]) expect(resolve(ask)).toEqual({ type: "app_ask", topic: "commands" });
    expect(detectChatIntent("what do the flags mean?")).toMatchObject({ kind: "meta", metaTopic: "risk_flags" });
    expect(detectChatIntent("is this live data?")).toMatchObject({ kind: "meta", metaTopic: "data_source" });
  });

  test("a misspelt judge question is not guessed at", () => {
    expect(resolve("wat makes this diferent?", SCAN)?.type).not.toBe("judge_ask");
  });

  test("the replies describe the app and rank it against nothing", () => {
    const different = buildDifferentReply();
    expect(different).toStartWith(`What AnOnL.fun is, in the README's words: ${README_LEAD}`);
    expect(different).toContain("I rank it against no other product: I hold no data about them.");
    const problem = buildProblemReply();
    expect(problem).toStartWith(`The problem, as the pitch states it: ${PITCH_PROBLEM}`);
    const compare = buildCompareReply("DEX Screener");
    expect(compare).toStartWith("I make no claim about DEX Screener: I hold no data about other products");
    expect(buildCompareReply(null)).toStartWith("I make no claim about that product");
    for (const reply of [different, problem, compare]) {
      for (const step of ["- Scan: /scan pools", "- Inspect: ", "- Track: /scout", "- For agents: the same steps are MCP tools at POST /api/mcp", "App-computed — not a CoinGecko field."]) expect(reply).toContain(step);
      expect(reply).toEndWith("Data by CoinGecko API (https://www.coingecko.com).");
      expect(reply).not.toMatch(/\b(?:best|fastest|better than|unlike|superior|only app|first app|revolutionary|unique)\b/i);
    }
    // The other product appears once, in the sentence that declines to describe it.
    expect(compare.match(/DEX Screener/g)).toHaveLength(1);
  });

  test("the flags reply carries the app's own rules, the source of each input and both lines", () => {
    const reply = buildFlagsTrustReply("RULES-FROM-THE-APP");
    expect(reply).toStartWith("Trust them as a checklist you can re-check, not as a verdict");
    expect(reply).toContain("- The rules: RULES-FROM-THE-APP");
    expect(reply).toContain("fields of CoinGecko's onchain token info for that mint");
    expect(reply).toContain("zero flags does not mean safe");
    expect(reply).toEndWith("App-computed — not a CoinGecko field. Data by CoinGecko API (https://www.coingecko.com).");
    // The scan's flag inputs really are token-info fields.
    const scan = read("src/lib/coingecko/pool-scan.ts");
    for (const field of ["mint_authority", "freeze_authority", "is_honeypot"]) expect(scan).toContain(field);
  });

  test("what to try, and how to run it", () => {
    const first = buildTryFirstReply();
    for (const part of ["- Send /scan pools", "- Press Inspect on a row", "- Send /scout", "App-computed — not a CoinGecko field.", "Data by CoinGecko API"]) expect(first).toContain(part);
    const run = buildRunLocalReply();
    expect(run).toStartWith("Yes. The README's quick start needs no API keys:");
    expect(run).toContain("run `bun install && bun dev` in the repository, then open localhost:3000/scan.");
    expect(run).toContain(RUN_LOCAL_NO_ENV);
    expect(run).toContain(`The code is at ${REPOSITORY_URL} (MIT License)`);
  });
});

describe("2. where the code is, and its license", () => {
  test.each(["where is the code?", "where is the repo?", "github?", "where can I see the source code?", "is there a github?"])("%s leads with the repository", (ask) => {
    expect(detectAppAsk(ask)).toBe("open_source");
    const reply = buildOpenSourceReply(ask);
    expect(reply).toStartWith(`The code is at ${REPOSITORY_URL}, released under the MIT License.`);
    expect(reply).not.toContain("names no repository URL");
    expect(reply.match(/https?:\/\/[^\s,]+[^\s,.]/g)).toEqual([REPOSITORY_URL]);
  });

  test.each(["what license?", "what is the license?", "which licence is it under?"])("%s names the license and does not start with Yes", (ask) => {
    expect(detectAppAsk(ask)).toBe("open_source");
    const reply = buildOpenSourceReply(ask);
    expect(reply).toStartWith("The code is released under the MIT License.");
    expect(reply).not.toStartWith("Yes");
    expect(reply).toContain(`The repository is ${REPOSITORY_URL}.`);
  });

  test.each(["is it open source?", "is the code public?", "open source?"])("%s is still answered Yes", (ask) => {
    const reply = buildOpenSourceReply(ask);
    expect(reply).toStartWith("Yes: the code is released under the MIT License.");
    expect(reply).toContain(`The repository is ${REPOSITORY_URL}.`);
  });
});

describe("3. swap quote in view: what would i pay?", () => {
  test.each(["what would i pay on this swap?", "how much would i pay?", "what does this swap cost me?", "how much will it cost?", "any hidden fees?", "what is the total cost?"])("%s", (ask) => {
    expect(isSwapCostAsk(ask)).toBe(true);
    expect(resolve(ask, SWAP)).toMatchObject({ type: "swap_cost", swap: { inputSymbol: "SOL", outputSymbol: "USDC" } });
  });

  test("the fee questions that had replies keep them", () => {
    expect(resolve("who gets the fee?", SWAP)).toMatchObject({ type: "swap_ask", ask: "fee_split" });
    expect(resolve("can i lower the fee?", SWAP)).toMatchObject({ type: "swap_ask", ask: "fee_change" });
    expect(resolve("what is the slippage?", SWAP)).toMatchObject({ type: "swap_ask", ask: "slippage" });
    expect(resolve("make it 2 sol", SWAP)).toMatchObject({ type: "swap_amount" });
  });

  test.each(["what would i pay on this swap?", "how much will it cost?"])("with no quote in view %s is not about a quote", (ask) => {
    for (const history of [[], SCAN, [...SWAP, ...SCAN]]) expect(resolve(ask, history)?.type).not.toBe("swap_cost");
  });

  test.each(["what would i get?", "how much usdc would i get?", "what is the price of sol?", "pay 1 sol", "how much does bonk cost?", "what would i pay for 1 sol of bonk?"])("not a cost ask: %s", (ask) => {
    expect(isSwapCostAsk(ask)).toBe(false);
  });

  test("the reply takes the fee from the fee config and no figure from the card", () => {
    const reply = buildSwapCostReply({ inputSymbol: "SOL", outputSymbol: "USDC", source: "jupiter_live", hasAction: true });
    const fee = DEFAULT_FEE_CONFIG;
    expect(reply).toStartWith("Two things, if you took the SOL → USDC quote above; the quote preview itself costs nothing");
    expect(reply).toContain(`${fee.totalFeeBps / 100}% (${fee.totalFeeBps} bps) of the trade by default, from the server's fee config`);
    expect(reply).toContain(`${fee.protocolShareBps / 100}% protocol treasury, ${fee.creatorShareBps / 100}% Blink creator, ${fee.alphaShareBps / 100}% alpha sources`);
    expect(fee.protocolShareBps + fee.creatorShareBps + fee.alphaShareBps).toBe(fee.totalFeeBps);
    expect(reply).toContain(`pays ${fee.inviteeDiscountPct}% less in fees`);
    expect(reply).toContain("I quote no network fee figure: it depends on the transaction and the network at the time.");
    expect(reply).toContain("Quote data is from Jupiter, not CoinGecko.");
    expect(reply).not.toMatch(/987654321|499|\$\s?\d|\d+(?:\.\d+)?\s*(?:SOL|USDC|lamports)\b/);
    expect(buildSwapCostReply(null)).toStartWith("Two things, if you took a swap quote;");
  });
});

describe("4. the vault card in view, in five languages", () => {
  test.each(["what is it exactly?", "what is this?", "what does it do?", "how does it work?", "explain it", "what am i looking at?"])("%s", (ask) => {
    expect(isVaultWhatAsk(ask)).toBe(true);
    expect(resolve(ask, VAULT)).toEqual({ type: "vault_what" });
  });

  test.each([
    ["c'est quoi exactement?", { type: "vault_what" }],
    ["qu'est-ce que c'est ?", { type: "vault_what" }],
    ["est-ce que mon solde est privé?", { type: "vault_ask", ask: "private" }],
    ["mon solde est-il privé ?", { type: "vault_ask", ask: "private" }],
    ["¿qué es esto?", { type: "vault_what" }],
    ["¿mi saldo es privado?", { type: "vault_ask", ask: "private" }],
    ["was ist das genau?", { type: "vault_what" }],
    ["ist mein guthaben privat?", { type: "vault_ask", ask: "private" }],
    ["o que é isso?", { type: "vault_what" }],
    ["meu saldo é privado?", { type: "vault_ask", ask: "private" }],
    ["che cos'è?", { type: "vault_what" }],
    ["il mio saldo è privato?", { type: "vault_ask", ask: "private" }],
    ["combien ça coûte?", { type: "feature_help", topic: "vault_cost" }],
  ] as const)("%s", (ask, expected) => {
    expect(translateCardPhrase(ask).length).toBeGreaterThan(0);
    expect(resolve(ask, VAULT)).toEqual(expected);
  });

  test("with no vault card the same words are not about the vault", () => {
    for (const ask of ["what is it exactly?", "c'est quoi exactement?", "est-ce que mon solde est privé?", "what is this?"]) {
      for (const history of [[], SCAN, BIN, [...VAULT, ...SCAN]]) {
        const hit = resolve(ask, history);
        expect(hit?.type).not.toBe("vault_what");
        expect(hit).not.toEqual({ type: "vault_ask", ask: "private" });
      }
    }
  });

  test.each(["what is the vault worth?", "what is it worth?", "what is sol?", "how does jupiter work?", "c'est quoi le bitcoin?", "que es solana?", "was ist das für ein token und warum ist er so teuer geworden heute?"])("not a what-is ask: %s", (ask) => {
    expect(isVaultWhatAsk(ask)).toBe(false);
    expect(translateCardPhrase(ask)).toEqual([]);
  });

  test("the reply describes the panel and promises no privacy", () => {
    const reply = buildVaultWhatReply(false);
    expect(reply).toStartWith("The Shielded Vault is the app's panel for holding and moving $ANONL with Token-2022 Confidential Transfers on Solana.");
    expect(reply).toContain("amounts (the confidential balances and a Private tip's amount), not the transactions or the wallets that sign them");
    expect(reply).toContain("mode token2022_plan_preview");
    expect(reply).toContain("The card above is a sample vault, not your wallet");
    expect(buildVaultWhatReply(true)).toContain("The card above is a preview for the connected wallet, not a confirmed balance.");
    expect(reply).not.toMatch(/\b(?:anonymous|untraceable|guarantee[ds]?|fully private)\b/i);
  });
});

describe("5. a pasted transaction signature or wallet address", () => {
  test("a signature is a transaction, never a mint", () => {
    for (const ask of [`what happened in this transaction? ${SIGNATURE}`, SIGNATURE, `${SIGNATURE} what is this`, `is this token safe? ${SIGNATURE}`, `explain tx ${SIGNATURE}`]) {
      expect(signatureIn(ask)).toBe(SIGNATURE);
      expect(detectChatIntent(ask).tokenMint ?? null).toBeNull();
      expect(resolve(ask)).toEqual({ type: "chain_lookup", kind: "transaction", address: null });
      expect(resolve(ask, DOSSIER)).toEqual({ type: "chain_lookup", kind: "transaction", address: null });
    }
    for (const length of [86, 87, 88]) expect(parseChainLookupAsk(SIGNATURE.slice(0, length))?.kind).toBe("transaction");
  });

  test("an explorer link to a transaction is a transaction, not a link to open", () => {
    expect(resolve(`what is https://solscan.io/tx/${SIGNATURE}`)).toEqual({ type: "chain_lookup", kind: "transaction", address: null });
  });

  test.each([`what does this wallet hold? ${WALLET}`, `whats in this wallet ${WALLET}`, `is ${WALLET} a whale?`, `check the holdings of ${WALLET}`, `show me the portfolio of ${WALLET}`])("%s", (ask) => {
    expect(resolve(ask)).toEqual({ type: "chain_lookup", kind: "wallet", address: WALLET });
  });

  test('"is it a whale?" right after either gets the wallet reply; anywhere else it does not', () => {
    const afterWallet = [user(`what does this wallet hold? ${WALLET}`), { role: "assistant" as const, parts: [{ type: "text", text: "…" }] }];
    const afterTx = [user(`what happened in this transaction? ${SIGNATURE}`), { role: "assistant" as const, parts: [{ type: "text", text: "…" }] }];
    for (const ask of ["is it a whale?", "who owns it?", "what else did it buy?"]) {
      expect(isChainLookupFollowUp(ask)).toBe(true);
      expect(resolve(ask, afterWallet)).toEqual({ type: "chain_lookup", kind: "wallet", address: WALLET });
      expect(resolve(ask, afterTx)).toEqual({ type: "chain_lookup", kind: "wallet", address: null });
      expect(resolve(ask)?.type).not.toBe("chain_lookup");
      expect(resolve(ask, SCAN)?.type).not.toBe("chain_lookup");
    }
  });

  test("a mint with a token question keeps its dossier, and a slash command its command", () => {
    for (const ask of [`is this safe? ${WIF}`, `who holds ${WIF}?`, `top holders of ${WIF}`, WIF, `what is ${WIF}`]) {
      expect(detectChatIntent(ask)).toMatchObject({ kind: "token", tokenMint: WIF });
      expect(resolve(ask)).toBeNull();
    }
    expect(resolve(`/token ${WIF}`)).toBeNull();
    expect(resolve(`/token ${SIGNATURE}`)).toBeNull();
    for (const ask of ["what does this wallet hold?", "is it a whale?", "what happened in this transaction?", "how do i connect a wallet?"]) expect(parseChainLookupAsk(ask)).toBeNull();
  });

  test("the replies say nothing was fetched and name no explorer", () => {
    const tx = buildChainLookupReply("transaction", null);
    expect(tx).toStartWith("I don't look up transactions: the chat has no transaction lookup, so nothing was fetched for that signature");
    expect(tx).toContain("is a transaction signature, not a token mint");
    expect(tx).toContain("send /token <mint>");
    const wallet = buildChainLookupReply("wallet", WALLET);
    expect(wallet).toStartWith("I don't look up a wallet from a pasted address: nothing was fetched for it");
    expect(wallet).toContain(`send /token ${WALLET} and I'll open its dossier`);
    for (const reply of [tx, wallet]) {
      expect(reply).toContain("A Solana block explorer");
      expect(reply).not.toMatch(/solscan|solana\.fm|explorer\.solana|https?:\/\//i);
    }
  });
});

describe("6. the RWA card in view", () => {
  test.each(["is this real stock?", "is it a real stock?", "are these real shares?", "do i own the stock?", "is this the actual stock?", "is it backed by real shares?", "is this a token or the real stock?"])("%s is about the issuer tokens", (ask) => {
    expect(isRwaRealAsk(ask)).toBe(true);
    expect(resolve(ask, RWA)).toEqual({ type: "rwa_real", assetId: "tesla" });
    for (const history of [[], SCAN, [...RWA, ...SCAN]]) expect(resolve(ask, history)?.type).not.toBe("rwa_real");
  });

  test.each(["what are the hours?", "what are the trading hours?", "when does it trade?", "when is the market open?", "does it trade on weekends?", "trading hours"])("%s is the session split", (ask) => {
    expect(isRwaHoursAsk(ask)).toBe(true);
    expect(resolve(ask, RWA)).toEqual({ type: "rwa_nyse_split", assetId: "tesla" });
    for (const history of [[], SCAN, VAULT]) expect(resolve(ask, history)?.type).not.toBe("rwa_nyse_split");
  });

  test.each(["is this real?", "is this stock good?", "is it a good stock?", "what stock is this?", "what are the fees?", "how many hours of data?", "what are the issuers?", "is the data real?", "when did it launch?"])("neither: %s", (ask) => {
    expect(isRwaRealAsk(ask)).toBe(false);
    expect(isRwaHoursAsk(ask)).toBe(false);
  });

  test("the real-stock reply counts the card's issuers and claims nothing about rights", () => {
    const props = {
      assetId: "tesla", name: "Tesla", symbol: "TSLA", priceUsd: 1, change24hPct: 0, totalMarketCapUsd: 1, issuerCount: 4, solanaIssuerCount: 1,
      topIssuers: [], nyseRegularPct: null, nyseOffHoursPct: null, attribution: "RWA & Solana data by CoinGecko API",
    };
    const reply = rwaRealReply(props);
    expect(reply).toStartWith("No: the TSLA card lists tokens, not shares.");
    expect(reply).toContain("4 issuer tokens that CoinGecko's RWA data tracks for Tesla (TSLA); 1 has a Solana mint.");
    expect(reply).toContain("I make no claim about backing, redemption or shareholder rights");
    expect(reply).toEndWith("RWA & Solana data by CoinGecko API. Not advice.");
    expect(rwaRealReply({ ...props, attribution: "Saved sample · RWA data by CoinGecko API" })).toContain("Saved sample, not live data.");
    expect(rwaRealReply({ ...props, issuerCount: 1, solanaIssuerCount: 0 })).toContain("1 issuer token that CoinGecko's RWA data tracks for Tesla (TSLA); 0 have a Solana mint.");
    expect(reply).not.toMatch(/\b(?:1:1|fully backed|redeemable|regulated|SEC|legal(?:ly)?)\b/);
  });

  test.each(["can i buy tesla here?", "can i buy nvidia on this app?", "can i buy bonk?", "can i buy wif here?"])("%s is answered in words, with no assumed amount", (ask) => {
    expect(isBuyQuestion(ask)).toBe(true);
    const hit = resolve(ask, RWA);
    expect(hit).toMatchObject({ type: "buy_question", inputSymbol: "SOL" });
    expect(resolve(ask)).toEqual(hit);
  });

  test("an order, or a question with an amount, is still an order", () => {
    for (const ask of ["buy tesla", "buy 1 sol of bonk", "can I buy bonk with 1 sol?", "swap 0.5 sol to tsla", "can i buy 2 tsla?", "/swap 0.5 SOL to TSLA"]) {
      expect(isBuyQuestion(ask) && detectChatIntent(ask).slashCommand === null && !/\d/.test(ask)).toBe(false);
      expect(resolve(ask)?.type).not.toBe("buy_question");
    }
  });

  test("the reply sells nothing and assumes nothing", () => {
    const reply = buildBuyQuestionReply("SOL", "TSLA");
    expect(reply).toStartWith("Not in the chat: nothing is bought or sold here. What the app can do for TSLA is show a swap quote preview.");
    expect(reply).toContain("Send /swap <amount> SOL to TSLA with the amount you choose (for example /swap 0.5 SOL to TSLA)");
    expect(reply).toContain("I assumed no amount, so I built no quote for this question.");
  });
});

describe("every /swap example a reply prints resolves to the pair and amount it promises", () => {
  const pairOf = (command: string) => {
    const intent = detectChatIntent(command);
    return { kind: intent.kind, input: intent.inputSymbol, output: intent.outputSymbol, amount: intent.suggestedAmount };
  };
  const examples = (reply: string) => reply.match(/\/swap \d+(?:\.\d+)? [A-Z]+(?: to)? [A-Z]+/g) ?? [];

  test("the try-first reply and the buy reply, for every pair the buy reply can name", () => {
    expect(examples(buildTryFirstReply())).toEqual(["/swap 1 SOL to USDC"]);
    expect(pairOf("/swap 1 SOL to USDC")).toEqual({ kind: "swap", input: "SOL", output: "USDC", amount: 1 });
    for (const [input, output] of [["SOL", "TSLA"], ["SOL", "BONK"], ["SOL", "NVDA"], ["USDC", "SOL"], ["SOL", "WIF"], ["SOL", "CRCL"]] as const) {
      const printed = examples(buildBuyQuestionReply(input, output));
      expect(printed).toEqual([`/swap 0.5 ${input} to ${output}`]);
      expect(pairOf(printed[0] ?? "")).toEqual({ kind: "swap", input, output, amount: 0.5 });
    }
    // The pair the reply is built from is the router's own reading of the question.
    const asked = detectChatIntent("can i buy tesla here?");
    expect(pairOf(examples(buildBuyQuestionReply(asked.inputSymbol, asked.outputSymbol))[0] ?? "")).toMatchObject({ input: asked.inputSymbol, output: asked.outputSymbol });
  });

  test("every fixed /swap example in a reply source file uses a form the router reads as written", () => {
    const files = ["judge-asks.ts", "app-asks.ts", "view-asks.ts", "entry-asks.ts", "free-text-rules.ts", "feature-follow-ups.ts", "how-to-follow-ups.ts", "more-card-asks.ts", "context-asks.ts", "nav-asks.ts", "follow-up-replies.ts"];
    let seen = 0;
    for (const file of files) {
      for (const hit of read(`src/lib/ai/${file}`).matchAll(/\/swap (\d+(?:\.\d+)?) ([A-Z]{2,8})(?: to)? ([A-Z]{2,8})\b/g)) {
        seen++;
        expect({ file, command: hit[0], ...pairOf(hit[0]) }).toEqual({ file, command: hit[0], kind: "swap", input: hit[2], output: hit[3], amount: Number(hit[1]) });
      }
    }
    expect(seen).toBeGreaterThanOrEqual(4);
  });

  test("an amount and two listed coins with no \"to\" reads the second as the output", () => {
    expect(pairOf("/swap 0.5 SOL TSLA")).toEqual({ kind: "swap", input: "SOL", output: "TSLA", amount: 0.5 });
    expect(pairOf("/swap 1 SOL BONK")).toEqual({ kind: "swap", input: "SOL", output: "BONK", amount: 1 });
    expect(pairOf("/swap 50 USDC SOL")).toEqual({ kind: "swap", input: "USDC", output: "SOL", amount: 50 });
    expect(pairOf("/swap 1 SOL USDC")).toEqual({ kind: "swap", input: "SOL", output: "USDC", amount: 1 });
    expect(pairOf("swap 2 sol wif")).toEqual({ kind: "swap", input: "SOL", output: "WIF", amount: 2 });
    // A second word that is no listed coin, or the same coin, changes nothing.
    expect(pairOf("/swap 1 SOL now")).toMatchObject({ input: "SOL", output: "USDC", amount: 1 });
    expect(pairOf("/swap 1 SOL please")).toMatchObject({ input: "SOL", output: "USDC", amount: 1 });
    expect(pairOf("/swap 1 SOL SOL")).toMatchObject({ input: "SOL", output: "USDC" });
    expect(pairOf("/swap 1 SOL")).toMatchObject({ input: "SOL", output: "USDC", amount: 1 });
  });
});
