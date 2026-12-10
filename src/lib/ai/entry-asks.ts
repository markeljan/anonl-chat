/**
 * Run 79: questions a judge or a first-time visitor asks that no card answers: which CoinGecko
 * endpoints the app calls, what the entry was built for, a pasted link, price alerts, following a
 * pool yourself, and which wallets work. Plus whole phrases in Spanish, French, German,
 * Portuguese and Italian read as their English follow-up about the card in view.
 *
 * Pure and client-safe. Every list here mirrors a file this lane does not own and is drift-tested
 * against it in entry-asks.test.ts.
 */

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|wait|but|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|though|now|here|exactly))?\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

export type InfoAskTopic = "endpoints" | "entry" | "link" | "alerts" | "scout_follow" | "wallets";

// ---------------------------------------------------------------------------
// CoinGecko endpoints
// ---------------------------------------------------------------------------

/**
 * One CoinGecko REST route the server calls.
 * - `route` is what the reply prints: the route as CoinGecko documents it, with `solana` where the
 *   code fixes the network and `{…}` for each remaining path parameter.
 * - `sdk` is the SDK resource module (under `@coingecko/coingecko-typescript/resources`) whose path
 *   template the route is checked against, and `fixed` the template parameters the code pins.
 * - `anchor` is the call as `file` writes it; the drift test checks it is still there.
 */
export type CoinGeckoRoute = { route: string; sdk: string; fixed?: Readonly<Record<string, string>>; anchor: string; file: string };

const SOLANA = { network: "solana" } as const;
const DOSSIER = "src/lib/coingecko/token-dossier.ts";
const RWA = "src/lib/coingecko/rwa.ts";
const NEWS = "src/lib/alpha/news-feed.ts";
const PRICE_PROXY = "src/app/api/coingecko/[...path]/route.ts";

