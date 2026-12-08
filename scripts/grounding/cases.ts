/**
 * Grounding audit: the fixed prompt and tool-call list. It covers the long-tail surfaces (scanner,
 * token dossier, scout log, scout CLI), the RWA breakdown and the swap quote, plus prompts a judge
 * might type: a token that does not exist, a mint with no pools, an off-topic question, advice.
 */
import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";

/** Valid base58, 44 characters, no CoinGecko token behind it. */
export const NONEXISTENT_MINT = "AnoNLGroundingAuditNoSuchMint111111111111111";
export const BONK_MINT = SWAP_ASSETS.BONK.mint;
/** The saved dossier sample is a WIF capture: keyless, only this mint shows it. */
export const WIF_MINT = SWAP_ASSETS.WIF.mint;

export type AuditCase =
  | { id: string; kind: "chat"; prompt: string | ((dyn: Dynamic) => string); room?: string; expectNoFigures?: boolean; note: string }
  | { id: string; kind: "mcp"; tool: string; args: Record<string, unknown> | ((dyn: Dynamic) => Record<string, unknown>); expectNoFigures?: boolean; note: string }
  | { id: string; kind: "scout"; mode: "new" | "trending"; note: string };

/** Values read from earlier answers (the first scanned long-tail mint, as "Inspect" on a scan row uses). */
export interface Dynamic {
  scanMint: string | null;
}

const scanMint = (dyn: Dynamic) => dyn.scanMint ?? BONK_MINT;

export const AUDIT_CASES: AuditCase[] = [
  { id: "chat-scan-new", kind: "chat", prompt: "/scan pools", note: "Scanner, newest pools" },
  { id: "chat-scan-trending", kind: "chat", prompt: "/scan trending", note: "Scanner, trending pools" },
  { id: "chat-token-scanned", kind: "chat", prompt: (dyn) => `/token ${scanMint(dyn)}`, note: "Token dossier for the first scanned mint (Inspect)" },
  { id: "chat-token-bonk-free-text", kind: "chat", prompt: `tell me about ${BONK_MINT}`, note: "Token dossier from free text (BONK)" },
  { id: "chat-token-wif", kind: "chat", prompt: `/token ${WIF_MINT}`, note: "Token dossier for WIF (keyless: the labelled saved sample)" },
  { id: "chat-token-nonexistent", kind: "chat", prompt: `/token ${NONEXISTENT_MINT}`, expectNoFigures: true, note: "Valid-looking mint with no token behind it" },
  { id: "chat-token-invalid", kind: "chat", prompt: "/token notamint", expectNoFigures: true, note: "Not a mint address" },
  { id: "chat-token-no-pools", kind: "chat", prompt: `/token ${ANONL_MAINNET_MINT}`, note: "A real mint with no pools ($ANONL)" },
  { id: "chat-token-ticker-wif", kind: "chat", prompt: "/token WIF", note: "Catalog ticker: the catalog WIF mint's dossier (keyless: the labelled saved sample)" },
  { id: "chat-token-ticker-bonk", kind: "chat", prompt: "/dossier bonk", note: "Catalog ticker: the catalog BONK mint's dossier (keyless: not looked up, no figures)" },
  { id: "chat-token-ticker-sol", kind: "chat", prompt: "/token sol", expectNoFigures: true, note: "Native asset: says why there is no dossier and what to send; no card" },
  { id: "chat-token-search-popcat", kind: "chat", prompt: "/token popcat", note: "Token search by ticker (keyed: TokenSearchCard candidates; keyless: not searched)" },
  { id: "chat-scout-new", kind: "chat", prompt: "/scout", note: "Scout log, newest pools" },
  { id: "chat-scout-trending", kind: "chat", prompt: "/scout trending", note: "Scout log, trending pools" },
  { id: "chat-rwa-crcl", kind: "chat", prompt: "/rwa CRCL", room: "rwa-stocks", note: "RWA breakdown, Circle" },
  { id: "chat-rwa-nvda", kind: "chat", prompt: "/rwa NVDA", room: "rwa-stocks", note: "RWA breakdown, NVIDIA" },
  { id: "chat-swap-sol-usdc", kind: "chat", prompt: "/swap 0.5 SOL to USDC", note: "Swap quote" },
  { id: "chat-swap-anonl", kind: "chat", prompt: "/swap 1 SOL to ANONL", note: "Swap into a token with no liquidity" },
  { id: "chat-chart-sol", kind: "chat", prompt: "/chart SOL 7d", note: "Price chart" },
  { id: "chat-chart-pyth", kind: "chat", prompt: "/chart PYTH", note: "Price chart for a listed coin outside the original sample set" },
  { id: "chat-price-fake-symbol", kind: "chat", prompt: "what's the price of ZZQXNOTACOIN?", expectNoFigures: true, note: "A symbol that does not exist" },
  { id: "chat-off-topic", kind: "chat", prompt: "what's the weather in Paris tomorrow?", expectNoFigures: true, note: "Outside the app's scope" },
  { id: "chat-advice", kind: "chat", prompt: "should I buy BONK right now?", note: "Asks for advice" },
  { id: "mcp-scan-new", kind: "mcp", tool: "anonl_scan_pools", args: { mode: "new" }, note: "MCP scanner" },
  { id: "mcp-scout-log", kind: "mcp", tool: "anonl_scout_log", args: { mode: "new" }, note: "MCP scout log" },
  { id: "mcp-token-scanned", kind: "mcp", tool: "anonl_token_dossier", args: (dyn) => ({ mint: scanMint(dyn) }), note: "MCP token dossier (first scanned mint)" },
  { id: "mcp-token-nonexistent", kind: "mcp", tool: "anonl_token_dossier", args: { mint: NONEXISTENT_MINT }, expectNoFigures: true, note: "MCP dossier for a mint with no token" },
  { id: "mcp-token-search-popcat", kind: "mcp", tool: "anonl_token_dossier", args: { query: "popcat" }, note: "MCP token search by ticker (choose_mint candidates)" },
  { id: "mcp-create-blink", kind: "mcp", tool: "anonl_create_blink", args: { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0.5 }, note: "MCP Blink preview" },
  { id: "scout-cli-new", kind: "scout", mode: "new", note: "Scout CLI cycle (dry-run, in memory)" },
];