/** The CoinGecko endpoint families the server calls. Tests check each route against the SDK and its caller. */
export const COINGECKO_ENDPOINT_FAMILIES: ReadonlyArray<{ family: string; usedFor: string; routes: ReadonlyArray<CoinGeckoRoute> }> = [
  {
    family: "Onchain pools on Solana",
    usedFor: "/scan, /scout re-checks and the pool search behind /token <name>",
    routes: [
      { route: "/onchain/pools/megafilter", sdk: "onchain/pools/megafilter", anchor: "onchain.pools.megafilter.get(", file: "src/lib/coingecko/pool-scan.ts" },
      { route: "/onchain/networks/solana/pools/multi/{addresses}", sdk: "onchain/networks/pools/multi", fixed: SOLANA, anchor: "onchain.networks.pools.multi.getAddresses(", file: "src/lib/coingecko/pool-multi.ts" },
      { route: "/onchain/search/pools", sdk: "onchain/search/pools", anchor: "onchain.search.pools.get(", file: "src/lib/coingecko/token-search.ts" },
    ],
  },
  {
    family: "Onchain token data on Solana",
    usedFor: "scan rows, the /token dossier (authorities, pools, candles, trades, holders, traders) and the tokenized-stock trade tape",
    routes: [
      { route: "/onchain/networks/solana/tokens/{address}/info", sdk: "onchain/networks/tokens/info", fixed: SOLANA, anchor: "onchain.networks.tokens.info.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/tokens/{address}/pools", sdk: "onchain/networks/tokens/pools", fixed: SOLANA, anchor: "onchain.networks.tokens.pools.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/tokens/{address}/trades", sdk: "onchain/networks/tokens/trades", fixed: SOLANA, anchor: "onchain.networks.tokens.trades.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/tokens/{address}/top_holders", sdk: "onchain/networks/tokens/top-holders", fixed: SOLANA, anchor: "onchain.networks.tokens.topHolders.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/tokens/{address}/top_traders", sdk: "onchain/networks/tokens/top-traders", fixed: { network_id: "solana" }, anchor: "onchain.networks.tokens.topTraders.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/tokens/{address}/holders_chart", sdk: "onchain/networks/tokens/holders-chart", fixed: SOLANA, anchor: "onchain.networks.tokens.holdersChart.get(", file: DOSSIER },
      { route: "/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}", sdk: "onchain/networks/pools/ohlcv", fixed: SOLANA, anchor: "onchain.networks.pools.ohlcv.getTimeframe(", file: DOSSIER },
    ],
  },
  {
    family: "Tokenized assets (RWA)",
    usedFor: "/rwa cards: the asset, its issuers, markets, tickers and charts",
    routes: [
      { route: "/rwas/issuers/list", sdk: "rwas/issuers", anchor: "rwas.issuers.getList(", file: RWA },
      { route: "/rwas/markets", sdk: "rwas/rwas", anchor: "rwas.getMarkets(", file: RWA },
      { route: "/rwas/{id}", sdk: "rwas/rwas", anchor: "rwas.getID(", file: RWA },
      { route: "/rwas/{id}/market_chart", sdk: "rwas/market-chart", anchor: "rwas.marketChart.get(", file: RWA },
      { route: "/rwas/{id}/tickers", sdk: "rwas/tickers", anchor: "rwas.tickers.get(", file: RWA },
    ],
  },
  {
    family: "Coin markets and prices",
    usedFor: "/chart, issuer-token ranking, quote-coin logos and the rate-limited price proxy",
    routes: [
      { route: "/coins/markets", sdk: "coins/markets", anchor: "coins.markets.get(", file: RWA },
      { route: "/coins/{id}/market_chart", sdk: "coins/market-chart", anchor: "`coins/${encodeURIComponent(coinId)}/market_chart`", file: "src/lib/ai/data-sources.ts" },
      { route: "/simple/price", sdk: "simple/price", anchor: '"simple/price"', file: PRICE_PROXY },
      { route: "/simple/token_price/solana", sdk: "simple/token-price", fixed: { id: "solana" }, anchor: '"simple/token_price/solana"', file: PRICE_PROXY },
    ],
  },
  {
    family: "News and trending",
    usedFor: "the alpha feed behind /alpha and /news",
    routes: [
      { route: "/news", sdk: "news", anchor: "${base}/news`", file: NEWS },
      { route: "/search/trending", sdk: "search/trending", anchor: "${base}/search/trending`", file: NEWS },
      { route: "/coins/top_gainers_losers", sdk: "coins/top-gainers-losers", anchor: "${base}/coins/top_gainers_losers?", file: NEWS },
      { route: "/onchain/networks/solana/trending_pools", sdk: "onchain/networks/trending-pools", fixed: SOLANA, anchor: 'onchain.networks.trendingPools.getNetwork("solana"', file: "src/lib/coingecko/solana.ts" },
    ],
  },
];

const CG = String.raw`(?:coin\s*gecko(?:'s)?|cg|gecko\s*terminal)`;
const ENDPOINT_NOUN = String.raw`(?:(?:api\s+)?endpoints?|apis?|api\s+(?:calls?|routes?|methods?)|routes?|calls?|data(?:\s+feeds?)?)`;
const ENDPOINTS_ASK = whole(
  [
    String.raw`(?:which|what)\s+${CG}\s+${ENDPOINT_NOUN}\s+(?:do|does|did|are|is)\s+(?:you|it|this(?:\s+app)?|the\s+app|anonl(?:\.fun)?)\s*(?:use|using|call|calling|hit|hitting|used|called|rely\s+on|built\s+on)?`,
    String.raw`(?:which|what)\s+${ENDPOINT_NOUN}\s+(?:of\s+${CG}\s+)?(?:do|does|are)\s+(?:you|it|this(?:\s+app)?|the\s+app)\s+(?:use|using|call|calling|hit)(?:\s+(?:from|of|on)\s+${CG})?`,
    String.raw`(?:which|what)\s+${CG}\s+${ENDPOINT_NOUN}(?:\s+are\s+(?:used|called))?`,
    String.raw`how\s+(?:do|does)\s+(?:you|it|this(?:\s+app)?|the\s+app)\s+use\s+(?:the\s+)?${CG}(?:\s+api)?`,
    String.raw`how\s+is\s+(?:the\s+)?${CG}(?:\s+api)?\s+used(?:\s+(?:here|in\s+(?:this|the)\s+app))?`,
    String.raw`(?:list|show|name)(?:\s+me)?\s+(?:the\s+|your\s+)?${CG}\s+${ENDPOINT_NOUN}(?:\s+you\s+(?:use|call))?`,
    String.raw`${CG}\s+${ENDPOINT_NOUN}`,
  ].join("|"),
);

export function buildEndpointsReply(): string {
  return [
    "The server calls these CoinGecko API endpoint families (Pro API, key held server-side; without a key every card is a labelled saved sample):",
    ...COINGECKO_ENDPOINT_FAMILIES.map((entry) => `- ${entry.family}: ${entry.routes.map((item) => item.route).join(", ")}. Used for ${entry.usedFor}.`),
    "Solana is the network on every onchain call. Red-flag counts, conviction scores, session splits and rankings are computed by the app from that data: App-computed — not a CoinGecko field.",
    "Data by CoinGecko API (https://www.coingecko.com).",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// What the entry was built for
// ---------------------------------------------------------------------------

/** The README's own sentence about the entry, without its markup. Drift-tested against README.md. */
export const ENTRY_TRACK = "the AI Agents track of Long Tail: a Coingecko API Hackathon on Solana (Superteam Earn)";

const ENTRY_ASK = whole(
  [
    String.raw`(?:what|which)(?:'?s|’s|\s+is|\s+was)?\s+(?:this|the|that|your)\s+hackathon(?:\s+(?:about|for|is\s+this))?`,
    String.raw`(?:is|was)\s+(?:this|it|the\s+app|anonl(?:\.fun)?)\s+(?:a\s+|an\s+)?(?:hackathon|competition|contest)\s*(?:project|entry|submission|app)?`,
    String.raw`(?:is|was)\s+(?:this|it)\s+(?:built|made)\s+for\s+a\s+(?:hackathon|competition|contest)`,
    String.raw`(?:which|what)\s+(?:hackathon|track|competition|contest|bounty)(?:\s+(?:is|was)\s+(?:this|it)(?:\s+(?:for|in|built\s+for|part\s+of|entered\s+in))?|\s+(?:are|were)\s+you\s+(?:in|part\s+of|entered\s+in|built\s+for))?`,
    String.raw`(?:are|were|is)\s+(?:you|this|it)\s+(?:part\s+of|in|entered\s+in|built\s+for|for)\s+(?:the\s+|a\s+)?(?:coin\s*gecko|superteam|long\s*tail|solana)?\s*(?:track|hackathon|bounty|competition|contest)`,
    String.raw`(?:when|what)(?:'?s|’s|\s+is)\s+the\s+(?:hackathon\s+|submission\s+)?(?:deadline|due\s+date|end\s+date)`,
    String.raw`when\s+(?:does|is)\s+(?:the\s+)?(?:hackathon|submission|judging|competition)\s*(?:end|close|due|over|finish)?`,
    String.raw`(?:what|how\s+much)(?:'?s|’s|\s+is|\s+are)\s+the\s+(?:hackathon\s+)?prizes?(?:\s+(?:pool|money))?`,
    String.raw`what\s+(?:was|is)\s+(?:this|it|the\s+app|anonl(?:\.fun)?)\s+(?:built|made|created)\s+for`,
    String.raw`who\s+(?:are|is)\s+(?:the\s+)?(?:judges?|judging(?:\s+(?:this|it))?)`,
  ].join("|"),
);

export function buildEntryReply(): string {
  return [
    `AnOnL.fun was built for ${ENTRY_TRACK}.`,
    "- What it enters: a chat desk for long-tail Solana tokens on CoinGecko data, with pool scans, token dossiers, a scout log, RWA breakdowns, charts and swap quotes as Solana Blinks, plus a Board and an MCP server for agents.",
    "- I hold no deadline, prize amount or judging detail, so I state none: the hackathon's own listing on Superteam Earn has them.",
    '- The repository README describes the entry, how to run it and what is measured. Ask "which coingecko endpoints do you use?" for the API calls behind it.',
    "Data by CoinGecko API (https://www.coingecko.com).",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// A pasted link
// ---------------------------------------------------------------------------

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']{4,300}/i;

/** True when the message holds an http(s) link. */
export function hasLink(text: string): boolean {
  return text.length <= 400 && URL_PATTERN.test(text);
}

export function buildLinkReply(): string {
  return "I don't open links, so I have read nothing at that address and can't say what is on it. For a Solana token, paste its mint address (32 to 44 base58 characters) or send /token <mint> and I'll show the dossier from CoinGecko's onchain data. Be careful with links that ask you to connect a wallet or sign: I can't check them.";
}

export const linkMintNote = (mint: string): string => `I did not open that link; I took the Solana mint ${mint.slice(0, 4)}…${mint.slice(-4)} from its address and looked that up.`;

// ---------------------------------------------------------------------------
// Price alerts, following a pool yourself
// ---------------------------------------------------------------------------

const ALERTS_ASK = whole(
  [
    String.raw`(?:(?:can|could)\s+(?:you|i)\s+|please\s+)?(?:set|create|add|make|get|put)\s+(?:up\s+)?(?:an?\s+|a\s+price\s+|me\s+an?\s+)?(?:price\s+)?(?:alert|alarm|notification|reminder)s?(?:\s+[^?.!]{1,40})?`,
    String.raw`(?:(?:can|could|will)\s+you\s+)?(?:alert|notify|ping|message|email|text)\s+me\s+(?:when|if|once|as\s+soon\s+as)\s+[^?.!]{2,50}`,
    String.raw`(?:do\s+you\s+have|are\s+there|is\s+there|does\s+(?:it|this|the\s+app)\s+have)\s+(?:any\s+)?(?:price\s+)?(?:alerts?|alarms?|notifications?)`,
    String.raw`(?:price\s+)?(?:alerts?|notifications?)`,
    String.raw`how\s+(?:do|can)\s+i\s+(?:set|get|create)\s+(?:up\s+)?(?:an?\s+)?(?:price\s+)?(?:alert|notification)s?`,
  ].join("|"),
);

export function buildAlertsReply(): string {
  return [
    "No: the app has no price alerts, and I can't watch a price or message you later. Each reply is made when you send a message, and nothing runs for you in between.",
    "- What exists instead: the scout log (/scout) records what changed between the server's own pool scans, for anyone who opens it.",
    "- The You've Got Alpha sound is an on/off sound in the page's window chrome. It is not tied to a price or a token you choose.",
    "- For the current price, send /chart SOL 7d (or another listed coin) again when you want it.",
  ].join("\n");
}

const POOL = String.raw`(?:a\s+pool|pools?|a\s+token|tokens?|it|this|that|one|them|my\s+own(?:\s+pools?)?|the\s+(?:first|second|third|last)\s+(?:one|pool))`;
const SCOUT_FOLLOW_ASK = whole(
  [
    String.raw`(?:can|could|may)\s+i\s+(?:follow|watch|track|add|pick|choose|pin|save)\s+${POOL}(?:\s+(?:myself|too|to\s+(?:the|my)\s+(?:scout(?:\s+log)?|watch\s*list|list)))*`,
    String.raw`how\s+(?:do|can)\s+i\s+(?:follow|watch|track|add|pin)\s+${POOL}(?:\s+(?:myself|to\s+(?:the|my)\s+(?:scout(?:\s+log)?|watch\s*list|list)))*`,
    String.raw`(?:stop|start|quit)\s+(?:following|watching|tracking)\s+${POOL}`,
    String.raw`(?:unfollow|unwatch|untrack)\s+${POOL}`,
    String.raw`(?:follow|watch|track)\s+${POOL}\s+for\s+me`,
    String.raw`(?:remove|drop|delete)\s+${POOL}\s+from\s+(?:the|my)\s+(?:scout(?:\s+log)?|watch\s*list|list)`,
    String.raw`add\s+${POOL}\s+to\s+(?:the|my)\s+(?:scout(?:\s+log)?|watch\s*list|list)`,
    String.raw`(?:do\s+you\s+have|is\s+there|can\s+i\s+(?:have|make|get))\s+(?:a|my\s+own)\s+watch\s*list`,
    String.raw`(?:my\s+)?watch\s*list`,
  ].join("|"),
);

export function buildScoutFollowReply(): string {
  return [
    "No: there is no personal watchlist. Nobody (you, I or an agent) can add a pool to the scout log, remove one or stop it being followed.",
    "- The scout follows pools by its own rule, from the server's own scans, and its log is the same for every visitor.",
    "- Nothing runs for you between your messages, so I can't follow a pool for you either.",
    '- To look at one pool again, send /token <mint> when you want it. Ask "how often does it run?" after /scout for the scout\'s cadence.',
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Which wallets work
// ---------------------------------------------------------------------------

/** What the Privy provider is configured with. Drift-tested against the wallet bridge. */
export const PRIVY_WALLET_CONFIG = {
  walletChainType: "solana-only",
  loginMethods: ["wallet", "email"],
  embeddedCreateOnLogin: "users-without-wallets",
} as const;

const WALLET_BRAND = String.raw`(?:phantom|solflare|backpack|metamask|ledger|trust\s*wallet|coinbase(?:\s+wallet)?|okx(?:\s+wallet)?|glow|jupiter(?:\s+wallet)?|rabby|trezor|exodus|magic\s*eden(?:\s+wallet)?|wallet\s*connect)`;
const WALLETS_ASK = new RegExp(
  String.raw`^\s*${LEAD}(?:` +
    [
      String.raw`(?:which|what)\s+wallets?\s+(?:should|can|do|could|would)\s+(?:i|we|you)\s+(?:use|get|pick|choose|need|recommend|connect|support)(?:\s+(?:here|for\s+(?:this|it|solana)|with\s+(?:this|it)))?`,
      String.raw`(?:which|what)\s+wallets?\s+(?:are|is)\s+(?:supported|accepted|compatible|best|recommended|allowed)(?:\s+here)?`,
      String.raw`(?:which|what)\s+wallets?\s+(?:work|works)(?:\s+(?:here|with\s+(?:this|it|the\s+app)))?`,
      String.raw`(?:what|which)(?:'?s|’s|\s+is)\s+the\s+best\s+wallet(?:\s+(?:for\s+(?:this|it|solana)|to\s+use(?:\s+here)?))?`,
      String.raw`(?:is|are)\s+(?<brand1>${WALLET_BRAND})\s+(?:supported|ok|okay|fine|accepted|compatible|allowed|working)(?:\s+here)?`,
      String.raw`(?:do|does)\s+(?:you|it|this|the\s+app)\s+(?:support|accept|work\s+with|take)\s+(?<brand2>${WALLET_BRAND})`,
      String.raw`can\s+i\s+(?:use|connect|log\s*in\s+with|sign\s+in\s+with)\s+(?:my\s+)?(?<brand3>${WALLET_BRAND})(?:\s+(?:wallet|here))*`,
      String.raw`(?:does|will)\s+(?<brand4>${WALLET_BRAND})\s+work(?:\s+(?:here|with\s+(?:this|it)))?`,
      String.raw`supported\s+wallets?`,
    ].join("|") +
    String.raw`)${TAIL}`,
  "i",
);

/** The wallet brand a "is phantom supported?" ask names, in the message's own spelling; null for a general ask. */
export function walletBrandAsked(text: string): string | null {
  const groups = WALLETS_ASK.exec(text)?.groups;
  const brand = groups?.brand1 ?? groups?.brand2 ?? groups?.brand3 ?? groups?.brand4;
  return brand ? brand.toLowerCase().replace(/\s+/g, " ") : null;
}

export function buildWalletsReply(brand: string | null): string {
  const named = brand
    ? `I can't confirm ${brand} from here: the app keeps no list of wallet brands. It works if it is a Solana wallet and appears in the Privy sign-in window on your device.`
    : "I don't recommend one wallet over another: the app keeps no list of wallet brands and ranks none.";
  return [
    named,
    `- Sign-in goes through Privy, set to Solana only (${PRIVY_WALLET_CONFIG.walletChainType}), with two ways in: ${PRIVY_WALLET_CONFIG.loginMethods.join(" and ")}.`,
    "- Wallet: connect an external Solana wallet you already have, picked from the list Privy shows. A wallet that is not a Solana wallet won't work.",
    "- Email: sign in with email, and an embedded Solana wallet is created for you if you have none.",
    "- No wallet is needed for scans, dossiers, charts, RWA cards or quote previews. A wallet is needed to sign a swap, claim rewards, use daily credits or pay for an unlock.",
    "Whichever you use, the chat never asks for a seed phrase or private key. Not a recommendation.",
  ].join("\n");
}

/** "which coingecko endpoints do you use?", "what is this hackathon?", "set an alert at 200", "which wallet should i use?". */
export function parseInfoAsk(text: string): InfoAskTopic | null {
  if (text.length > 90) return null;
  if (ENDPOINTS_ASK.test(text)) return "endpoints";
  if (ENTRY_ASK.test(text)) return "entry";
  if (WALLETS_ASK.test(text)) return "wallets";
  if (ALERTS_ASK.test(text)) return "alerts";
  return SCOUT_FOLLOW_ASK.test(text) ? "scout_follow" : null;
}

// ---------------------------------------------------------------------------
// A whole phrase in another language, read as its English follow-up
// ---------------------------------------------------------------------------

const PRICE = ["how much is it?"];
const UNLOCK = ["how do i unlock it?"];
const VERIFIED = ["who verified it?"];
/** "is it safe?" where a token is in view; after a Raw Bin drop, whether anyone vouched for it. */
const SAFE = ["is it safe?", "is it verified?"];
/** "c'est quoi exactement?", "est-ce que mon solde est privé?": asked of the vault card. */
const WHAT = ["what is it?"];
const PRIVATE = ["is my balance private?", "is it private?"];

/** Accents removed, lower case, punctuation dropped. Each is a whole message, never part of one. */
const FOREIGN_PHRASES: Readonly<Record<string, readonly string[]>> = {
  // Spanish
  "cuanto cuesta": PRICE, "cuanto vale": PRICE, "cuanto es": PRICE, "que precio tiene": PRICE, "cual es el precio": PRICE,
  "como lo desbloqueo": UNLOCK, "como se desbloquea": UNLOCK, "como desbloquearlo": UNLOCK, "como lo abro": UNLOCK,
  "quien lo verifico": VERIFIED, "quien lo ha verificado": VERIFIED, "quien lo reviso": VERIFIED, "esta verificado": VERIFIED,
  "es seguro": SAFE, "es fiable": SAFE,
  "que es": WHAT, "que es esto": WHAT, "que es exactamente": WHAT, "que es esto exactamente": WHAT,
  "es privado mi saldo": PRIVATE, "mi saldo es privado": PRIVATE, "es privado": PRIVATE, "mi saldo esta oculto": PRIVATE,
  // French
  "combien ca coute": PRICE, "combien coute t il": PRICE, "c'est combien": PRICE, "quel est le prix": PRICE,
  "comment le debloquer": UNLOCK, "comment je le debloque": UNLOCK, "comment le deverrouiller": UNLOCK, "comment l'ouvrir": UNLOCK,
  "qui l'a verifie": VERIFIED, "qui l'a valide": VERIFIED, "est il verifie": VERIFIED, "est ce verifie": VERIFIED,
  "est ce sur": SAFE, "est il sur": SAFE, "c'est sur": SAFE, "est ce fiable": SAFE,
  "c'est quoi": WHAT, "c'est quoi exactement": WHAT, "qu'est ce que c'est": WHAT, "qu'est ce que c'est exactement": WHAT,
  "est ce que mon solde est prive": PRIVATE, "mon solde est il prive": PRIVATE, "mon solde est prive": PRIVATE, "est ce prive": PRIVATE, "c'est prive": PRIVATE,
  // German
  "wie viel kostet es": PRICE, "wieviel kostet es": PRICE, "was kostet es": PRICE, "was kostet das": PRICE, "wie teuer ist es": PRICE,
  "wie entsperre ich es": UNLOCK, "wie schalte ich es frei": UNLOCK, "wie offne ich es": UNLOCK, "wie kann ich es entsperren": UNLOCK,
  "wer hat es verifiziert": VERIFIED, "wer hat es gepruft": VERIFIED, "wer hat es uberpruft": VERIFIED, "ist es verifiziert": VERIFIED,
  "ist es sicher": SAFE, "ist das sicher": SAFE,
  "was ist das": WHAT, "was ist das genau": WHAT, "was genau ist das": WHAT,
  "ist mein guthaben privat": PRIVATE, "ist mein kontostand privat": PRIVATE, "ist mein saldo privat": PRIVATE, "ist es privat": PRIVATE, "ist das privat": PRIVATE,
  // Portuguese
  "quanto custa": PRICE, "qual e o preco": PRICE, "qual o preco": PRICE,
  "como desbloqueio": UNLOCK, "como eu desbloqueio": UNLOCK, "como desbloquear": UNLOCK, "como faco para desbloquear": UNLOCK,
  "quem verificou": VERIFIED, "quem o verificou": VERIFIED, "quem verificou isso": VERIFIED, "foi verificado": VERIFIED,
  "e seguro": SAFE, "isso e seguro": SAFE,
  "o que e isso": WHAT, "o que e isto": WHAT, "o que e isso exatamente": WHAT, "o que e exatamente": WHAT,
  "meu saldo e privado": PRIVATE, "o meu saldo e privado": PRIVATE, "e privado": PRIVATE, "isso e privado": PRIVATE,
  // Italian
  "quanto costa": PRICE, "qual e il prezzo": PRICE, "quanto viene": PRICE,
  "come lo sblocco": UNLOCK, "come si sblocca": UNLOCK, "come sbloccarlo": UNLOCK, "come posso sbloccarlo": UNLOCK,
  "chi l'ha verificato": VERIFIED, "chi lo ha verificato": VERIFIED, "e verificato": VERIFIED, "e stato verificato": VERIFIED,
  "e sicuro": SAFE,
  "che cos'e": WHAT, "cos'e": WHAT, "che cosa e": WHAT, "cos'e esattamente": WHAT, "che cos'e esattamente": WHAT,
  "il mio saldo e privato": PRIVATE, "e privato": PRIVATE,
};

const fold = (text: string): string =>
  text
    .toLowerCase()
    .replace(/’/g, "'")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[¿¡?!.,;:-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The English follow-ups a whole message can stand for ("cuanto cuesta?" is "how much is it?"),
 * in the order to try; empty when it is none. Used only when the message itself resolved to
 * nothing, and kept only when an English form resolves to a follow-up about the card in view.
 */
export function translateCardPhrase(text: string): readonly string[] {
  if (text.length > 40) return [];
  const folded = fold(text);
  return Object.prototype.hasOwnProperty.call(FOREIGN_PHRASES, folded) ? FOREIGN_PHRASES[folded] : [];
}
