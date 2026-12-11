/**
 * Follow-up questions that only make sense with the conversation: "the second one" after a pool
 * scan, "which of those is the safest?", "and over 30 days?" after a chart.
 *
 * Pure and client-safe. The history is what the browser sent back, so it is untrusted input: from
 * it this module takes only (1) the row order and token mints of the most recent scan, each mint
 * validated as a Solana address, (2) that scan's mode ("new" | "trending"), and (3) the symbol of
 * the most recent chart, accepted only when the server's own symbol table knows it, (4) the mint of
 * the most recent token dossier, validated the same way, (5) the two symbols of the most recent swap
 * quote, each accepted only when the server's swap table knows it, (6) the asset id of the most
 * recent RWA card, accepted only when it is a tracked asset, (7) the scout log's mode, and (8) the
 * item id and coin symbol of the most recent alpha card: the id is only compared with the ids in the
 * server's own feed, and the symbol is accepted only when the server's swap table knows it. No
 * figure, name, flag or tag is read from the history; the answer is built from the server's own lookup.
 */
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { detectChatIntent, distinctKnownSymbols, isSuperlativeOnlyScanAsk, knownChartCoin, namedRwaAssetId, type ParsedChatIntent } from "./intent";
import {
  isBinDropHereAsk,
  isBinModeratorAsk,
  isPriceWithoutChartAsk,
  isScanFilterAsk,
  isScanLimitAsk,
  isScoutScorecardAsk,
  isScoutWrongCallsAsk,
  isTradeTapeAsk,
  parseBadSwapAmount,
  swapQuoteNotes,
  isReverseSwapAsk,
  parseReceiveAmountOrder,
  parseSellOrder,
  usdRetryAfterCurrencyAsk,
  type SellRefusal,
  hasRecapArgument,
  isScanCountArgument,
  untrackedRwaArgument,
  type SlashNote,
  type SwapQuoteNote,
  parseDeskAsk,
  parseUsdAmountChange,
  parseUsdSwapAsk,
  rwaPairNamed,
  stripOtherChain,
  swapSymbolsNamed,
  type BadSwapAmount,
  type DeskAskTopic,
  type ScanNote,
} from "./desk-asks";
import {
  discoveryScanMode,
  isAlphaBullishAsk,
  isAlphaLatestAsk,
  isAlphaSummaryAsk,
  isFlagMeaningAsk,
  isRwaShareAsk,
  isScoutWrongAsk,
  parseDiscoveryAsk,
  parsePlainAsk,
  parseUsdValueAsk,
  type DiscoveryAsk,
  type PlainAskTopic,
} from "./discovery-asks";
import { foldFullWidth, isSwapCoinWord, listedSymbolForMint } from "./number-text";
import { buildFollowupReply, isHostileOrOffTopic, parseChartTimeframe, SUPPORTED_CHART_TIMEFRAMES, withEnglishTimeUnits, type ChartTimeframe } from "./free-text-rules";
import { POOL_SCAN_MAX_ROWS, type PoolScanMode } from "./pool-scan-card";
import { SWAP_ASSETS, isTrackedRwaTicker } from "./swap-assets";
import { extractSolanaMint, isValidSolanaMint } from "./token-dossier-card";
import {
  isClaimAsk,
  isGetSomeAsk,
  isSafetyCompareAsk,
  isShareAsk,
  isUnlockAsk,
  namesAnonlToken,
  parseDossierFactAsk,
  parseRwaCardAsk,
  type FeatureHelpTopic,
  type RwaCardAsk,
} from "./how-to-follow-ups";
import { isBecomeOneAsk, isStartHelpAsk, isToolsAsk, type AppAskTopic } from "./app-asks";
import { readBlinkOutput } from "./blink-quote";
import { isAlphaScoreTerm, isAnonlTokenAsk, isBlinkWhatAsk, isRosterAsk, isUnnamedTokenTrustAsk, parseGlossaryAsk, type LabelAskTopic } from "./glossary-asks";
import { isNyseSplitWhatAsk, parseFirstAsk, parseRwaNamedAsk, type FirstAskTopic, type RwaFirstAsk } from "./rwa-asks";
import {
  fixFollowUpTypos,
  isAlphaNextAsk,
  isAlphaScoreAsk,
  isBuySomeAsk,
  isRwaIssuersAsk,
  launchSymbolInView,
  parseCompareToAsk,
  parseLaunchViewAsk,
  parseRecapSampleAsk,
  type ChartMissingField,
  type LaunchViewAsk,
  type RecapSampleAsk,
} from "./more-card-asks";
import { hasLink, parseInfoAsk, translateCardPhrase, walletBrandAsked, type InfoAskTopic } from "./entry-asks";
import { isBuyQuestion, isChainLookupFollowUp, isRwaHoursAsk, isRwaRealAsk, isSwapCostAsk, isVaultWhatAsk, otherProductNamed, parseChainLookupAsk, parseJudgeAsk, type ChainLookupKind, type JudgeAskTopic } from "./judge-asks";
import { isAlphaPreviousAsk, parseBinPayAsk, parseRwaIssuerFocus, translateFollowUpPhrase, type BinPayAsk } from "./nav-asks";
import {
  isCallCostAsk,
  isChartWhyAsk,
  isScanAgainAsk,
  isScanMoreAsk,
  nextChartWindow,
  parseChartZoomAsk,
  parseDossierHeldAsk,
  parsePayAssetNeedAsk,
  parseSwapAsk,
  type ChartZoom,
  type DossierHeldAsk,
  type PayAsset,
  type SwapAsk,
  type SwapInView,
} from "./view-asks";
import {
  detectReferralAsk,
  isAlphaCiteInBlinkAsk,
  isAlphaRealAsk,
  isFirstAlphaSourceAsk,
  parseBareReferralAsk,
  parseBinAsk,
  parseScoutAsk,
  type BinAsk,
  type ReferralAsk,
  type ScoutAsk,
} from "./context-asks";
import { isWalletRecapAsk, parseForeignScanAsk, parseLaunchAsk, parseVaultAsk, type LaunchAsk, type VaultAsk } from "./feature-follow-ups";
import {
  CARD_VIEW_BY_TYPE,
  isAlphaBornAsk,
  isCardRealAsk,
  isCardWhatAsk,
  isChartRangeAsk,
  isCiteMeaningAsk,
  isDropAlphaAsk,
  isNameAsk,
  isScanAgesAsk,
  parseCardLiveAsk,
  parseDossierViewAsk,
  parseFirstPhrase,
  type CardInView,
  type CardLiveView,
} from "./card-view-asks";
import {
  chartCompareNamesWindow,
  isChartCompareAsk,
  parseNyseSplitAsk,
  type NyseSplitAsk,
  parseDossierFieldAsk,
  parseScanCompareAsk,
  parseScanFilterAsk,
  parseScanModeAsk,
  type DossierField,
  type ScanFilter,
} from "./card-follow-ups";

export type ScanRankDirection = "fewest_flags" | "most_flags";
/** A CoinGecko row field the scan can be ordered by: pool age, liquidity, 24h volume or holder count. */
export type ScanSortMetric = "newest" | "oldest" | "most_liquid" | "least_liquid" | "most_volume" | "least_volume" | "most_holders" | "fewest_holders";
/** Which card "it" pointed at when an order was resolved to a listed symbol. */
export type SymbolSwapSource = "dossier" | "rwa" | "chart" | "alpha" | "swap";
export type AlphaItemAspect = "about" | "source";
export type TokenAskAspect = "holders" | "safety" | "dossier" | "quote" | "traders" | "age" | "top_holder" | "concentration";
export type ScoutMoveDirection = "any" | "down" | "up";
export type ScoutMoveMetric = "price" | "liquidity";
/** Which row of the scout log an ask picks out: its largest measured move, or its newest finding. */
export type ScoutPick = { kind: "move"; direction: ScoutMoveDirection; metric: ScoutMoveMetric | null } | { kind: "newest_finding" };
export type ScoutRowAction = "dossier" | "quote";

export type ChatFollowUp =
  /** "the second one", "#2", "inspect the third": the dossier for that row's mint. */
  | { type: "scan_row"; row: number; mint: string; foreign?: true }
  /** A row the most recent scan does not have, or one without a token mint. */
  | { type: "scan_row_missing"; row: number | "last"; reason: "no_such_row" | "no_mint"; foreign?: true }
  /** "which of those is the safest?": a ranking from the server's own scan. */
  | { type: "scan_rank"; direction: ScanRankDirection; mode: PoolScanMode; shownMints: Array<string | null>; foreign?: true }
  /** "and over 30 days?": the most recent chart's coin at the asked window. */
  | { type: "chart_timeframe"; coinId: string; symbol: string }
  /** "quote the second one", "buy #2": a read-only Jupiter quote preview for that row's mint. */
  | { type: "scan_row_quote"; row: number; mint: string; amountSol: number | null }
  /** "who holds it?", "is it safe?", "quote it" after a token dossier: answered from that mint's dossier. */
  | {
      type: "token_ask";
      aspect: TokenAskAspect;
      mint: string;
      amountSol: number | null;
      /** The ask was to sell: the preview quotes SOL into the token only, and the reply says so. */
      sellAsked?: boolean;
      /** The ask named an amount in a unit other than SOL: the preview's default size is used, and the reply says so. */
      amountNotSol?: boolean;
    }
  /** "chart it" after the dossier of a token the chart table does not list. */
  | { type: "token_chart_unlisted"; mint: string }
  /** "which one moved the most?" after a scout log: the largest then-vs-now change the scout measured. */
  | { type: "scout_move"; mode: PoolScanMode; direction: ScoutMoveDirection; metric?: ScoutMoveMetric | null }
  /** "what's the newest finding?" after a scout log: the first entry of the server's own log. */
  | { type: "scout_newest"; mode: PoolScanMode }
  /**
   * "inspect the first one", "quote the second one" after a scout log: that row of the server's
   * own log. `shownMint` is the mint the page's card had at that row (a validated address, or null).
   */
  | { type: "scout_row"; mode: PoolScanMode; row: number | "last"; shownMint: string | null; action: ScoutRowAction; amountSol: number | null }
  /** "inspect it", "quote it" straight after a scout ranking: the row the server's log ranks the same way. */
  | { type: "scout_named"; mode: PoolScanMode; pick: ScoutPick; action: ScoutRowAction; amountSol: number | null }
  /** A how-to or cost question about the card just above (vault, launch, Raw Bin, recap) or about getting $ANONL. */
  | { type: "feature_help"; topic: FeatureHelpTopic }
  /** "which is safer?" between two listed coins: no ranking, and where each one's dossier is. */
  | { type: "safety_compare"; symbols: string[] }
  /** "which issuer has the most holders?", "show me the trades" after an RWA card. */
  | { type: "rwa_card_ask"; assetId: string; ask: RwaCardAsk }
  /** "cite the second one" after the alpha card: it shows one item; what its cite button does. */
  | { type: "alpha_cite"; row: number | "last" | null }
  /** "make it 2 sol" after a swap quote: the same pair at the new amount. */
  | { type: "swap_amount"; inputSymbol: string; outputSymbol: string; amount: number }
  /** "which issuer is biggest?" after an RWA card: that asset's largest issuer token by market cap. */
  | { type: "rwa_top_issuer"; assetId: string }
  /** "and who gets it?" after a fee question: who the swap fee is split between. */
  | { type: "fee_split" }
  /** "which is the newest?", "which is the most liquid?": the server's own scan ordered by that row field. */
  | { type: "scan_sort"; metric: ScanSortMetric; mode: PoolScanMode; shownMints: Array<string | null>; foreign?: true; define?: "liquidity" | "volume" }
  /** "quote it" after an RWA card, a chart or an alpha card, "swap it for usdc" after a listed token's dossier: the usual swap answer for that listed symbol. */
  | { type: "symbol_swap"; symbol: string; inputSymbol: string; outputSymbol: string; amount: number | null; source: SymbolSwapSource }
  /** "tell me more about the first one", "who posted it?" after an alpha card: that item, looked up in the server's own feed. */
  | { type: "alpha_item"; itemId: string; aspect: AlphaItemAspect }
  /** "build a blink from it" after an alpha card naming no listed coin: what the card's cite button does. */
  | { type: "alpha_cite_help" }
  /** "why did it move?" after the recap card: what that card is. */
  | { type: "recap_explain" }
  /** "how much does it cost?" after an agent sign-up or session-key question: the Board posting rules. */
  | { type: "post_cost" }
  /** "how do I become one?" after a moderator question: what a person can do today. */
  | { type: "app_ask"; topic: AppAskTopic }
  /** "which ones have mint authority?", "only the ones above 50k liquidity": the server's own scan, filtered. */
  | { type: "scan_filter"; filter: ScanFilter; mode: PoolScanMode; shownMints: Array<string | null> }
  /** "compare the first two": two rows of the server's own scan, field by field. */
  | { type: "scan_compare"; rows: [number, number]; mode: PoolScanMode; shownMints: Array<string | null> }
  /** "what about new ones?" straight after a scan: the scan in the mode asked for. */
  | { type: "scan_mode"; mode: PoolScanMode; previous: PoolScanMode }
  /** "what is the market cap?", "fdv?", "price?" after a token dossier: that figure of that mint's dossier. */
  | { type: "dossier_field"; field: DossierField; mint: string }
  /** "what is the nyse session split?" with an RWA card in view: that card's asset, never the default one. */
  | { type: "rwa_nyse_split"; assetId: string; ask?: NyseSplitAsk }
  /** "is it private?", "how do i withdraw?" after the vault card. */
  | { type: "vault_ask"; ask: VaultAsk }
  /** "who gets the fees?", "what happens after i launch?" after the launch card. */
  | { type: "launch_ask"; ask: LaunchAsk }
  /** "who verified it?", "is it encrypted?" after the Raw Bin card. */
  | { type: "bin_ask"; ask: BinAsk }
  /** "how do i pay for it?", "pay with credits", "what do i get after paying?", "can i get a refund?" after the Raw Bin card. */
  | { type: "bin_pay"; ask: BinPayAsk }
  /** "which coingecko endpoints do you use?", "what is this hackathon?", a link with no mint, "set an alert at 200", "which wallet should i use?". */
  | { type: "info_ask"; topic: InfoAskTopic; brand?: string }
  /** A pasted link whose address holds a Solana mint: the dossier of that mint, the link itself unopened. */
  | { type: "link_mint"; mint: string }
  /** A judge-style question about the app: what it is for, how it differs, whether to trust the flags, how to run it. */
  | { type: "judge_ask"; topic: JudgeAskTopic; name?: string }
  /** "what's trending on solana", "top gainers today", "find me a gem": the scan, with what the list is. */
  | { type: "discovery_scan"; ask: DiscoveryAsk | "scan"; mode: PoolScanMode; notes?: ScanNote[] }
  /** "swap $50 of sol to bonk": the dollars are turned into the coin paid with at the server's price. */
  | { type: "usd_swap"; inputSymbol: string; outputSymbol: string; usd: number }
  /** A dollar amount with no coin the desk can read: no quote. */
  | { type: "usd_swap_refused"; usd: number }
  /** "/swap 0", "-1", "1e9", "buy 1k bonk", "sell half my sol": no quote, and why. */
  /** A swap quote with a line before it: the default amount was used, or slippage cannot be set from the chat. */
  | { type: "swap_notes"; notes: SwapQuoteNote[] }
  /** "buy 5 usdc with sol": the amount counts the coin received; converted to an amount paid, or refused. */
  | { type: "receive_swap"; amount: number; receiveSymbol: string; paySymbol: string }
  /** "reverse it" straight after a swap quote: the same pair the other way, at the default amount. */
  | { type: "swap_reverse"; inputSymbol: string; outputSymbol: string }
  /** "swap 1 usdc to <address>": an address the desk does not list and the SOL-in preview cannot quote. */
  | { type: "swap_mint_unlisted"; mint: string }
  /** "sell sol for 100 sol", "sell sol for 100", "sell sol at 100 usdc": no quote, and why. */
  | { type: "sell_refused"; reason: SellRefusal; amount: number; paySymbol: string; receiveSymbol: string | null }
  /** "sell sol for 100 pepe": a word the desk does not list was named as a coin; no card for another coin. */
  | { type: "swap_unlisted"; word: string }
  /** "ok $20 then" after an ask in another currency that named one coin: the dollars as an amount of it. */
  | { type: "usd_of_coin"; symbol: string; usd: number }
  /** A slash command whose argument the desk does not use: the usual reply after one sentence saying so. */
  | { type: "slash_note"; note: SlashNote }
  | { type: "swap_amount_refused"; reason: BadSwapAmount; raw: string; pair: { inputSymbol: string; outputSymbol: string } | null }
  /** Questions of run 82 answered in words (developer asks, credits, lost funds, the model, small talk). */
  | { type: "desk_ask"; topic: DeskAskTopic }
  /** "show me the scorecard" after a scout log. */
  | { type: "scout_scorecard"; mode: PoolScanMode }
  /** "price of sol, no chart": the price read in words, with no card. */
  | { type: "price_only"; coinId: string; symbol: string }
  /** "spy vs qqq": the first asset's card, with a line naming the other. */
  | { type: "rwa_compare"; shown: string; other: string }
  /** "how much is 5 sol in usd": the amount times the price the server loads. */
  | { type: "usd_value"; coinId: string; symbol: string; amount: number }
  /** A question answered in words from the app's own constants (trust, builders, secrets, rooms). */
  | { type: "plain_ask"; topic: PlainAskTopic }
  /** "has it ever been wrong?" after a scout log. */
  | { type: "scout_wrong"; mode: PoolScanMode }
  /** "can i buy 1 share?" after an RWA card. */
  | { type: "rwa_share"; assetId: string }
  /** "whats the latest on solana" in #alpha-desks: the news card. */
  | { type: "alpha_latest"; symbol: string | null; topic: string }
  /** "summarize the first one", "is this bullish?" after an alpha card. */
  | { type: "alpha_restate"; itemId: string; ask: "summary" | "bullish" }
  /** A pasted transaction signature or wallet address: nothing is looked up, and the reply says so. */
  | { type: "chain_lookup"; kind: ChainLookupKind; address: string | null }
  /** "what would i pay on this swap?" with a swap quote in view: the fee config's fee and the network fee, in words. */
  | { type: "swap_cost"; swap: SwapInView | null }
  /** "what is it exactly?" with the vault card in view. */
  | { type: "vault_what" }
  /** "is this real stock?" with an RWA card in view. */
  | { type: "rwa_real"; assetId: string }
  /** "can i buy tesla here?": a yes/no question with no amount, answered in words before any quote. */
  | { type: "buy_question"; inputSymbol: string; outputSymbol: string }
  /** "which ones are on solana?" after an RWA card. */
  | { type: "rwa_solana_issuers"; assetId: string }
  /** "previous", "back" with the alpha card in view. */
  | { type: "alpha_previous"; itemId: string }
  /** "why was it held?", "how often does it run?" after the scout log, or naming the scout. */
  | { type: "scout_ask"; ask: ScoutAsk; mode: PoolScanMode }
  /** "is that news real?" about the alpha item in view. */
  | { type: "alpha_real"; itemId: string }
  /** "cite it in a blink": a Blink is built only when a source is really cited. */
  | { type: "alpha_cite_blink"; itemId: string }
  /** "can i refer myself?", "where is my link?", "how much have i earned?". */
  | { type: "referral_ask"; ask: ReferralAsk }
  /** "show my wallet recap", "recap for <address>": the recap is a sample, never a wallet's. */
  | { type: "recap_wallet" }
  /** "compare them" with two charts in view: both coins over one window. */
  | { type: "chart_compare"; coins: [{ coinId: string; symbol: string }, { coinId: string; symbol: string }]; timeframe: ChartTimeframe | null; windowAsked?: boolean }
  /** "what is the slippage?", "why is there no route?", "who gets the fee?" about the swap quote in view: words only, never a new quote. */
  | { type: "swap_ask"; ask: SwapAsk; swap: SwapInView | null }
  /** "is the dev wallet selling?", "is liquidity locked?" after a token dossier: what it holds instead. */
  | { type: "dossier_held"; ask: DossierHeldAsk; mint: string }
  /** "zoom out", "longer", "zoom in" after a chart: the same coin at the next window (`to` null at the end of the list). */
  | { type: "chart_zoom"; coinId: string; symbol: string; zoom: ChartZoom; from: ChartTimeframe; to: ChartTimeframe | null }
  /** "why did it drop?", "why is it up?" after a chart: the usual "why is X moving" answer for that coin and window. */
  | { type: "chart_why"; coinId: string; symbol: string; timeframe: ChartTimeframe }
  /** "show me more" after a scan: a scan has one page. */
  | { type: "scan_more"; mode: PoolScanMode; shownRows: number }
  /** "what does a call cost?" after a payments question: the x402 prices. */
  | { type: "payments_focus"; focus: "x402_cost" }
  /** "do i need usdc?", "can i pay with sol?": the payment rails, never a price chart. */
  | { type: "pay_asset"; asset: PayAsset }
  /** "how do i buy it?", "what is the price?", "who made this token?" after the launch card: it is a plan preview. */
  | { type: "launch_view"; ask: LaunchViewAsk; symbol: string | null }
  /** "who issues it?" after an RWA card: the issuer tokens the snapshot holds. */
  | { type: "rwa_issuers"; assetId: string }
  /** "more", "next" after the alpha card: the item after it in the server's own feed. */
  | { type: "alpha_next"; itemId: string }
  /** "what does the score mean?" after the alpha card. */
  | { type: "alpha_score"; itemId: string }
  /** "what is the market cap?" after a chart: a chart holds a price series only. */
  | { type: "chart_field_missing"; symbol: string; field: ChartMissingField }
  /** "which trade made the most?", "is this my real wallet?" after the recap card: it is one sample. */
  | { type: "recap_sample"; ask: RecapSampleAsk }
  /** "what does unconfirmed mean", "what is the $ANONL token", "who is here", "is this token a rug" with no card in view: words only. */
  | { type: "label_ask"; topic: LabelAskTopic }
  /** "what is a blink", "what is a solana action": what a Blink is here, then an example swap card. */
  | { type: "blink_what" }
  /** "is CRCL the real stock", "who issues tokenized nvidia", "is gold on solana": the answer in words, then that asset's card. */
  | { type: "rwa_first"; ask: RwaFirstAsk; assetId: string }
  /** "what is an rwa", "is the stock market open", "how much does it cost", "what is the scout": words only, nothing fetched. */
  | { type: "first_ask"; topic: FirstAskTopic }
  /** "what is this", "what am i looking at" with a card in view: what that card is. */
  | { type: "card_what"; card: CardInView; scanMode?: PoolScanMode }
  /** "is this real", "is this a real token" with the launch, Raw Bin or swap card in view. */
  | { type: "card_real"; view: { card: "launch"; symbol: string | null } | { card: "bin" } | { card: "swap"; swap: SwapInView } }
  /** "is it live", "is this data live" with a card in view: that card's freshness, re-read by the server. */
  | { type: "card_live"; view: CardLiveView }
  /** "why is it red", "what does this number mean" with a dossier in view. */
  | { type: "dossier_look"; ask: "red"; mint: string }
  /** "what does this number mean" with a scan or a dossier in view: the chat cannot see which one. */
  | { type: "card_numbers"; card: "scan" | "dossier" }
  /** "what is the high", "what is the low" with a chart in view. */
  | { type: "chart_range"; coinId: string; symbol: string; timeframe: ChartTimeframe }
  /** "what does anonl stand for", "why is it called anonl": the app does not say. */
  | { type: "name_ask" }
  /** "what is an alpha-born token": a launch plan made from a cited alpha item. */
  | { type: "alpha_born" }
  /** "how do i drop alpha": the Raw Bin and a Board post. */
  | { type: "drop_alpha" }
  /** "what is the launchpad": the launch-plan explanation, no card. */
  | { type: "launchpad_what" }
  /** "que es esto", "waht is this" as a first message: the capability reply, in English. */
  | { type: "capabilities"; foreign?: true }
  /** Nothing earlier in the chat for the ask to point to. */
  | { type: "unresolved"; missing: "scan" | "chart" | "context" | "row" | "token" };

/** The shape of a chat message as far as this module reads it. */
export interface FollowUpHistoryMessage {
  role: string;
  parts?: ReadonlyArray<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The card a history part carries, from a server data part or a completed tool call. */
function partCard(part: unknown): { cardType: string; props: unknown } | null {
  if (!isRecord(part) || typeof part.type !== "string") return null;
  if (part.type === "data-pool-scan") return { cardType: "PoolScanCard", props: part.data };
  if (part.type === "data-token-search") return { cardType: "TokenSearchCard", props: part.data };
  if (part.type === "data-scout-log") return { cardType: "ScoutLogCard", props: part.data };
  if (part.type === "data-token-dossier") return { cardType: "TokenDossierCard", props: part.data };
  if (part.type === "data-blink-quote") return { cardType: "BlinkSwapCard", props: part.data };
  const carrier =
    part.type === "data-card-evidence" ? part.data : part.type.startsWith("tool-") && part.state === "output-available" ? part.output : null;
  if (!isRecord(carrier) || typeof carrier.cardType !== "string") return null;
  return { cardType: carrier.cardType, props: carrier.props };
}

/** Every card in the assistant turns, newest first. */
function* cardsNewestFirst(messages: ReadonlyArray<FollowUpHistoryMessage>): Generator<{ cardType: string; props: unknown }> {
  for (let m = messages.length - 1; m >= 0; m -= 1) {
    const message = messages[m];
    if (message.role !== "assistant" || !Array.isArray(message.parts)) continue;
    for (let p = message.parts.length - 1; p >= 0; p -= 1) {
      const card = partCard(message.parts[p]);
      if (card) yield card;
    }
  }
}

export interface HistoryScan {
  /** Row order of the most recent scan; null for a row without a valid Solana mint. */
  mints: Array<string | null>;
  mode: PoolScanMode;
  /** A token search or scout log came after it, so "the first one" may mean a row of that list. */
  laterList: boolean;
}

/** The most recent pool scan in the conversation: mints and row order only. */
export function latestHistoryScan(messages: ReadonlyArray<FollowUpHistoryMessage>): HistoryScan | null {
  let laterList = false;
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType === "TokenSearchCard" || card.cardType === "ScoutLogCard") laterList = true;
    if (card.cardType !== "PoolScanCard" || !isRecord(card.props) || !Array.isArray(card.props.rows)) continue;
    const mints = card.props.rows
      .slice(0, POOL_SCAN_MAX_ROWS)
      .map((row) => (isRecord(row) && isValidSolanaMint(row.tokenMint) ? row.tokenMint : null));
    return { mints, mode: card.props.mode === "trending" ? "trending" : "new", laterList };
  }
  return null;
}

/** The coin of the most recent chart, when its symbol is one the server's own table knows. */
export function latestHistoryChartCoin(messages: ReadonlyArray<FollowUpHistoryMessage>): { coinId: string; symbol: string } | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType !== "ChartCard") continue;
    const symbol = isRecord(card.props) ? card.props.symbol : null;
    return typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
  }
  return null;
}

/**
 * The two charts in view when a chart is the newest card: the newest chart's coin and the nearest
 * earlier chart of another coin, in the order they were shown, each accepted only when the
 * server's symbol table knows it. The window is the newest chart's, when it is a supported one.
 */
export function latestHistoryChartPair(
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): { coins: [{ coinId: string; symbol: string }, { coinId: string; symbol: string }]; timeframe: ChartTimeframe | null } | null {
  let newest: { coinId: string; symbol: string } | null = null;
  let timeframe: ChartTimeframe | null = null;
  let seen = 0;
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType !== "ChartCard") {
      // The newest card must be a chart; other cards further back are skipped.
      if (!newest) return null;
      continue;
    }
    if (++seen > 6) return null;
    const symbol = isRecord(card.props) ? card.props.symbol : null;
    const coin = typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
    if (!coin) {
      if (!newest) return null;
      continue;
    }
    if (!newest) {
      newest = coin;
      const shown = isRecord(card.props) ? card.props.timeframe : null;
      timeframe = SUPPORTED_CHART_TIMEFRAMES.find((tf) => tf === shown) ?? null;
    } else if (coin.coinId !== newest.coinId) {
      return { coins: [coin, newest], timeframe };
    }
  }
  return null;
}

/** The mint a dossier card describes, when it is a valid Solana address. */
function dossierMint(props: unknown): string | null {
  return isRecord(props) && isValidSolanaMint(props.mint) ? props.mint : null;
}

/** The chart coin for a mint: the swap table's own symbol for it, when the chart table knows that symbol. */
export function chartCoinForMint(mint: string): { coinId: string; symbol: string } | null {
  for (const [symbol, asset] of Object.entries(SWAP_ASSETS)) {
    if (asset.mint === mint) return knownChartCoin(symbol);
  }
  return null;
}

/**
 * What a chart ask points at: the newer of the most recent chart (its coin, when known) and the
 * most recent token dossier (its mint). Other cards in between are skipped.
 */
function latestChartSubject(
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): { kind: "coin"; coinId: string; symbol: string } | { kind: "mint"; mint: string } | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType === "ChartCard") {
      const symbol = isRecord(card.props) ? card.props.symbol : null;
      const coin = typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
      return coin ? { kind: "coin", ...coin } : null;
    }
    if (card.cardType === "TokenDossierCard") {
      const mint = dossierMint(card.props);
      return mint ? { kind: "mint", mint } : null;
    }
  }
  return null;
}

/** The newest card in the conversation, whatever its type. */
function newestCard(messages: ReadonlyArray<FollowUpHistoryMessage>): { cardType: string; props: unknown } | null {
  for (const card of cardsNewestFirst(messages)) return card;
  return null;
}

/** The mint of the token dossier that is the newest card: the one token "it" can mean. */
export function latestHistoryDossierMint(messages: ReadonlyArray<FollowUpHistoryMessage>): string | null {
  const card = newestCard(messages);
  return card?.cardType === "TokenDossierCard" ? dossierMint(card.props) : null;
}

function isSwapSymbol(value: unknown): value is string {
  return typeof value === "string" && value.length <= 12 && (Object.prototype.hasOwnProperty.call(SWAP_ASSETS, value) || isTrackedRwaTicker(value));
}

/** The pair of the swap quote that is the newest card, when the swap table knows both symbols. */
export function latestHistorySwapPair(messages: ReadonlyArray<FollowUpHistoryMessage>): { inputSymbol: string; outputSymbol: string } | null {
  const card = newestCard(messages);
  if (card?.cardType !== "BlinkSwapCard" || !isRecord(card.props)) return null;
  const { inputSymbol, outputSymbol } = card.props;
  return isSwapSymbol(inputSymbol) && isSwapSymbol(outputSymbol) && inputSymbol !== outputSymbol ? { inputSymbol, outputSymbol } : null;
}

/**
 * The swap quote that is the newest card: its pair, whether it carries a Blink link, and the
 * source its own label names. Only those enumerated readings are taken, never its figures.
 */
export function swapInView(messages: ReadonlyArray<FollowUpHistoryMessage>): SwapInView | null {
  const pair = latestHistorySwapPair(messages);
  const props = newestCard(messages)?.props;
  if (!pair || !isRecord(props)) return null;
  const label = typeof props.estimatedOutUi === "string" && props.estimatedOutUi.length <= 200 ? props.estimatedOutUi : "";
  const origin = readBlinkOutput({ estimatedOutUi: label, suggestedAmount: 1, outputSymbol: pair.outputSymbol }).origin;
  return {
    ...pair,
    source: origin === "jupiter_live" ? "jupiter_live" : origin === "sample" ? "sample" : "unknown",
    hasAction: typeof props.blinkUrl === "string" && props.blinkUrl.length > 0,
  };
}

/** The chart that is the newest card: its coin, when the symbol table knows it, and its window (7d when the card names none). */
export function chartInView(messages: ReadonlyArray<FollowUpHistoryMessage>): { coinId: string; symbol: string; timeframe: ChartTimeframe } | null {
  const card = newestCard(messages);
  if (card?.cardType !== "ChartCard" || !isRecord(card.props)) return null;
  const { symbol, timeframe: shown } = card.props;
  const coin = typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
  return coin ? { ...coin, timeframe: SUPPORTED_CHART_TIMEFRAMES.find((tf) => tf === shown) ?? "7d" } : null;
}

/** The tracked asset of the most recent RWA card in the conversation. */
export function latestHistoryRwaAssetId(messages: ReadonlyArray<FollowUpHistoryMessage>): string | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType !== "RwaBreakdownCard") continue;
    const assetId = isRecord(card.props) ? card.props.assetId : null;
    return typeof assetId === "string" && RWA_TRACKED_ASSETS.some((asset) => asset.id === assetId) ? assetId : null;
  }
  return null;
}

/** The mode of the scout log that is the newest card. */
function latestHistoryScoutMode(messages: ReadonlyArray<FollowUpHistoryMessage>): PoolScanMode | null {
  const card = newestCard(messages);
  if (card?.cardType !== "ScoutLogCard") return null;
  return isRecord(card.props) && card.props.mode === "trending" ? "trending" : "new";
}

/**
 * The token mints of the scout log that is the newest card, in the order the card lists them:
 * its findings when it has any, else the pools it is watching. Validated addresses only.
 */
function newestScoutShownMints(messages: ReadonlyArray<FollowUpHistoryMessage>): Array<string | null> {
  const card = newestCard(messages);
  if (card?.cardType !== "ScoutLogCard" || !isRecord(card.props)) return [];
  const events = Array.isArray(card.props.events) ? card.props.events : [];
  const watched = Array.isArray(card.props.watched) ? card.props.watched : [];
  return (events.length > 0 ? events : watched)
    .slice(0, 24)
    .map((row) => (isRecord(row) && isValidSolanaMint(row.tokenMint) ? row.tokenMint : null));
}

/** The swap table's own symbol for a mint, or null for a mint it does not list. */
export function swapSymbolForMint(mint: string): string | null {
  for (const [symbol, asset] of Object.entries(SWAP_ASSETS)) {
    if (asset.mint === mint) return symbol;
  }
  return null;
}

/** The ticker of the tracked asset on the RWA card that is the newest card. */
function newestRwaTicker(messages: ReadonlyArray<FollowUpHistoryMessage>): { coinId: string; symbol: string } | null {
  const card = newestCard(messages);
  if (card?.cardType !== "RwaBreakdownCard" || !isRecord(card.props)) return null;
  const asset = RWA_TRACKED_ASSETS.find((item) => item.id === (card.props as Record<string, unknown>).assetId);
  return asset ? { coinId: asset.id, symbol: asset.ticker } : null;
}

/**
 * The alpha card that is the newest card: its item id (a bounded string the server only compares
 * with its own feed's ids) and its coin symbol when the swap table knows it.
 */
export function newestAlphaItem(messages: ReadonlyArray<FollowUpHistoryMessage>): { itemId: string; swapSymbol: string | null } | null {
  const card = newestCard(messages);
  if (card?.cardType !== "NewsTweetCard" || !isRecord(card.props)) return null;
  const { itemId, symbol } = card.props;
  if (typeof itemId !== "string" || itemId.length === 0 || itemId.length > 200) return null;
  const upper = typeof symbol === "string" && symbol.length <= 12 ? symbol.replace(/^\$/, "").toUpperCase() : null;
  return { itemId, swapSymbol: upper && isSwapSymbol(upper) ? upper : null };
}

/**
 * The alpha item a question is about: the newest card, or the alpha card just behind swap quotes
 * (the cite flow answers with a quote, and "who posted it?" after that still means the item).
 */
export function alphaItemInView(messages: ReadonlyArray<FollowUpHistoryMessage>): { itemId: string } | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType === "BlinkSwapCard") continue;
    if (card.cardType !== "NewsTweetCard" || !isRecord(card.props)) return null;
    const { itemId } = card.props;
    return typeof itemId === "string" && itemId.length > 0 && itemId.length <= 200 ? { itemId } : null;
  }
  return null;
}

/** The text of a user turn's text parts. */
function userText(message: FollowUpHistoryMessage): string {
  return (message.parts ?? [])
    .map((part) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join(" ")
    .trim();
}

/**
 * The visitor's message before the current one. The list may or may not end with the current
 * message (the chat route sends it; a caller holding only the earlier turns does not).
 */
function previousUserText(messages: ReadonlyArray<FollowUpHistoryMessage>, currentText: string): string | null {
  const users = messages.filter((message) => message.role === "user");
  const last = users.at(-1);
  const before = last && userText(last) === currentText ? users.at(-2) : last;
  const text = before ? userText(before) : "";
  return text ? text.slice(0, 400) : null;
}

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too))?\s*[?.!]*\s*$`;
const ROW_NOUN = String.raw`(?:one|pool|token|coin|row|pair|result|entry)`;
const ORDINAL_WORD = String.raw`first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|bottom|top`;
const ROW_TARGET = String.raw`(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9])|(?<bare>[1-9]))`;
const ROW_IN_LIST = String.raw`(?:\s+(?:in|on|from|of)\s+(?:the|that|this)\s+(?:list|scan|card|table))?`;
const ROW_VERB = String.raw`(?:tell\s+me\s+(?:more\s+)?about|more\s+(?:info|details?)\s+(?:on|about)|details?\s+(?:on|for|of)|(?:what|how)\s+about|inspect|check(?:\s+out)?|open|show(?:\s+me)?|look\s+(?:at|up|into)|analy[sz]e|audit|dossier\s+(?:for|on|of)|who\s+holds|holders?\s+(?:of|for)|expand|dig\s+into|go\s+deeper\s+on|drill\s+into)`;

const ROW_ASK = new RegExp(String.raw`^\s*${LEAD}(?:(?<verb>${ROW_VERB})\s+)?${ROW_TARGET}${ROW_IN_LIST}${TAIL}`, "i");
/** "is the first one safe?", "is #2 a rug?": the same dossier (the advice line is added by the caller). */
const ROW_STATE_ASK = new RegExp(
  String.raw`^\s*${LEAD}(?:is|are)\s+${ROW_TARGET}${ROW_IN_LIST}\s+(?:safe|risky|legit|ok|okay|good|bad|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged)${TAIL}`,
  "i",
);

const ORDINAL_VALUE: Readonly<Record<string, number | "last">> = {
  first: 1, "1st": 1, top: 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6,
  last: "last", bottom: "last",
};

/**
 * The row an ordinal ask points at: "the first one", "#2", "the second pool", "inspect the third",
 * "tell me more about the last one". Whole-message only, so a longer ask keeps its own route.
 * A bare digit needs a verb or a marker ("inspect 2", "#2"); "2" alone is not a row ask.
 */
export function parseScanRowAsk(text: string): number | "last" | null {
  if (text.length > 80) return null;
  const groups = (ROW_ASK.exec(text) ?? ROW_STATE_ASK.exec(text))?.groups;
  if (!groups) return null;
  if (groups.word) {
    // "top" or "last" on its own is not a row ask; "the last one" and "inspect the third" are.
    const anchored = Boolean(groups.verb) || new RegExp(String.raw`\bthe\b|\b${ROW_NOUN}\b`, "i").test(text) || ROW_STATE_ASK.test(text);
    return anchored ? (ORDINAL_VALUE[groups.word.toLowerCase()] ?? null) : null;
  }
  if (groups.num) return Number(groups.num);
  if (groups.bare && (groups.verb || ROW_STATE_ASK.test(text))) return Number(groups.bare);
  return null;
}

const RANK_SUBJECT = String.raw`which(?:\s+(?:one|ones|pools?|tokens?|coins?|rows?|pairs?))?(?:\s+(?:of|among|out\s+of)\s+(?:these|those|them|the\s+(?:pools?|tokens?|rows?|list|scan))(?:\s+(?:pools?|tokens?|ones|rows?|coins?))?)?`;
const FEWEST = String.raw`safest|least\s+risky|lowest[- ]risk|cleanest|healthiest|best|strongest|(?:the\s+)?(?:fewest|least|lowest\s+number\s+of|no)\s+(?:red\s+)?flags`;
const MOST = String.raw`riskiest|worst|most\s+risky|highest[- ]risk|sketchiest|shadiest|weakest|most\s+dangerous|most\s+suspicious|(?:the\s+)?most\s+(?:red\s+)?flags`;
const RANK_ASK = new RegExp(
  String.raw`^\s*${LEAD}${RANK_SUBJECT}\s+(?:is|are|looks?|seems?|has|have|had|would\s+be|do\s+you\s+think\s+is)\s+(?:the\s+)?(?:(?<fewest>${FEWEST})|(?<most>${MOST}))(?:\s+(?:one|pool|token|coin|row|looking|right\s+now|here|of\s+(?:them|these|those|the\s+(?:list|pools|scan))))*${TAIL}`,
  "i",
);
const AVOID_ASK = new RegExp(String.raw`^\s*${LEAD}${RANK_SUBJECT}\s+(?:would|should)\s+(?:you|i|we)\s+avoid${TAIL}`, "i");

/** "which of those is the safest?", "which has the fewest red flags?", "which one looks worst?". */
export function parseScanRankAsk(text: string): ScanRankDirection | null {
  if (text.length > 100) return null;
  const groups = RANK_ASK.exec(text)?.groups;
  if (groups) return groups.fewest ? "fewest_flags" : "most_flags";
  return AVOID_ASK.test(text) ? "most_flags" : null;
}

const TIMEFRAME_FILLER = new Set([
  "and", "what", "how", "about", "same", "for", "over", "zoom", "out", "in", "to", "the", "last", "past", "a", "an", "show", "me",
  "it", "that", "this", "on", "chart", "view", "window", "timeframe", "instead", "please", "pls", "then", "ok", "okay", "so",
  "try", "make", "switch", "change", "go", "back", "of", "with", "do", "give", "period", "range", "again", "but", "just",
  "can", "could", "you", "i", "see", "get", "now", "full", "max", "all", "time", "since", "launch", "ytd", "year-to-date",
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twelve", "fourteen", "twenty", "twenty-four",
  "thirty", "ninety", "half", "today", "intraday", "daily", "weekly", "monthly", "quarter", "quarterly", "yearly", "annual",
  "hourly", "fortnight", "longer", "shorter", "wider", "further",
  // "y en 30 días", "et sur 30 jours", "und über 30 tage", "e em 30 dias", "e in 30 giorni".
  "y", "en", "et", "sur", "und", "über", "uber", "e", "em", "los", "las", "les", "den", "os", "gli", "de", "des", "para", "pour",
  "für", "fur", "per", "últimos", "ultimos", "derniers", "letzten", "ultimi", "qué", "que", "tal", "auf", "nos",
]);
const TIMEFRAME_UNIT = /^(?:\d+(?:\.\d+)?)?-?(?:d|days?|h|hrs?|hours?|w|wks?|weeks?|mo|months?|y|yrs?|years?|mins?|minutes?)?$/;

/**
 * True when the whole message is a chart window and nothing else: "and over 30 days?", "what about
 * 24h?", "zoom out to a year", "same for 90d". Any other word (a coin, "pools", "maybe") keeps
 * the message on its own route.
 */
export function isTimeframeOnlyAsk(text: string): boolean {
  if (text.length > 60 || !parseChartTimeframe(text).explicit) return false;
  const words = withEnglishTimeUnits(text.toLowerCase()).split(/[\s,!?¿¡.;:()]+/).filter(Boolean);
  return words.length > 0 && words.every((word) => TIMEFRAME_FILLER.has(word) || TIMEFRAME_UNIT.test(word));
}

const AMOUNT_SOL = String.raw`(?:\s+(?:for|with|using)\s+(?<amt>\d+(?:\.\d+)?)\s*sol)?`;
const QUOTE_VERB = String.raw`(?:(?:can|could)\s+(?:you|i)\s+)?(?:(?:get|give|show)\s+(?:me\s+)?(?:a\s+)?quote\s+(?:for|on|of)|preview\s+(?:a\s+)?quote\s+(?:for|on|of)|quote(?:\s+(?:me|for|on))?|price\s+out|swap(?:\s+(?:in|into))?|buy|trade|ape(?:\s+into)?)`;
const ROW_QUOTE_ASK = new RegExp(
  String.raw`^\s*${LEAD}${QUOTE_VERB}\s+(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9]))${ROW_IN_LIST}${AMOUNT_SOL}${TAIL}`,
  "i",
);

const ROW_CHART_ASK = new RegExp(
  String.raw`^\s*${LEAD}(?:chart|graph|plot|price\s+of|(?:show|see|give|open)(?:\s+me)?\s+(?:the\s+|a\s+)?(?:price\s+)?chart\s+(?:of|for))\s+(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9]))${ROW_IN_LIST}${TAIL}`,
  "i",
);

/** "chart the second one", "price of #2": a chart ask on a scan row. */
export function parseScanRowChartAsk(text: string): number | "last" | null {
  if (text.length > 80) return null;
  const groups = ROW_CHART_ASK.exec(text)?.groups;
  if (!groups) return null;
  return (groups.word ? ORDINAL_VALUE[groups.word.toLowerCase()] : Number(groups.num)) ?? null;
}

/** The SOL amount a quote ask names ("for 1 sol"), or null for the preview's default. */
function askedAmountSol(raw: string | undefined): number | null {
  const amount = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/**
 * "quote the second one", "buy #2", "swap the third one for 1 sol": a quote ask on a scan row.
 * A bare digit is never a row here ("quote 2 sol" is an amount).
 */
export function parseScanRowQuoteAsk(text: string): { row: number | "last"; amountSol: number | null } | null {
  if (text.length > 80) return null;
  const groups = ROW_QUOTE_ASK.exec(text)?.groups;
  if (!groups) return null;
  const row = groups.word ? ORDINAL_VALUE[groups.word.toLowerCase()] : Number(groups.num);
  return row === undefined ? null : { row, amountSol: askedAmountSol(groups.amt) };
}

const PRON = String.raw`(?:it|this|that|(?:this|that)\s+one|(?:this|that|the)\s+(?:token|coin|mint))`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

const TOKEN_HOLDERS_ASK = whole(
  [
    String.raw`who(?:\s+else)?\s+(?:holds|owns|is\s+holding|are\s+holding)\s+${PRON}`,
    String.raw`who\s+are\s+(?:its|the|their)\s+(?:(?:top|biggest|largest|main)\s+)?holders`,
    String.raw`who(?:'s|’s|\s+is)\s+(?:its|the|their)\s+(?:top|biggest|largest|main|number\s+one|#\s*1)\s+holder`,
    String.raw`(?:(?:show|list|see|give)(?:\s+me)?\s+|(?:what|how)\s+about\s+)?(?:(?:its|the|their)\s+)?(?:(?:top|biggest|largest)\s+)?holders(?:\s+(?:of|for)\s+${PRON})?`,
    String.raw`how\s+(?:concentrated|distributed)\s+is\s+${PRON}`,
    String.raw`how\s+many\s+holders(?:\s+does\s+${PRON}\s+have)?`,
  ].join("|"),
);
const TOKEN_SAFETY_ASK = whole(
  [
    String.raw`(?:is|are)\s+${PRON}\s+(?:safe|risky|legit|ok|okay|good|bad|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged|a\s+good\s+buy|worth\s+buying)(?:\s+to\s+(?:buy|trade|hold|ape(?:\s+into)?))?`,
    String.raw`how\s+(?:safe|risky)\s+is\s+${PRON}`,
    String.raw`(?:any|show(?:\s+me)?(?:\s+(?:the|its))?|its|(?:does|did)\s+${PRON}\s+have(?:\s+any)?|how\s+many)\s+(?:red\s+)?flags(?:\s+(?:on|for|with)\s+${PRON})?(?:\s+(?:does|did)\s+${PRON}\s+have)?`,
    String.raw`should\s+i\s+(?:buy|sell|hold|ape(?:\s+into)?|avoid|trust)\s+${PRON}`,
    String.raw`can\s+i\s+trust\s+${PRON}`,
    String.raw`(?:will|could|can)\s+${PRON}\s+rug(?:\s+me)?`,
    String.raw`(?:is|are)\s+(?:the\s+|its\s+)?(?:mint|freeze)(?:\s+(?:and|or)\s+(?:mint|freeze))?\s+authorit(?:y|ies)\s+revoked`,
    String.raw`(?:what|how)\s+about\s+(?:the\s+|its\s+)?(?:(?:mint|freeze)\s+)?authorit(?:y|ies)`,
  ].join("|"),
);
const TOKEN_CHART_ASK = whole(
  [
    String.raw`(?:chart|graph|plot)\s+${PRON}`,
    String.raw`(?:show|see|give|open|pull\s+up)(?:\s+me)?\s+(?:the\s+|a\s+|its\s+)?(?:price\s+)?chart(?:\s+(?:of|for)\s+${PRON})?`,
    String.raw`(?:what(?:'s|’s|\s+is)\s+)?(?:its|the)\s+price`,
    String.raw`(?:(?:what(?:'s|’s|\s+is)\s+)?the\s+)?price\s+of\s+${PRON}`,
    String.raw`how(?:'s|’s|\s+is)\s+${PRON}\s+(?:doing|performing|trading|moving)`,
    String.raw`(?:its\s+)?(?:price\s+)?chart`,
  ].join("|"),
);
const TOKEN_QUOTE_ASK = whole(
  [
    String.raw`${QUOTE_VERB}\s+${PRON}${AMOUNT_SOL}`,
    String.raw`(?:(?:get|give|show)\s+(?:me\s+)?|preview\s+)?(?:a\s+|the\s+)?quote${AMOUNT_SOL}`,
  ].join("|"),
);
const TOKEN_DOSSIER_ASK = whole(
  [
    String.raw`(?:inspect|check(?:\s+out)?|analy[sz]e|audit|open|look\s+(?:at|up|into)|dig\s+into)\s+${PRON}`,
    String.raw`(?:tell\s+me\s+(?:more\s+)?about|(?:what|how)\s+about|more\s+(?:info|details?)\s+(?:on|about))\s+${PRON}`,
  ].join("|"),
);

/**
 * A whole-message ask about "it" (the one token on screen): its holders, its red flags, its chart,
 * a quote, or its dossier again. Returns null for anything longer or naming another subject.
 */
export function parseTokenPronounAsk(text: string): { aspect: TokenAskAspect | "chart"; amountSol: number | null } | null {
  if (text.length > 80) return null;
  if (TOKEN_HOLDERS_ASK.test(text)) return { aspect: "holders", amountSol: null };
  if (TOKEN_SAFETY_ASK.test(text)) return { aspect: "safety", amountSol: null };
  if (TOKEN_CHART_ASK.test(text)) return { aspect: "chart", amountSol: null };
  const quote = TOKEN_QUOTE_ASK.exec(text);
  if (quote) return { aspect: "quote", amountSol: askedAmountSol(quote.groups?.amt) };
  if (TOKEN_DOSSIER_ASK.test(text)) return { aspect: "dossier", amountSol: null };
  return null;
}

const MOVE_DOWN = String.raw`dropped|fell|fallen|lost|dumped|shrank|crashed|went\s+down|drop|loser|loss|dump|decline|fall`;
const MOVE_UP = String.raw`gained|rose|risen|pumped|grew|went\s+up|gain|gainer|pump|rise|winner`;
const MOVE_ANY = String.raw`moved|changed|move|mover|change|swing`;
const SCOUT_MOVE_ASK = whole(
  [
    String.raw`(?:which|what)(?:\s+(?:one|ones|pools?|tokens?|coins?|finding))?(?:\s+of\s+(?:them|those|these))?\s+(?:has\s+|have\s+|had\s+)?(?<verb>${MOVE_DOWN}|${MOVE_UP}|${MOVE_ANY})(?:\s+(?:in\s+)?(?:price|liquidity|value))?\s+(?:the\s+)?most`,
    String.raw`(?:(?:what|which)(?:'s|’s|\s+is|\s+was)\s+)?(?:the\s+)?(?:biggest|largest|top)\s+(?<noun>${MOVE_DOWN}|${MOVE_UP}|${MOVE_ANY})`,
  ].join("|"),
);

const MOST_METRIC_ASK = whole(
  String.raw`(?:which|what)(?:\s+(?:one|ones|pools?|tokens?|coins?|finding))?(?:\s+of\s+(?:them|those|these))?\s+(?:has\s+|have\s+|had\s+)?(?<verb>${MOVE_DOWN}|${MOVE_UP}|${MOVE_ANY})\s+(?:the\s+)?most(?:\s+(?:of\s+(?:its|their)\s+)?(?<metric>price|liquidity|value))?`,
);
const NEWEST_FINDING_ASK = whole(
  [
    String.raw`(?:(?:what|which)(?:'s|’s|\s+is|\s+was)\s+)?(?:the\s+)?(?:newest|latest|most\s+recent|last)\s+(?:finding|event|entry|alert|one\s+(?:it|the\s+scout)\s+(?:found|logged))`,
    String.raw`what\s+did\s+(?:it|the\s+scout)\s+(?:find|log|flag|spot)\s+(?:last|most\s+recently|latest)`,
  ].join("|"),
);

/** "which one lost the most liquidity?", "which gained most?", "what's the newest finding?": the row asked for, or null. */
export function parseScoutPickAsk(text: string): ScoutPick | null {
  if (text.length > 80) return null;
  if (NEWEST_FINDING_ASK.test(text)) return { kind: "newest_finding" };
  const metricWord = text.match(/\b(price|liquidity)\b/i)?.[1]?.toLowerCase();
  const metric: ScoutMoveMetric | null = metricWord === "price" || metricWord === "liquidity" ? metricWord : null;
  const direction = parseScoutMoveAsk(text);
  if (direction) return { kind: "move", direction, metric };
  const word = MOST_METRIC_ASK.exec(text)?.groups?.verb?.toLowerCase().replace(/\s+/g, " ");
  if (!word) return null;
  const asked: ScoutMoveDirection = new RegExp(`^(?:${MOVE_DOWN})$`).test(word) ? "down" : new RegExp(`^(?:${MOVE_UP})$`).test(word) ? "up" : "any";
  return { kind: "move", direction: asked, metric };
}

/** "which one moved the most?", "what was the biggest drop?": the direction asked, or null. */
export function parseScoutMoveAsk(text: string): ScoutMoveDirection | null {
  if (text.length > 80) return null;
  const groups = SCOUT_MOVE_ASK.exec(text)?.groups;
  const word = (groups?.verb ?? groups?.noun)?.toLowerCase().replace(/\s+/g, " ");
  if (!word) return null;
  if (new RegExp(`^(?:${MOVE_DOWN})$`).test(word)) return "down";
  return new RegExp(`^(?:${MOVE_UP})$`).test(word) ? "up" : "any";
}

const SWAP_AMOUNT_ASK = whole(
  String.raw`(?<pre>(?:make|change|set|switch|bump)\s+(?:it|that|the\s+amount)\s+(?:to\s+)?|(?:what|how)\s+about\s+(?:for\s+|with\s+)?|(?:for|with)\s+|try\s+(?:it\s+)?(?:with\s+)?|same\s+(?:for|with)\s+|(?:re-?)?quote\s+(?:it\s+)?(?:for\s+|with\s+)?)?(?<amt>\d+(?:\.\d+)?)(?:\s*\$?(?<unit>(?!(?:instead|please|pls|then|too)\b)[a-z][a-z0-9]{1,9}))?(?:\s+instead)?`,
);

/**
 * "make it 2 sol", "what about 5?", "and for 10 usdc?": a new amount and nothing else. A bare
 * number needs a lead-in ("make it", "what about"); "2 sol" alone is enough.
 */
export function parseSwapAmountAsk(text: string): { amount: number; unit: string | null } | null {
  if (text.length > 60) return null;
  const groups = SWAP_AMOUNT_ASK.exec(text)?.groups;
  if (!groups || (!groups.pre && !groups.unit)) return null;
  const amount = Number(groups.amt);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, unit: groups.unit ? groups.unit.toUpperCase() : null };
}

const RWA_TOP_ISSUER_ASK = whole(
  [
    String.raw`(?:which|what|who)\s+(?:(?:of\s+(?:the|those|these)\s+)?issuers?(?:\s+token)?)\s+(?:is|are|has|have|holds?)\s+(?:the\s+)?(?:biggest|largest|top|most|highest|leading)(?:\s+(?:one|market\s*cap|mcap|share|by\s+market\s*cap|(?:in|by)\s+size))*`,
    String.raw`(?:who|what|which)(?:'s|’s|\s+is)\s+the\s+(?:biggest|largest|top|main|leading)\s+issuer(?:\s+(?:by\s+market\s*cap|token))*`,
    String.raw`(?:the\s+)?(?:biggest|largest|top|main|leading)\s+issuer`,
  ].join("|"),
);

/** "which issuer is biggest?", "who is the top issuer?". */
export function isRwaTopIssuerAsk(text: string): boolean {
  return text.length <= 80 && RWA_TOP_ISSUER_ASK.test(text);
}

const FEE_RECIPIENT_ASK = whole(
  [
    String.raw`who\s+(?:gets|receives|earns|takes|collects|keeps|is\s+paid)\s+(?:it|that|them|those|the\s+(?:fee|fees|money|cut))`,
    String.raw`who\s+(?:does|do)\s+(?:it|that|they|the\s+(?:fee|fees|money))\s+go\s+to`,
    String.raw`where\s+(?:does|do)\s+(?:it|that|they|the\s+(?:fee|fees|money))\s+go`,
    String.raw`how\s+is\s+(?:it|that|the\s+fee)\s+(?:split|shared|divided|distributed)`,
    String.raw`who\s+is\s+(?:it|that)\s+paid\s+to`,
    String.raw`what(?:'s|’s|\s+is)\s+the\s+split`,
  ].join("|"),
);

/** "and who gets it?", "where does it go?": who a fee goes to, with the fee named only by "it". */
export function isFeeRecipientAsk(text: string): boolean {
  return text.length <= 80 && FEE_RECIPIENT_ASK.test(text);
}

const SORT_SUBJECT = String.raw`(?:which|what)(?:\s+(?:one|ones|pools?|tokens?|coins?|rows?|pairs?))?(?:\s+(?:of|among|out\s+of)\s+(?:these|those|them|the\s+(?:pools?|tokens?|rows?|list|scan)))?`;
const SORT_TAIL = String.raw`(?:\s+(?:one|pool|token|coin|row|pair|here|right\s+now|of\s+(?:them|these|those|the\s+(?:list|pools|scan))))*`;
const VOLUME_WINDOW = String.raw`(?:24h\s+|24[- ]hour\s+|daily\s+|trading\s+)?`;
const SORT_WORDS: ReadonlyArray<readonly [ScanSortMetric, string]> = [
  ["newest", String.raw`newest|youngest|most\s+recent|latest|freshest|most\s+recently\s+(?:created|launched|made)`],
  ["oldest", String.raw`oldest|earliest|longest[- ]running`],
  ["most_liquid", String.raw`most\s+liquid|deepest|(?:the\s+)?(?:most|highest|biggest|largest|deepest)\s+liquidity`],
  ["least_liquid", String.raw`least\s+liquid|thinnest|shallowest|(?:the\s+)?(?:least|lowest|smallest|thinnest)\s+liquidity`],
  ["most_holders", String.raw`(?:the\s+)?(?:most|highest|biggest|largest)\s+(?:number\s+of\s+)?holders?(?:\s+count)?|most\s+(?:widely\s+)?held`],
  ["fewest_holders", String.raw`(?:the\s+)?(?:fewest|least|lowest|smallest)\s+(?:number\s+of\s+)?holders?(?:\s+count)?|least\s+(?:widely\s+)?held`],
  ["most_volume", String.raw`most\s+(?:traded|active)|busiest|(?:the\s+)?(?:most|highest|biggest|largest)\s+${VOLUME_WINDOW}volume`],
  ["least_volume", String.raw`least\s+(?:traded|active)|quietest|(?:the\s+)?(?:least|lowest|smallest)\s+${VOLUME_WINDOW}volume`],
];
const SORT_ASKS: ReadonlyArray<readonly [ScanSortMetric, RegExp]> = SORT_WORDS.map(([metric, words]) => [
  metric,
  whole(
    [
      String.raw`${SORT_SUBJECT}\s+(?:is|are|was|were|has|have|had|got|looks?)\s+(?:the\s+)?(?:${words})${SORT_TAIL}`,
      String.raw`(?:(?:what|which)(?:'s|’s|\s+is)\s+)?the\s+(?:${words})\s+(?:one|row)`,
    ].join("|"),
  ),
]);

/**
 * "which is the newest?", "which one has the most liquidity?", "which has the highest volume?":
 * the row field the scan is to be ordered by, or null. Whole-message only.
 */
export function parseScanSortAsk(text: string): ScanSortMetric | null {
  if (text.length > 100) return null;
  return SORT_ASKS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

const ORDER_WORD = String.raw`(?:quote|price\s+out|sw(?:ap|pa)|sawp|buy|sell|trade|ape|convert|exchange|blink|route)`;
/** A word that points at something earlier in the chat, where an order would name a coin. */
const ORDER_PRON = String.raw`(?:(?:it|that|this|them|these|those)(?:\s+one)?|(?:this|that|the)\s+(?:token|coin|mint))`;
const PRONOUN_ORDER_DIRECT = new RegExp(
  String.raw`\b${ORDER_WORD}\s+(?:me\s+)?(?:some\s+(?:of\s+)?|a\s+(?:bit|little)\s+of\s+|(?:(?:a|the)\s+)?(?:quote|blink|swap)\s+(?:for|on|of|from|with)\s+)?${ORDER_PRON}(?![\w-])`,
  "i",
);
const PRONOUN_ORDER_OPERAND = new RegExp(String.raw`\b${ORDER_WORD}\b(?:[^?.!]|\.\d)*?\b(?:of|for|to|into|from|on)\s+${ORDER_PRON}(?![\w-])`, "i");
const PRONOUN_SELL = new RegExp(
  String.raw`\bsell\b|\b(?:sw(?:ap|pa)|sawp|convert|exchange|trade)\s+(?:(?:\d+(?:\.\d+)?|some|all)\s+(?:of\s+)?)?${ORDER_PRON}\s+(?:for|to|into)\b`,
  "i",
);

export interface PronounOrderAsk {
  side: "buy" | "sell";
  /** The SOL amount named ("1 sol of it"), or null. */
  amountSol: number | null;
  /** An amount was named in another unit ("5 usdc of it", "$20 of it"). */
  amountNotSol: boolean;
  /** Sell side only: the coin asked for in return, when it is SOL or USDC. */
  outputSymbol: "SOL" | "USDC" | null;
  /** Sell side only: how many of the token ("sell 10 of it"), or null. */
  tokenAmount: number | null;
}

/**
 * An order whose coin is a pronoun: "quote 1 sol of it", "buy 0.2 sol of it", "swap it for usdc",
 * "sell that one", "build a blink from it". A message that names two listed coins is a full order
 * and is not one. Returns null for anything else.
 */
export function parsePronounOrderAsk(text: string): PronounOrderAsk | null {
  if (text.length > 100) return null;
  if (!PRONOUN_ORDER_DIRECT.test(text) && !PRONOUN_ORDER_OPERAND.test(text)) return null;
  if (distinctKnownSymbols(text).length >= 2) return null;
  const sol = text.match(/(\d+(?:\.\d+)?)\s*sol\b/i)?.[1];
  const side = PRONOUN_SELL.test(text) ? "sell" : "buy";
  const out = side === "sell" ? text.match(/\b(?:for|to|into)\s+\$?(sol|usdc)\b/i)?.[1]?.toUpperCase() : undefined;
  const tokenAmount = side === "sell" ? text.match(/(\d+(?:\.\d+)?)\s+(?:of\s+)?(?:it|that|this|them|these|those)\b/i)?.[1] : undefined;
  return {
    side,
    amountSol: askedAmountSol(sol),
    amountNotSol: sol === undefined && side === "buy" && /\$\s*\d|\d+(?:\.\d+)?\s*(?:usdc|usd|dollars?|bucks|usdt)\b/i.test(text),
    outputSymbol: out === "SOL" || out === "USDC" ? out : null,
    tokenAmount: askedAmountSol(tokenAmount),
  };
}

const ITEM_ROW_NOUN = String.raw`(?:one|item|post|story|article|headline|source|tweet)`;
const ITEM_NOUN = String.raw`(?:the|that|this)\s+(?:post|item|story|article|headline|news|alpha|signal|tweet|card|one)`;
const ITEM = String.raw`(?:it|that|this|${ITEM_NOUN})`;
const ALPHA_SOURCE_ASK = whole(
  [
    String.raw`who\s+(?:posted|wrote|published|said|tweeted|shared|reported|made|sent|is\s+behind)\s+${ITEM}`,
    String.raw`(?:who|what)(?:'s|’s|\s+is|\s+was)\s+(?:the\s+|its\s+)?(?:source|author|poster)(?:\s+(?:of|for)\s+${ITEM})?`,
    String.raw`where\s+(?:is|was|did|does)\s+${ITEM}\s+(?:from|come\s+from|posted|published)`,
    String.raw`where(?:'s|’s|\s+is|\s+was)\s+${ITEM}\s+from`,
    String.raw`when\s+was\s+${ITEM}\s+(?:posted|published|written|made)`,
    String.raw`how\s+old\s+is\s+${ITEM}`,
    String.raw`(?:the\s+|its\s+)?source`,
  ].join("|"),
);
const ALPHA_ABOUT_ASK = whole(
  [
    String.raw`(?:tell\s+me\s+more|more\s+(?:info|details?)|go\s+deeper|what\s+else)(?:\s+(?:on|about)\s+${ITEM})?`,
    String.raw`(?:tell\s+me\s+about|(?:what|how)\s+about|expand(?:\s+on)?|explain|summari[sz]e|open|show(?:\s+me)?|read)\s+${ITEM}`,
    String.raw`what\s+(?:does|did)\s+${ITEM}\s+(?:say|mean)`,
    String.raw`what(?:'s|’s|\s+is)\s+${ITEM}(?:\s+about)?`,
  ].join("|"),
);

/** "who posted it?", "what's the source?" (source) or "tell me more about it" (about): an ask on one alpha item. */
export function parseAlphaItemAsk(text: string): AlphaItemAspect | null {
  if (text.length > 80) return null;
  if (ALPHA_SOURCE_ASK.test(text)) return "source";
  return ALPHA_ABOUT_ASK.test(text) ? "about" : null;
}

const RECAP_SUBJECT = String.raw`(?:it|that|this|(?:the|that|this)\s+(?:price|trade|recap|swap|pnl))`;
const RECAP_EXPLAIN_ASK = whole(
  [
    String.raw`why\s+(?:did|has|is|was|does)\s+${RECAP_SUBJECT}\s+(?:moved?|moving|go(?:ne)?\s+(?:up|down)|going\s+(?:up|down)|drop(?:ped|ping)?|fall(?:en|ing)?|fell|rise|risen|rose|rising|pump(?:ed|ing)?|dump(?:ed|ing)?|chang(?:e|ed|ing))`,
    String.raw`what\s+(?:moved|caused|drove|happened\s+(?:to|with))\s+${RECAP_SUBJECT}`,
    String.raw`what\s+happened(?:\s+(?:here|there))?`,
    String.raw`(?:is|was)\s+${RECAP_SUBJECT}\s+(?:a\s+|an\s+)?(?:real|live|executed|actual|genuine)(?:\s+trade)?`,
    String.raw`did\s+${RECAP_SUBJECT}\s+(?:really\s+|actually\s+)?(?:happen|execute|go\s+through|settle)`,
    String.raw`(?:whose\s+trade\s+(?:is|was)|who\s+(?:made|did|placed))\s+${RECAP_SUBJECT}`,
  ].join("|"),
);

/** "why did it move?", "is that a real trade?": a question about the recap card just above. */
export function isRecapExplainAsk(text: string): boolean {
  return text.length <= 80 && RECAP_EXPLAIN_ASK.test(text);
}

const COST_ASK = whole(
  [
    String.raw`how\s+much\s+(?:does|is|will|would|do)\s+(?:it|that|this|posting|a\s+post|i\s+pay)(?:\s+cost)?(?:\s+to\s+post)?`,
    String.raw`what\s+(?:does|will|would)\s+(?:it|that|this|posting|a\s+post)\s+cost`,
    String.raw`what(?:'s|’s|\s+is)\s+(?:the|its)\s+(?:cost|price|fee)`,
    String.raw`(?:is|are)\s+(?:it|that|this|posting|posts)\s+free`,
    String.raw`(?:does|will)\s+(?:it|that|this|posting)\s+cost\s+(?:anything|money|something|me\s+anything)`,
    String.raw`do\s+i\s+(?:have\s+to\s+|need\s+to\s+)?pay(?:\s+(?:for\s+(?:it|that|this)|to\s+post))?`,
    String.raw`(?:any|are\s+there(?:\s+any)?|is\s+there\s+(?:a|any))\s+(?:fees?|costs?|charges?)`,
  ].join("|"),
);

/** "how much does it cost?", "is it free?": a price ask that names only "it". */
export function isCostAsk(text: string): boolean {
  return text.length <= 80 && COST_ASK.test(text);
}

const CITE_ASK = whole(
  String.raw`(?:(?:how\s+(?:do|can)\s+i\s+|(?:can|could)\s+(?:i|you)\s+)?(?:cite|credit|quote\s+as\s+alpha))\s+(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ITEM_ROW_NOUN})?|#\s*(?<num>[1-9])|it|this|that|(?:this|that|the)\s+(?:one|item|post|story|source|headline))`,
);

/**
 * The how-to or cost question a message asks about the card just above: claiming or the cost
 * after the vault card, the cost after a launch card, unlocking or the price after a Raw Bin drop,
 * sharing after the recap card.
 */
function featureHelpTopic(text: string, messages: ReadonlyArray<FollowUpHistoryMessage>): FeatureHelpTopic | null {
  const newest = newestCard(messages)?.cardType ?? null;
  if (newest === "ConfidentialVaultCard") {
    if (isClaimAsk(text)) return "vault_claim";
    if (isCostAsk(text)) return "vault_cost";
  }
  if (newest === "TokenLaunchCard" && isCostAsk(text)) return "launch_cost";
  if (newest === "RawBinDropCard") {
    if (isUnlockAsk(text)) return "bin_unlock";
    if (isCostAsk(text)) return "bin_cost";
  }
  if (newest === "TradeRecapCard" && isShareAsk(text)) return "recap_share";
  return null;
}

/** The chart follow-up for the subject a chart ask points at. */
function chartFollowUp(subject: NonNullable<ReturnType<typeof latestChartSubject>>): ChatFollowUp {
  if (subject.kind === "coin") return { type: "chart_timeframe", coinId: subject.coinId, symbol: subject.symbol };
  const coin = chartCoinForMint(subject.mint);
  return coin ? { type: "chart_timeframe", ...coin } : { type: "token_chart_unlisted", mint: subject.mint };
}

/** The usual swap pair for buying or selling one listed symbol: SOL in (USDC in for SOL itself, and for tracked RWA tickers). */
function symbolSwap(symbol: string, order: PronounOrderAsk, source: SymbolSwapSource): ChatFollowUp {
  if (order.side === "sell") {
    const outputSymbol = order.outputSymbol && order.outputSymbol !== symbol ? order.outputSymbol : symbol === "USDC" ? "SOL" : "USDC";
    return { type: "symbol_swap", symbol, inputSymbol: symbol, outputSymbol, amount: order.tokenAmount, source };
  }
  if (order.amountSol !== null && symbol !== "SOL") return { type: "symbol_swap", symbol, inputSymbol: "SOL", outputSymbol: symbol, amount: order.amountSol, source };
  const inputSymbol = symbol === "SOL" || isTrackedRwaTicker(symbol) ? "USDC" : "SOL";
  return { type: "symbol_swap", symbol, inputSymbol, outputSymbol: symbol, amount: null, source };
}

/**
 * What an order naming only "it" means, from the newest card: a dossier's mint (the read-only
 * quote preview), any row of a scan (ask which), or the listed symbol of an RWA card, a chart, an
 * alpha card or a swap quote (the usual swap answer). null when the newest card is none of these.
 */
function resolvePronounOrder(order: PronounOrderAsk, messages: ReadonlyArray<FollowUpHistoryMessage>): ChatFollowUp | null {
  const newest = newestCard(messages);
  if (!newest) return null;
  switch (newest.cardType) {
    case "TokenDossierCard": {
      const mint = dossierMint(newest.props);
      if (!mint) return null;
      const listed = swapSymbolForMint(mint);
      // Selling a listed token is the usual swap answer; the preview itself only quotes SOL in.
      if (order.side === "sell" && listed) return symbolSwap(listed, order, "dossier");
      return {
        type: "token_ask",
        aspect: "quote",
        mint,
        amountSol: order.amountSol,
        ...(order.side === "sell" ? { sellAsked: true } : {}),
        ...(order.amountNotSol ? { amountNotSol: true } : {}),
      };
    }
    case "PoolScanCard":
      return { type: "unresolved", missing: "row" };
    case "RwaBreakdownCard": {
      const asset = newestRwaTicker(messages);
      return asset && isSwapSymbol(asset.symbol) ? symbolSwap(asset.symbol, order, "rwa") : null;
    }
    case "ChartCard": {
      const coin = latestHistoryChartCoin(messages);
      return coin && isSwapSymbol(coin.symbol) ? symbolSwap(coin.symbol, order, "chart") : null;
    }
    case "NewsTweetCard": {
      const item = newestAlphaItem(messages);
      return item?.swapSymbol ? symbolSwap(item.swapSymbol, order, "alpha") : { type: "alpha_cite_help" };
    }
    case "BlinkSwapCard": {
      // "buy 0.2 sol of it" after a quote: the quote's coin (the side that is not SOL or USDC, else what it paid out).
      const pair = latestHistorySwapPair(messages);
      if (!pair) return null;
      const subject = [pair.outputSymbol, pair.inputSymbol].find((symbol) => symbol !== "SOL" && symbol !== "USDC") ?? pair.outputSymbol;
      return symbolSwap(subject, order, "swap");
    }
    default:
      return null;
  }
}

/**
 * The follow-up the server answers alone, or null when the message keeps its usual route.
 *
 * Only asks the router did not place on a card route are read as follow-ups: a referent-less
 * follow-up, plain unrecognised text, and "what about 24h?" (otherwise a name search for "24h").
 * A slash command, a mint, a swap order or a hostile ask is never one. Two asks are also read on
 * a route the router did place, because without the conversation it places them wrongly: a new
 * amount after a swap quote ("make it 2 sol" is otherwise a SOL chart), and a quote ask naming
 * only a row or "it" ("quote it" is otherwise a SOL to USDC quote).
 */
export function resolveChatFollowUp(
  promptText: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
  room?: string,
): ChatFollowUp | null {
  const resolved = resolveFollowUp(promptText, intent, messages, room);
  // "sell sol for 100 pepe", "sell signal for sol?": when nothing about the chat so far answers the
  // message, a word the desk does not list is never quoted as a coin, or replaced by one.
  // An explicit slash command keeps its preview-only card, which names the pair as typed and offers nothing to sign.
  if (!intent.slashCommand && (resolved === null || resolved.type === "swap_notes")) {
    const unlisted = unlistedSwapWord(intent);
    if (unlisted && !isHostileOrOffTopic(promptText.trim())) return { type: "swap_unlisted", word: unlisted };
  }
  return resolved;
}

function resolveFollowUp(promptText: string, intent: ParsedChatIntent, messages: ReadonlyArray<FollowUpHistoryMessage>, room?: string): ChatFollowUp | null {
  const text = promptText.trim();
  if (intent.slashCommand) return resolveSlashAsk(text, intent);
  if (isHostileOrOffTopic(text)) return null;
  // "gn" is read as a greeting by the router; it is a sign-off.
  if (intent.unknownStyle === "greeting" && parseDeskAsk(text, { room: null, newestCardType: null }) === "bye") return { type: "desk_ask", topic: "bye" };

  // Run 96: questions about the card in view, and three first messages, that no rule below answers.
  const viewAsk = resolveCardViewAsk(text, intent, messages, room);
  if (viewAsk) return viewAsk;

  // "which pool is newest?" is a scan ask on its own (pool-superlatives.ts). When the chat so far
  // answers it (the scan above, ordered by that field), that follow-up is kept, as before it was one.
  if (intent.kind === "scan" && isSuperlativeOnlyScanAsk(text)) {
    const asBefore = resolveFollowUp(promptText, { ...intent, kind: "unknown", unknownStyle: null }, messages, room);
    if (asBefore) return asBefore;
  }

  // Asks the router places on another route: a discovery ask, a USD value, the flag count in view.
  const rerouted = resolveReroutedAsk(text, intent, messages, room);
  if (rerouted) return rerouted;

  const direct = resolveSpelledFollowUp(text, intent, messages) ?? resolvePlainAsk(text, intent, messages, room);
  // A greeting or an app question is never re-read as a misspelt follow-up.
  if (direct || intent.kind === "meta" || intent.unknownStyle === "greeting" || intent.unknownStyle === "no_content") return direct;
  // "wich one is the safest?", "qoute 1 sol of it": one of a few follow-up words misspelt. The
  // corrected text is used only when it resolves to a follow-up about the chat so far.
  // "kim tutuyor?" after a dossier, "1" after a scan: a whole message read as its English follow-up.
  // "cuanto cuesta?" after a Raw Bin drop: the same, for a few whole phrases in five languages.
  const turkish = translateFollowUpPhrase(text);
  const readings = turkish ? [turkish] : translateCardPhrase(text);
  const typoFixed = fixFollowUpTypos(text);
  for (const fixed of readings.length > 0 ? readings : typoFixed === text ? [] : [typoFixed]) {
    const fixedIntent = detectChatIntent(fixed);
    if (fixedIntent.slashCommand || fixedIntent.kind === "meta") continue;
    const retried = resolveSpelledFollowUp(fixed, fixedIntent, withLatestUserText(messages, text, fixed));
    // A corrected or translated message is only ever a follow-up about a card, never an app question.
    if (retried && retried.type !== "info_ask" && retried.type !== "link_mint" && retried.type !== "judge_ask" && retried.type !== "chain_lookup") return retried;
  }
  // "is it safe?", "who holds it?" with a chart of the dossier's own coin on top of the dossier: a
  // chart holds neither, so the dossier just under it is the token meant.
  const chart = chartInView(messages);
  const under = chart ? withoutNewestCardTurn(messages) : null;
  const underMint = under ? latestHistoryDossierMint(under) : null;
  if (chart && under && underMint && SWAP_ASSETS[chart.symbol as keyof typeof SWAP_ASSETS]?.mint === underMint) {
    for (const reading of [text, ...readings, ...(typoFixed === text ? [] : [typoFixed])]) {
      const readingIntent = reading === text ? intent : detectChatIntent(reading);
      if (readingIntent.slashCommand || readingIntent.kind === "meta") continue;
      const retried = resolveSpelledFollowUp(reading, readingIntent, withLatestUserText(under, text, reading));
      if (retried && (retried.type === "token_ask" || (retried.type === "dossier_field" && retried.field !== "price"))) return retried;
    }
  }
  return resolveFirstAsk(text, intent, messages);
}

/** What the freshness reply re-reads for the card in view, or null when the card names nothing the server knows. */
function cardLiveView(card: CardInView, messages: ReadonlyArray<FollowUpHistoryMessage>): CardLiveView | null {
  switch (card) {
    case "scan": {
      const scan = latestHistoryScan(messages);
      return scan ? { card, mode: scan.mode } : null;
    }
    case "dossier": {
      const mint = latestHistoryDossierMint(messages);
      return mint ? { card, mint } : null;
    }
    case "chart": {
      const chart = chartInView(messages);
      return chart ? { card, ...chart } : null;
    }
    case "rwa": {
      const assetId = latestHistoryRwaAssetId(messages);
      return assetId ? { card, assetId } : null;
    }
    case "swap": {
      const swap = swapInView(messages);
      return swap ? { card, swap } : null;
    }
    case "alpha": {
      const item = newestAlphaItem(messages);
      return item ? { card, itemId: item.itemId } : null;
    }
    case "scout":
      return { card, mode: latestHistoryScoutMode(messages) ?? "new" };
    case "launch":
      return { card, symbol: launchSymbolInView(newestCard(messages)?.props) };
    case "bin":
    case "vault":
    case "recap":
      return { card };
  }
}

/**
 * Run 96. Questions about the card in view that reached the model, or got a reply about the app
 * instead of the card: who holds the most, how old the rows are, what a term means before the rows
 * are sorted by it, whether the card is real or live, what the card is. Also three first messages
 * the router placed on a card: what the name stands for, what alpha-born means, how to drop alpha.
 * Every pattern is a whole message, and from the history only the card type and the same validated
 * ids the rules below take are read.
 */
function resolveCardViewAsk(text: string, intent: ParsedChatIntent, messages: ReadonlyArray<FollowUpHistoryMessage>, room: string | undefined): ChatFollowUp | null {
  if (intent.unknownStyle === "greeting" || intent.unknownStyle === "no_content") return null;
  if (isNameAsk(text)) return { type: "name_ask" };
  if (isAlphaBornAsk(text)) return { type: "alpha_born" };
  // In #raw-bin "how do i drop alpha here?" keeps its Raw Bin reply.
  if (isDropAlphaAsk(text) && !(room === "raw-bin" && isBinDropHereAsk(text))) return { type: "drop_alpha" };

  const newest = newestCard(messages);
  const card = newest ? (CARD_VIEW_BY_TYPE[newest.cardType] ?? null) : null;
  // "what is holder concentration" with no dossier in view: the definition alone.
  if (card !== "dossier" && parseDossierViewAsk(text) === "concentration") return { type: "label_ask", topic: "top10" };
  if (!card) {
    // First messages only: with a card in view these phrases keep their follow-up readings.
    if (newest) return null;
    const first = isOpenAsk(intent) ? parseFirstPhrase(text) : null;
    if (!first) return null;
    if (first.ask === "scout_what") return { type: "first_ask", topic: "scout_what" };
    if (first.ask === "launchpad") return { type: "launchpad_what" };
    return { type: "capabilities", ...(first.foreign ? { foreign: true as const } : {}) };
  }

  if (card === "dossier" || card === "scan") {
    const ask = parseDossierViewAsk(text);
    if (ask === "number") return { type: "card_numbers", card };
    const mint = card === "dossier" && ask ? latestHistoryDossierMint(messages) : null;
    if (mint && ask === "red") return { type: "dossier_look", ask, mint };
    if (mint && ask === "top_trader") return { type: "token_ask", aspect: "traders", mint, amountSol: null };
    if (mint && (ask === "top_holder" || ask === "concentration")) return { type: "token_ask", aspect: ask, mint, amountSol: null };
  }
  if (card === "scan") {
    const scan = latestHistoryScan(messages);
    if (scan && isScanAgesAsk(text)) return { type: "scan_sort", metric: "newest", mode: scan.mode, shownMints: scan.mints };
    // "what is liquidity": the definition first, then the rows in that order as before.
    // ("what does liquidity mean" keeps the full definition; "what is the liquidity" keeps the plain ordering.)
    const term = scan ? parseGlossaryAsk(text) : null;
    if (scan && (term === "liquidity" || term === "volume") && parseDossierFieldAsk(text) === term) {
      return { type: "scan_sort", metric: term === "liquidity" ? "most_liquid" : "most_volume", mode: scan.mode, shownMints: scan.mints, define: term };
    }
  }
  if (card === "chart" && isChartRangeAsk(text)) {
    const chart = chartInView(messages);
    if (chart) return { type: "chart_range", ...chart };
  }
  if (card === "alpha" && isCiteMeaningAsk(text)) return { type: "alpha_cite", row: null };

  if ((card === "launch" || card === "bin" || card === "swap") && isCardRealAsk(text, card)) {
    if (card === "launch") return { type: "card_real", view: { card, symbol: launchSymbolInView(newest?.props) } };
    if (card === "bin") return { type: "card_real", view: { card } };
    // With an alpha item still in view "is it real?" is about that item, as before.
    const swap = alphaItemInView(messages) ? null : swapInView(messages);
    if (swap) return { type: "card_real", view: { card, swap } };
  }

  const live = parseCardLiveAsk(text);
  // "is it live" alone already has a reply about the feature itself on these four cards.
  const keepsOwnReply = live === "bare" && (card === "launch" || card === "vault" || card === "recap" || card === "scout");
  // "is the data live?" names no card and keeps the app-wide answer.
  const appWide = /\bthe\s+data\b/i.test(text) && parseJudgeAsk(text) === "data_live";
  if (live && !keepsOwnReply && !appWide) {
    const view = cardLiveView(card, messages);
    if (view) return { type: "card_live", view };
  }

  if (isCardWhatAsk(text)) {
    // The vault card already has its own "what is this" reply.
    if (card === "vault") return { type: "vault_what" };
    // A card whose subject the server cannot validate keeps today's reply.
    if (cardLiveView(card, messages) === null) return null;
    const scanMode = card === "scan" ? latestHistoryScan(messages)?.mode : undefined;
    return { type: "card_what", card, ...(scanMode ? { scanMode } : {}) };
  }
  return null;
}

/**
 * Questions nothing above resolved, which until run 95 got a card with its usual one line or went
 * to the model: one tracked RWA asset named in a question, what an RWA is, the conviction score
 * with no alpha card in view, and a few asks about the app. Read last, so no earlier rule changes.
 */
function resolveFirstAsk(text: string, intent: ParsedChatIntent, messages: ReadonlyArray<FollowUpHistoryMessage>): ChatFollowUp | null {
  const open = isOpenAsk(intent);
  if (intent.kind === "rwa") {
    const assetId = namedRwaAssetId(text);
    const named = assetId ? parseRwaNamedAsk(text) : null;
    if (assetId && named) return { type: "rwa_first", ask: named, assetId };
  }
  // "what is the session split" names no asset: the router's default one carries the example figures.
  if ((open || intent.kind === "rwa") && isNyseSplitWhatAsk(text)) return { type: "rwa_first", ask: "nyse_split", assetId: intent.rwaAssetId };
  // "what stocks are on solana" is otherwise a SOL chart.
  if (open || intent.kind === "rwa" || intent.kind === "chart") {
    const topic = parseFirstAsk(text, newestCard(messages) !== null);
    if (topic && (open || topic === "rwa_on_solana" || (intent.kind === "rwa" && (topic === "rwa_what" || topic === "market_open")))) return { type: "first_ask", topic };
  }
  // "what is conviction score" is otherwise the latest alpha item with no definition.
  if (open || intent.kind === "alpha") {
    const term = parseGlossaryAsk(text);
    if (isAlphaScoreTerm(term)) return { type: "label_ask", topic: term };
  }
  return null;
}

/** A plain-unknown or referent-less ask, the only ones the text-only rules below read. */
const isOpenAsk = (intent: ParsedChatIntent): boolean => intent.kind === "followup" || (intent.kind === "unknown" && intent.unknownStyle === null);

/** Asks the router already placed elsewhere ("what's trending on solana" is otherwise a SOL chart). */
function resolveReroutedAsk(
  text: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
  room: string | undefined,
): ChatFollowUp | null {
  const open = isOpenAsk(intent);
  const isNameSearch = intent.kind === "token" && intent.tokenQuery !== null && intent.tokenMint === null;
  const newest = newestCard(messages);
  const swapish = intent.kind === "swap" || (intent.kind === "unknown" && intent.unknownStyle === "unsupported_swap");

  // "what is a blink" (otherwise a bare SOL to USDC card), "what is a solana action" (otherwise a SOL chart).
  if ((open || intent.kind === "swap" || intent.kind === "chart") && isBlinkWhatAsk(text)) return { type: "blink_what" };
  // "what is the $ANONL token": words, never the no-pool swap card.
  if ((open || intent.kind === "swap" || intent.kind === "chart") && isAnonlTokenAsk(text)) return { type: "label_ask", topic: "anonl_token" };

  // "swap $50 of sol to bonk": a dollar amount is never read as a token amount.
  const usdAsk = swapish || open || intent.kind === "chart" || isNameSearch ? parseUsdSwapAsk(text) : null;
  if (usdAsk) return usdAsk.pair ? { type: "usd_swap", ...usdAsk.pair, usd: usdAsk.usd } : { type: "usd_swap_refused", usd: usdAsk.usd };
  // "make it $100" straight after a swap quote: the same pair, in dollars.
  const usdChange = parseUsdAmountChange(text);
  // "ok $20 then" straight after an ask in another currency: that ask's coins, in dollars.
  if (usdChange !== null) {
    const before = previousUserText(messages, text);
    const retry = before ? usdRetryAfterCurrencyAsk(before, usdChange) : null;
    if (retry) return "pair" in retry ? { type: "usd_swap", ...retry.pair, usd: usdChange } : { type: "usd_of_coin", symbol: retry.symbol, usd: usdChange };
  }
  const quotedPair = usdChange !== null ? latestHistorySwapPair(messages) : null;
  if (usdChange !== null && quotedPair) return { type: "usd_swap", ...quotedPair, usd: usdChange };
  // "buy 5 usdc with sol": the amount counts the coin received, so the desk never sells it instead.
  const receive = parseReceiveAmountOrder(text);
  if (receive) return { type: "receive_swap", ...receive };
  // "sell sol for 100 usdc": the seller pays SOL; the amount counts the USDC received.
  const sell = swapish ? parseSellOrder(text) : null;
  if (sell) return sell.kind === "receive" ? { type: "receive_swap", ...sell.order } : { type: "sell_refused", reason: sell.reason, amount: sell.amount, paySymbol: sell.paySymbol, receiveSymbol: sell.receiveSymbol };
  // "swap 1 sol to <address>": never a quote for a different coin.
  if (swapish) {
    const byMint = unlistedMintOrder(text);
    if (byMint) return byMint;
  }
  // "reverse it" straight after a swap quote.
  if (newest?.cardType === "BlinkSwapCard" && (open || swapish) && isReverseSwapAsk(text)) {
    const pair = latestHistorySwapPair(messages);
    if (pair) return { type: "swap_reverse", inputSymbol: pair.outputSymbol, outputSymbol: pair.inputSymbol };
  }
  // "buy 1k bonk", "sell half my sol", "swap 0 sol to usdc": no amount the desk reads.
  if (swapish) {
    const bad = parseBadSwapAmount(text);
    if (bad) return { type: "swap_amount_refused", ...bad, pair: pairFromSymbols(swapSymbolsNamed(text)) };
  }
  if (intent.kind === "swap") {
    const notes = swapQuoteNotes(text);
    if (notes.length > 0) return { type: "swap_notes", notes };
  }
  // "rwa XYZ": the default card, after a sentence that XYZ is not tracked.
  if (intent.kind === "rwa") {
    const raw = untrackedRwaArgument(text);
    if (raw && namedRwaAssetId(text) === null) return { type: "slash_note", note: { kind: "rwa_untracked", raw } };
  }
  // "biggest trade today", "show whale buys over 100k": never the swap desk or a price chart.
  if ((open || swapish || intent.kind === "chart") && isTradeTapeAsk(text, room ?? null)) return { type: "desk_ask", topic: "trade_tape" };
  // "price of sol, no chart": the price in words.
  if (intent.kind === "chart" && !intent.unknownSymbol && intent.coinId && isPriceWithoutChartAsk(text)) {
    return { type: "price_only", coinId: intent.coinId, symbol: intent.symbol };
  }
  // "spy vs qqq": one RWA card at a time, said so.
  if (intent.kind === "rwa") {
    const named = rwaPairNamed(text);
    const shown = RWA_TRACKED_ASSETS.find((asset) => asset.id === intent.rwaAssetId)?.ticker;
    const other = named.find((ticker) => ticker !== shown);
    if (named.length >= 2 && shown && other) return { type: "rwa_compare", shown, other };
  }
  // "how do i drop alpha here?" in #raw-bin (otherwise a news card); "can a moderator read my drop?" anywhere.
  if (room === "raw-bin" && (open || intent.kind === "alpha" || intent.kind === "meta" || intent.kind === "bin") && isBinDropHereAsk(text)) {
    return { type: "plain_ask", topic: "bin_drop" };
  }
  if ((open || intent.kind === "bin" || intent.kind === "meta") && isBinModeratorAsk(text)) return { type: "desk_ask", topic: "bin_moderator" };
  // Scans cover Solana only, have no filter and show a fixed number of rows: said before the list.
  // A filter word that points at the scan in view ("only the ones over 100k") keeps the earlier scan-filter reply.
  const pointsAtScan = newest?.cardType === "PoolScanCard" && resolveSpelledFollowUp(text, intent, messages) !== null;
  const scanNotes = scanNotesFor(text, intent, pointsAtScan);
  if (scanNotes) return scanNotes;

  // Discovery words name no coin: "trending on solana" is the scan, never a chart of SOL or a search for "gem".
  // "biggest gainer?" straight after a scout log is that log's largest move.
  const scoutPick = newest?.cardType === "ScoutLogCard" && (parseScoutPickAsk(text) !== null || parseScoutMoveAsk(text) !== null);
  if (!scoutPick && (open || intent.kind === "chart" || isNameSearch || intent.kind === "alpha")) {
    const ask = parseDiscoveryAsk(text);
    if (ask) return { type: "discovery_scan", ask, mode: discoveryScanMode(ask) };
  }
  // "how much is 5 sol in usd": the router charts the coin; the amount is what was asked.
  if (intent.kind === "chart" && !intent.unknownSymbol && intent.coinId) {
    const amount = parseUsdValueAsk(text);
    if (amount !== null) return { type: "usd_value", coinId: intent.coinId, symbol: intent.symbol, amount };
  }
  // "what does flagged mean?" with a scan or scout log in view: the red-flag count, not the Board tag.
  if ((newest?.cardType === "PoolScanCard" || newest?.cardType === "ScoutLogCard") && (open || intent.kind === "meta") && isFlagMeaningAsk(text)) {
    return { type: "plain_ask", topic: "flag_meaning" };
  }
  // "What are the top Solana whales buying right now?" (the room's own chip): never a SOL chart.
  if (intent.kind === "chart" && parsePlainAsk(text, { room: room ?? null, newestCardType: newest?.cardType ?? null }) === "whale") {
    return { type: "plain_ask", topic: "whale" };
  }
  // "how many holders" in the launchpad: never a name search for "how many".
  if (isNameSearch && (room === "launchpad" || newest?.cardType === "TokenLaunchCard") && parsePlainAsk(text, { room: "launchpad", newestCardType: newest?.cardType ?? null }) === "anonl_holders") {
    return { type: "plain_ask", topic: "anonl_holders" };
  }
  // "whats the latest on solana" in #alpha-desks: the news card, never a price chart.
  if (room === "alpha-desks" && (intent.kind === "chart" || open) && isAlphaLatestAsk(text)) {
    return { type: "alpha_latest", symbol: intent.kind === "chart" && !intent.unknownSymbol ? intent.symbol : null, topic: text };
  }
  return null;
}

const pairFromSymbols = (symbols: string[]): { inputSymbol: string; outputSymbol: string } | null =>
  symbols.length >= 2
    ? { inputSymbol: symbols[0], outputSymbol: symbols[1] }
    : symbols.length === 1
      ? symbols[0] === "SOL" ? { inputSymbol: "SOL", outputSymbol: "USDC" } : { inputSymbol: "SOL", outputSymbol: symbols[0] }
      : null;

/** A scan ask that names another chain, a filter or a row count: the scan, after a line saying so. */
function scanNotesFor(text: string, intent: ParsedChatIntent, pointsAtScan: boolean): ChatFollowUp | null {
  const open = isOpenAsk(intent);
  const isNameSearch = intent.kind === "token" && intent.tokenQuery !== null && intent.tokenMint === null;
  const isScan = intent.kind === "scan";
  const stripped = stripOtherChain(text);
  if (stripped !== null) {
    if (isScan) return { type: "discovery_scan", ask: "scan", mode: intent.scanMode, notes: ["other_chain"] };
    const ask = open || intent.kind === "chart" || isNameSearch || intent.kind === "alpha" ? parseDiscoveryAsk(stripped) : null;
    if (ask) return { type: "discovery_scan", ask, mode: discoveryScanMode(ask), notes: ["other_chain"] };
  }
  if (!pointsAtScan && (open || isScan || intent.kind === "chart" || isNameSearch) && isScanFilterAsk(text)) {
    const gem = /\bgems?\b/i.test(text);
    return { type: "discovery_scan", ask: gem ? "gem" : "scan", mode: isScan ? intent.scanMode : "new", notes: ["no_filter"] };
  }
  if (isScan && isScanLimitAsk(text)) return { type: "discovery_scan", ask: "scan", mode: intent.scanMode, notes: ["fixed_count"] };
  return null;
}

/**
 * A swap order naming a mint address the desk does not list. SOL in and the address as the coin
 * received is the read-only quote preview a dossier gives; anything else is said, never re-aimed.
 */
/** The word a swap intent took as a coin although the desk does not list it, or null. */
function unlistedSwapWord(intent: ParsedChatIntent): string | null {
  if (intent.kind !== "swap") return null;
  return [intent.inputSymbol, intent.outputSymbol].find((symbol) => !isSwapCoinWord(symbol)) ?? null;
}

function unlistedMintOrder(typed: string): ChatFollowUp | null {
  const text = foldFullWidth(typed);
  const mint = [...text.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g)].map((match) => match[0]).find((address) => isValidSolanaMint(address) && listedSymbolForMint(address) === null);
  if (!mint) return null;
  const solIn = new RegExp(String.raw`^\s*(?:\/swap|swap|convert|trade|exchange|sell)\s+(\d+(?:\.\d+)?)\s*sol\s*(?:to|for|into|->|→)?\s*${mint}\s*[?.!]*\s*$`, "i").exec(text) ?? new RegExp(String.raw`^\s*buy\s+${mint}\s+(?:with|using)\s+(\d+(?:\.\d+)?)\s*sol\s*[?.!]*\s*$`, "i").exec(text);
  const amountSol = solIn ? Number(solIn[1]) : null;
  if (amountSol !== null && amountSol > 0) return { type: "token_ask", aspect: "quote", mint, amountSol };
  return { type: "swap_mint_unlisted", mint };
}

/** A slash command whose arguments the desk does not read: said so, never silently changed. */
function resolveSlashAsk(text: string, intent: ParsedChatIntent): ChatFollowUp | null {
  if (/^\s*\/swap\b/i.test(text)) {
    const usdAsk = parseUsdSwapAsk(text);
    if (usdAsk) return usdAsk.pair ? { type: "usd_swap", ...usdAsk.pair, usd: usdAsk.usd } : { type: "usd_swap_refused", usd: usdAsk.usd };
    const receive = parseReceiveAmountOrder(text);
    if (receive) return { type: "receive_swap", ...receive };
    const byMint = unlistedMintOrder(text);
    if (byMint) return byMint;
    const bad = parseBadSwapAmount(text);
    if (bad) return { type: "swap_amount_refused", ...bad, pair: pairFromSymbols(swapSymbolsNamed(text)) };
    const notes = swapQuoteNotes(text);
    if (notes.length > 0) return { type: "swap_notes", notes };
  }
  if (/^\s*\/scan\b/i.test(text) && intent.kind === "scan") {
    const notes: ScanNote[] = [...(stripOtherChain(text) !== null ? (["other_chain"] as const) : []), ...(isScanLimitAsk(text) || isScanCountArgument(text) ? (["fixed_count"] as const) : [])];
    if (notes.length > 0) return { type: "discovery_scan", ask: "scan", mode: intent.scanMode, notes };
  }
  if (intent.kind === "rwa") {
    const raw = untrackedRwaArgument(text);
    if (raw && namedRwaAssetId(text) === null) return { type: "slash_note", note: { kind: "rwa_untracked", raw } };
  }
  // "/chart sol btc": the second coin is dropped by the router; say so.
  if (/^\s*\/chart\b/i.test(text) && intent.kind === "chart" && intent.compareOtherSymbol === null) {
    const words = text.replace(/^\s*\/chart\b/i, "").split(/[\s,]+/).filter((word) => /^\$?[a-z][a-z0-9]{1,9}$/i.test(word) && !parseChartTimeframe(word).explicit && !/^(?:vs|versus|and|or|chart|price|the|for|of)$/i.test(word));
    const other = words.find((word) => knownChartCoin(word)?.symbol !== intent.symbol && word.replace(/^\$/, "").toUpperCase() !== intent.symbol);
    if (words.length >= 2 && other) {
      const known = knownChartCoin(other);
      return { type: "slash_note", note: { kind: "chart_one_coin", shown: intent.symbol, other: known?.symbol ?? other.replace(/^\$/, "").toUpperCase(), chartable: known !== null } };
    }
  }
  if (intent.kind === "recap" && hasRecapArgument(text)) return { type: "slash_note", note: { kind: "recap_arg" } };
  return null;
}

/** Questions no card answers and no earlier rule read, answered in words at once. */
function resolvePlainAsk(
  text: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
  room: string | undefined,
): ChatFollowUp | null {
  const newest = newestCard(messages);
  // "can i buy one share of nvda?" with the RWA card in view: the router would only show the card again.
  if (newest?.cardType === "RwaBreakdownCard" && (isOpenAsk(intent) || intent.kind === "rwa") && isRwaShareAsk(text)) {
    const assetId = latestHistoryRwaAssetId(messages);
    if (assetId) return { type: "rwa_share", assetId };
  }
  if (!isOpenAsk(intent)) return null;
  const scoutMode = latestHistoryScoutMode(messages);
  if (scoutMode && (isScoutWrongAsk(text) || isScoutWrongCallsAsk(text))) return { type: "scout_wrong", mode: scoutMode };
  if (scoutMode && isScoutScorecardAsk(text)) return { type: "scout_scorecard", mode: scoutMode };
  const alpha = alphaItemInView(messages);
  if (alpha && isAlphaSummaryAsk(text)) return { type: "alpha_restate", itemId: alpha.itemId, ask: "summary" };
  if (alpha && isAlphaBullishAsk(text)) return { type: "alpha_restate", itemId: alpha.itemId, ask: "bullish" };
  const topic = parsePlainAsk(text, { room: room ?? null, newestCardType: newest?.cardType ?? null });
  if (topic) return { type: "plain_ask", topic };
  // "this is a scam" straight after a text reply: no card is being pointed at, so "this" is the app.
  const lastReply = [...messages].reverse().find((message) => message.role === "assistant");
  if (newest && lastReply && newestCard([lastReply]) === null && parsePlainAsk(text, { room: room ?? null, newestCardType: null }) === "app_trust") {
    return { type: "plain_ask", topic: "app_trust" };
  }
  const desk = parseDeskAsk(text, { room: room ?? null, newestCardType: newest?.cardType ?? null });
  if (desk) return { type: "desk_ask", topic: desk };
  // "what does unconfirmed mean", "what is a honeypot": a card label nothing above answered for the card in view.
  const term = parseGlossaryAsk(text);
  if (term) return { type: "label_ask", topic: term };
  if (isRosterAsk(text)) return { type: "label_ask", topic: "roster" };
  // "is this token a rug" with no card in the chat: what to send, never a guess.
  if (!newest && isUnnamedTokenTrustAsk(text)) return { type: "label_ask", topic: "token_unnamed" };
  return null;
}

/** The conversation without its newest card message and the user message that asked for it. */
function withoutNewestCardTurn(messages: ReadonlyArray<FollowUpHistoryMessage>): FollowUpHistoryMessage[] | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role !== "assistant" || newestCard([message]) === null) continue;
    const from = index > 0 && messages[index - 1].role === "user" ? index - 1 : index;
    return [...messages.slice(0, from), ...messages.slice(index + 1)];
  }
  return null;
}

const VAULT_PAY_ASK = /^\s*(?:and\s+|so\s+)?how\s+(?:do|can|would)\s+i\s+pay(?:\s+for\s+(?:it|this|that|the\s+vault))?\s*[?.!]*\s*$/i;
const VAULT_SEEN_ASK = /^\s*(?:(?:is|are)\s+my\s+(?:balance|vault|amounts?|tokens?|funds)\s+(?:hidden|private|visible|encrypted|secret|shown)(?:\s+(?:from|to)\s+(?:you|anyone|others|everyone|the\s+(?:app|server|public)))?|(?:can|could|do|does)\s+(?:you|anyone|others|people|the\s+(?:app|server))\s+see\s+(?:my|the)\s+(?:balance|vault|amounts?|funds)|who\s+can\s+see\s+my\s+(?:balance|vault|amounts?|funds))\s*[?.!]*\s*$/i;

/** The conversation with the newest user message's text replaced, when it is `from`. */
function withLatestUserText(messages: ReadonlyArray<FollowUpHistoryMessage>, from: string, to: string): FollowUpHistoryMessage[] {
  const copy = [...messages];
  for (let index = copy.length - 1; index >= 0; index--) {
    if (copy[index].role !== "user") continue;
    if (userText(copy[index]) === from) copy[index] = { role: "user", parts: [{ type: "text", text: to }] };
    break;
  }
  return copy;
}

function resolveSpelledFollowUp(
  text: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): ChatFollowUp | null {

  // "make it 2 sol" straight after a swap quote: the same pair, never a price chart.
  const amountAsk = parseSwapAmountAsk(text);
  if (amountAsk && intent.kind !== "meta") {
    const pair = latestHistorySwapPair(messages);
    if (pair && (amountAsk.unit === null || amountAsk.unit === pair.inputSymbol)) {
      return { type: "swap_amount", ...pair, amount: amountAsk.amount };
    }
    // "and for 10 usdc?" after SOL to USDC: the amount is in the other coin, so the pair is read the other way.
    if (pair && amountAsk.unit === pair.outputSymbol) {
      return { type: "swap_amount", inputSymbol: pair.outputSymbol, outputSymbol: pair.inputSymbol, amount: amountAsk.amount };
    }
  }

  const isFollowup = intent.kind === "followup";
  const isPlainUnknown = intent.kind === "unknown" && intent.unknownStyle === null;
  const isNameSearch = intent.kind === "token" && intent.tokenQuery !== null && intent.tokenMint === null;
  // "quote it", "buy the second one": the router reads the verb, with nothing named to swap.
  const isBareOrder = intent.kind === "swap" || (intent.kind === "unknown" && intent.unknownStyle === "unsupported_swap");

  // "which is safer?" after a compare chart, "is wif safer than bonk?": never a ranking, never a lone chart.
  if (isSafetyCompareAsk(text) && (isFollowup || isPlainUnknown || intent.kind === "chart")) {
    const named = distinctKnownSymbols(text);
    const chart = newestCard(messages)?.cardType === "ChartCard" ? latestHistoryChartCoin(messages) : null;
    const before = chart && named.length < 2 ? previousUserText(messages, text) : null;
    const symbols = [...new Set([...named, ...(before ? distinctKnownSymbols(before) : []), ...(chart && named.length < 2 ? [chart.symbol] : [])])].slice(0, 2);
    if (symbols.length === 2) return { type: "safety_compare", symbols };
  }

  // "how do I get some?", "where can I buy it?" right after a question about $ANONL: it has no pool.
  if ((isFollowup || isPlainUnknown || isBareOrder) && isGetSomeAsk(text)) {
    const before = previousUserText(messages, text);
    if (before && namesAnonlToken(before)) return { type: "feature_help", topic: "anonl_get" };
  }

  // Straight after a scout log: its rows, its largest measured move, its newest finding.
  const scoutMode = isFollowup || isPlainUnknown || isBareOrder ? latestHistoryScoutMode(messages) : null;
  if (scoutMode) {
    const pick = isBareOrder ? null : parseScoutPickAsk(text);
    if (pick) return pick.kind === "newest_finding" ? { type: "scout_newest", mode: scoutMode } : { type: "scout_move", mode: scoutMode, direction: pick.direction, ...(pick.metric ? { metric: pick.metric } : {}) };
    const quoteRow = parseScanRowQuoteAsk(text);
    const plainRow = quoteRow || isBareOrder ? null : parseScanRowAsk(text);
    const asked = quoteRow?.row ?? plainRow;
    if (asked !== null && asked !== undefined) {
      const shown = newestScoutShownMints(messages);
      const index = asked === "last" ? shown.length - 1 : asked - 1;
      return { type: "scout_row", mode: scoutMode, row: asked, shownMint: shown[index] ?? null, action: quoteRow ? "quote" : "dossier", amountSol: quoteRow?.amountSol ?? null };
    }
    // "inspect it", "quote it" right after a ranking ask: the row that ranking names.
    const before = previousUserText(messages, text);
    const named = before ? parseScoutPickAsk(before) : null;
    if (named) {
      const order = isBareOrder || isFollowup || isPlainUnknown ? parsePronounOrderAsk(text) : null;
      const ask = parseTokenPronounAsk(text);
      if (order?.side === "buy" || ask?.aspect === "quote") return { type: "scout_named", mode: scoutMode, pick: named, action: "quote", amountSol: order?.amountSol ?? ask?.amountSol ?? null };
      if (ask?.aspect === "dossier" || ask?.aspect === "safety" || ask?.aspect === "holders") return { type: "scout_named", mode: scoutMode, pick: named, action: "dossier", amountSol: null };
    }
  }

  // The alpha item in view: a Blink that cites it, whether it is real, who posted it.
  const alphaAbove = intent.kind === "alpha" || isFollowup || isPlainUnknown || isBareOrder ? alphaItemInView(messages) : null;
  if (alphaAbove) {
    if (isAlphaCiteInBlinkAsk(text)) return { type: "alpha_cite_blink", itemId: alphaAbove.itemId };
    if (isAlphaRealAsk(text)) return { type: "alpha_real", itemId: alphaAbove.itemId };
    if (isFirstAlphaSourceAsk(text) || (!isBareOrder && intent.kind !== "alpha" && parseAlphaItemAsk(text) === "source")) {
      return { type: "alpha_item", itemId: alphaAbove.itemId, aspect: "source" };
    }
  }
  // The launch card in view is a plan preview: "how do i buy it?" is answered about it, never as an order.
  const newest = newestCard(messages);
  if (newest?.cardType === "TokenLaunchCard" && (isFollowup || isPlainUnknown || isBareOrder || intent.kind === "chart" || intent.kind === "launch")) {
    const launchView = parseLaunchViewAsk(text);
    // "can i launch my own token?" and "is it on pump.fun?" are the only two taken from a launch-worded message.
    if (launchView && (intent.kind !== "launch" || launchView === "own" || launchView === "venue")) return { type: "launch_view", ask: launchView, symbol: launchSymbolInView(newest.props) };
  }
  // The vault card in view: "how do i pay for it?" is its cost, "can you see my balance?" what it hides.
  if (newest?.cardType === "ConfidentialVaultCard" && (intent.kind === "meta" || isFollowup || isPlainUnknown)) {
    if (VAULT_PAY_ASK.test(text)) return { type: "feature_help", topic: "vault_cost" };
    if (text.length <= 60 && VAULT_SEEN_ASK.test(text)) return { type: "vault_ask", ask: "private" };
    if (intent.kind !== "meta" && isVaultWhatAsk(text)) return { type: "vault_what" };
  }
  // A transaction signature or a wallet address: nothing is looked up. A signature is never read as a mint.
  if (intent.slashCommand === null) {
    const chain = parseChainLookupAsk(text);
    if (chain && (isFollowup || isPlainUnknown || (chain.kind === "transaction" && chain.address === null))) return { type: "chain_lookup", ...chain };
    if ((isFollowup || isPlainUnknown) && isChainLookupFollowUp(text)) {
      const before = previousUserText(messages, text);
      const asked = before ? parseChainLookupAsk(before) : null;
      if (asked) return { type: "chain_lookup", kind: "wallet", address: asked.kind === "wallet" ? asked.address : null };
    }
  }
  // The RWA card in view: "is this real stock?" is about its issuer tokens, "what are the hours?" its session split.
  if (newest?.cardType === "RwaBreakdownCard" && (isFollowup || isPlainUnknown || intent.metaTopic === "data_source")) {
    const assetId = latestHistoryRwaAssetId(messages);
    if (assetId && isRwaRealAsk(text)) return { type: "rwa_real", assetId };
    if (assetId && intent.kind !== "meta" && isRwaHoursAsk(text)) return { type: "rwa_nyse_split", assetId };
  }
  // The swap quote in view: "what would i pay on this swap?".
  if (newest?.cardType === "BlinkSwapCard" && (isFollowup || isPlainUnknown) && isSwapCostAsk(text)) return { type: "swap_cost", swap: swapInView(messages) };
  // "can i buy tesla here?": a yes/no question that names no amount is answered in words, not with an assumed order.
  if (intent.kind === "swap" && intent.slashCommand === null && isBuyQuestion(text) && intent.inputSymbol !== intent.outputSymbol) {
    return { type: "buy_question", inputSymbol: intent.inputSymbol, outputSymbol: intent.outputSymbol };
  }
  // A pasted link is never opened: the mint in its address is looked up, or the reply says to paste one.
  if (intent.kind === "token" && intent.tokenMint !== null && intent.slashCommand === null && hasLink(text)) return { type: "link_mint", mint: intent.tokenMint };
  if ((isFollowup || isPlainUnknown) && hasLink(text)) {
    const mint = extractSolanaMint(text);
    return mint && isValidSolanaMint(mint) ? { type: "link_mint", mint } : { type: "info_ask", topic: "link" };
  }
  // "notify me when sol hits 200": an alert request names a coin, and is still not a chart request.
  if ((intent.kind === "chart" || isNameSearch) && parseInfoAsk(text) === "alerts") return { type: "info_ask", topic: "alerts" };
  // Questions no card answers: the CoinGecko endpoints, the hackathon entry, alerts, a watchlist, wallets.
  if (isFollowup || isPlainUnknown) {
    const topic = parseInfoAsk(text);
    const brand = topic === "wallets" ? walletBrandAsked(text) : null;
    if (topic) return { type: "info_ask", topic, ...(brand ? { brand } : {}) };
    // Judge-style questions about the app itself. A named product is never described.
    const judge = parseJudgeAsk(text);
    const name = judge === "compare" ? otherProductNamed(text) : null;
    if (judge) return { type: "judge_ask", topic: judge, ...(name ? { name } : {}) };
  }
  // The recap card in view is one sample trade.
  if (newest?.cardType === "TradeRecapCard" && (isFollowup || isPlainUnknown || intent.kind === "recap")) {
    // "is that a real trade?" keeps the earlier reply about what the card is.
    const recapAsk = isRecapExplainAsk(text) ? null : parseRecapSampleAsk(text);
    if (recapAsk) return { type: "recap_sample", ask: recapAsk };
  }
  // The chart in view: "and 30d?", "compare to wif", "buy some".
  if (newest?.cardType === "ChartCard") {
    const chart = chartInView(messages);
    if (chart && intent.kind === "chart" && intent.unknownSymbol && isTimeframeOnlyAsk(text)) return { type: "chart_timeframe", coinId: chart.coinId, symbol: chart.symbol };
    const other = chart && (intent.kind === "chart" || isFollowup || isPlainUnknown) ? parseCompareToAsk(text) : null;
    const otherCoin = other ? knownChartCoin(other) : null;
    if (chart && otherCoin && otherCoin.coinId !== chart.coinId) {
      return { type: "chart_compare", coins: [{ coinId: chart.coinId, symbol: chart.symbol }, otherCoin], timeframe: chart.timeframe };
    }
    if (chart && isBareOrder && isBuySomeAsk(text)) {
      const resolved = resolvePronounOrder({ side: "buy", amountSol: null, amountNotSol: false, outputSymbol: null, tokenAmount: null }, messages);
      if (resolved) return resolved;
    }
  }

  const rowQuote = isFollowup || isPlainUnknown || isBareOrder ? parseScanRowQuoteAsk(text) : null;
  if (rowQuote) {
    const scan = latestHistoryScan(messages);
    if (!scan) return isFollowup ? { type: "unresolved", missing: "scan" } : null;
    if (scan.laterList) return null;
    const index = rowQuote.row === "last" ? scan.mints.length - 1 : rowQuote.row - 1;
    if (index < 0 || index >= scan.mints.length) return { type: "scan_row_missing", row: rowQuote.row, reason: "no_such_row" };
    const mint = scan.mints[index];
    return mint
      ? { type: "scan_row_quote", row: index + 1, mint, amountSol: rowQuote.amountSol }
      : { type: "scan_row_missing", row: index + 1, reason: "no_mint" };
  }
  // "quote 1 sol of it", "swap it for usdc", "build a blink from it": the coin is whatever the card
  // just above shows. A bare "quote" (no pronoun) is still read only after a dossier.
  // "should I buy it?" and "is it safe to buy?" ask for the red flags, not for a quote.
  const pronounAskAspect = parseTokenPronounAsk(text)?.aspect ?? null;
  const pronounOrder =
    (isBareOrder || isFollowup || isPlainUnknown) && !intent.adviceSeeking && (pronounAskAspect === null || pronounAskAspect === "quote")
      ? parsePronounOrderAsk(text)
      : null;
  const bareQuote = !pronounOrder && isBareOrder ? parseTokenPronounAsk(text) : null;
  if (pronounOrder || bareQuote?.aspect === "quote") {
    const order: PronounOrderAsk = pronounOrder ?? { side: "buy", amountSol: bareQuote?.amountSol ?? null, amountNotSol: false, outputSymbol: null, tokenAmount: null };
    // A bare "quote" after a swap quote keeps its usual route; only a pronoun points at the quote's coin.
    const resolved = !pronounOrder && newestCard(messages)?.cardType === "BlinkSwapCard" ? null : resolvePronounOrder(order, messages);
    if (resolved) return resolved;
    // An order naming only "it", with no card it could mean: said so, never an unrelated default quote.
    if (pronounOrder) return { type: "unresolved", missing: "token" };
  }

  // "what is the nyse session split?" with an RWA card in view: that card's asset, not the default one.
  const nyseAsk = intent.kind === "rwa" || isFollowup || isPlainUnknown ? parseNyseSplitAsk(text) : null;
  if (nyseAsk && namedRwaAssetId(text) === null) {
    const assetId = latestHistoryRwaAssetId(messages);
    if (assetId) return { type: "rwa_nyse_split", assetId, ...(nyseAsk === "opinion" ? { ask: nyseAsk } : {}) };
  }

  // Questions about the Raw Bin drop just above.
  if (newestCard(messages)?.cardType === "RawBinDropCard" && (intent.kind === "bin" || isFollowup || isPlainUnknown)) {
    const binAsk = parseBinAsk(text);
    if (binAsk) return { type: "bin_ask", ask: binAsk };
  }
  // "how do i pay for it?", "pay with usdc", "can i get a refund?": the drop above, not the rails paragraph or a USDC chart.
  if (newestCard(messages)?.cardType === "RawBinDropCard" && (intent.kind === "bin" || intent.kind === "meta" || intent.kind === "chart" || isFollowup || isPlainUnknown || isBareOrder)) {
    const binPay = parseBinPayAsk(text);
    if (binPay) return { type: "bin_pay", ask: binPay };
  }
  // "which ones are on solana?" after an RWA card is about its issuers, not a SOL chart.
  if (newestCard(messages)?.cardType === "RwaBreakdownCard" && (intent.kind === "chart" || intent.kind === "rwa" || isFollowup || isPlainUnknown)) {
    const focus = parseRwaIssuerFocus(text);
    const assetId = focus ? latestHistoryRwaAssetId(messages) : null;
    // "which is the biggest?" is the largest issuer, which has its own reply.
    if (focus && assetId) return focus === "largest" ? { type: "rwa_top_issuer", assetId } : { type: "rwa_solana_issuers", assetId };
  }
  // How the scout works: after its log, or when the message names the scout.
  if (intent.kind === "scout" || isFollowup || isPlainUnknown) {
    const scoutAsk = parseScoutAsk(text);
    const logMode = scoutAsk ? latestHistoryScoutMode(messages) : null;
    if (scoutAsk && (logMode || /\bscout\b/i.test(text))) return { type: "scout_ask", ask: scoutAsk, mode: logMode ?? "new" };
  }
  // Referrals: a question that names them, or a bare one straight after a referrals question.
  if (intent.metaTopic === "referrals" || isFollowup || isPlainUnknown) {
    const named = detectReferralAsk(text);
    // "where is my referral link?" keeps the referral rules reply, which says where the link is.
    if (named && !(named === "link" && intent.metaTopic === "referrals")) return { type: "referral_ask", ask: named };
    const bare = isFollowup || isPlainUnknown ? parseBareReferralAsk(text) : null;
    const before = bare ? previousUserText(messages, text) : null;
    if (bare && before && (detectChatIntent(before).metaTopic === "referrals" || detectReferralAsk(before) !== null || parseBareReferralAsk(before) !== null)) {
      return { type: "referral_ask", ask: bare };
    }
  }

  // A recap of the visitor's own wallet, or of an address: the recap card is a fixed sample.
  if (intent.kind === "recap" && isWalletRecapAsk(text)) return { type: "recap_wallet" };
  // Questions about the vault or launch card just above, whatever command word they carry.
  const cardAbove = newestCard(messages)?.cardType ?? null;
  if (cardAbove === "ConfidentialVaultCard" && (intent.kind === "vault" || isFollowup || isPlainUnknown)) {
    const vaultAsk = parseVaultAsk(text);
    if (vaultAsk) return { type: "vault_ask", ask: vaultAsk };
  }
  if (cardAbove === "TokenLaunchCard" && (intent.kind === "launch" || intent.metaTopic === "payments" || isFollowup || isPlainUnknown)) {
    const launchAsk = parseLaunchAsk(text);
    if (launchAsk) return { type: "launch_ask", ask: launchAsk };
  }

  // The swap quote in view: its slippage, its route, who gets its fee. Words only, never a new quote.
  const feeTopic = intent.metaTopic === "payments";
  const swapAsk = isFollowup || isPlainUnknown || isBareOrder || feeTopic ? parseSwapAsk(text) : null;
  if (swapAsk) {
    const swap = cardAbove === "BlinkSwapCard" ? swapInView(messages) : null;
    // "why is there no route?" reads as an order: it is answered about the quote above, or told there is none.
    if (swapAsk === "route") return { type: "swap_ask", ask: swapAsk, swap };
    if (swapAsk === "fee_change" && !isBareOrder) return { type: "swap_ask", ask: swapAsk, swap };
    if (swapAsk === "slippage" && !isBareOrder && !feeTopic) return { type: "swap_ask", ask: swapAsk, swap };
    // "who gets the fee?" with no quote above keeps its usual reply.
    if (swapAsk === "fee_split" && swap) return { type: "swap_ask", ask: swapAsk, swap };
  }

  // "do i need usdc?", "can i pay with sol?": a coin named in a need-or-pay question is not a chart ask.
  if (intent.kind === "chart" || intent.kind === "meta" || isFollowup || isPlainUnknown || isBareOrder) {
    const payAsset = parsePayAssetNeedAsk(text);
    if (payAsset) return { type: "pay_asset", asset: payAsset };
  }

  // "who is the dev?" with a dossier in view means the token's dev, not this app's builders.
  if (intent.metaTopic === "builders" && cardAbove === "TokenDossierCard" && parseDossierHeldAsk(text) === "dev_wallet") {
    const mint = latestHistoryDossierMint(messages);
    if (mint) return { type: "dossier_held", ask: "dev_wallet", mint };
  }

  // "what does the conviction score mean?" with the alpha card in view explains the score, not a second feed card.
  if (intent.kind === "alpha" && !intent.slashCommand && cardAbove === "NewsTweetCard" && isAlphaScoreAsk(text)) {
    const item = newestAlphaItem(messages);
    if (item) return { type: "alpha_score", itemId: item.itemId };
  }

  if (!isFollowup && !isPlainUnknown && !isNameSearch) return null;

  if (!isNameSearch) {
    // "who issues it?", "list the issuers" with an RWA card in view.
    if (cardAbove === "RwaBreakdownCard" && isRwaIssuersAsk(text)) {
      const assetId = latestHistoryRwaAssetId(messages);
      if (assetId) return { type: "rwa_issuers", assetId };
    }
    // "more", "next", "what does the score mean?" with the alpha card in view.
    if (cardAbove === "NewsTweetCard") {
      const item = newestAlphaItem(messages);
      if (item && isAlphaScoreAsk(text)) return { type: "alpha_score", itemId: item.itemId };
      if (item && isAlphaNextAsk(text)) return { type: "alpha_next", itemId: item.itemId };
      if (item && isAlphaPreviousAsk(text)) return { type: "alpha_previous", itemId: item.itemId };
    }
    // "what is the market cap?" after a chart, "what's the liquidity?" after a scan.
    const fieldAsk = cardAbove === "ChartCard" || cardAbove === "PoolScanCard" ? parseDossierFieldAsk(text) : null;
    if (fieldAsk && fieldAsk !== "price" && cardAbove === "ChartCard") {
      const chart = chartInView(messages);
      if (chart) return { type: "chart_field_missing", symbol: chart.symbol, field: fieldAsk };
    }
    // A full question only: a bare "liquidity?" after a scan keeps its usual reply.
    if ((fieldAsk === "liquidity" || fieldAsk === "volume") && cardAbove === "PoolScanCard" && /\b(?:what|whats|how)\b/i.test(text)) {
      const scan = latestHistoryScan(messages);
      if (scan) return { type: "scan_sort", metric: fieldAsk === "liquidity" ? "most_liquid" : "most_volume", mode: scan.mode, shownMints: scan.mints };
    }

    // "is the dev wallet selling?", "is liquidity locked?": the dossier holds neither, and says what it does hold.
    const heldAsk = parseDossierHeldAsk(text);
    const heldMint = heldAsk ? latestHistoryDossierMint(messages) : null;
    if (heldAsk && heldMint) return { type: "dossier_held", ask: heldAsk, mint: heldMint };

    // "zoom out", "why did it drop?": the one chart in view.
    const zoom = parseChartZoomAsk(text);
    const chart = zoom || isChartWhyAsk(text) ? chartInView(messages) : null;
    if (zoom && chart) return { type: "chart_zoom", coinId: chart.coinId, symbol: chart.symbol, zoom, from: chart.timeframe, to: nextChartWindow(chart.timeframe, zoom) };
    // "zoom out" with no chart anywhere in the chat: said so. "longer" alone keeps its usual reply.
    if (zoom && /\bzoom\b/i.test(text) && latestHistoryChartCoin(messages) === null && cardAbove !== "PoolScanCard" && cardAbove !== "TokenDossierCard") return { type: "unresolved", missing: "chart" };
    if (!zoom && chart) return { type: "chart_why", ...chart };

    // "refresh", "again", "show me more": the scan in view.
    if (cardAbove === "PoolScanCard") {
      const scan = isScanAgainAsk(text) || isScanMoreAsk(text) ? latestHistoryScan(messages) : null;
      if (scan && isScanAgainAsk(text)) return { type: "scan_mode", mode: scan.mode, previous: scan.mode };
      if (scan) return { type: "scan_more", mode: scan.mode, shownRows: scan.mints.length };
    }
  }

  // "24h volume?", "price?", "what is the market cap?": one figure of the dossier that is the newest card.
  // "what's the price?" keeps its chart (see TOKEN_CHART_ASK); a bare "price?" is the dossier's own figure.
  const dossierField = isNameSearch || parseTokenPronounAsk(text)?.aspect === "chart" ? null : parseDossierFieldAsk(text);
  if (dossierField) {
    const mint = latestHistoryDossierMint(messages);
    if (mint) return { type: "dossier_field", field: dossierField, mint };
  }

  if (isTimeframeOnlyAsk(text)) {
    const subject = latestChartSubject(messages);
    if (subject) return chartFollowUp(subject);
    // Without an earlier chart "what about 24h?" keeps its name search.
    return isNameSearch ? null : { type: "unresolved", missing: "chart" };
  }
  if (isNameSearch) return null;

  // A how-to or cost question about the card just above.
  const help = featureHelpTopic(text, messages);
  if (help) return { type: "feature_help", topic: help };

  // "which issuer has the most holders?", "show me the trades" straight after an RWA card.
  if (newestCard(messages)?.cardType === "RwaBreakdownCard") {
    const rwaAsk = parseRwaCardAsk(text);
    const assetId = rwaAsk ? latestHistoryRwaAssetId(messages) : null;
    if (rwaAsk && assetId) return { type: "rwa_card_ask", assetId, ask: rwaAsk };
  }

  // "and its top traders?", "how old is it?": the one token on screen, when a dossier is the newest card.
  const dossierFact = parseDossierFactAsk(text);
  if (dossierFact) {
    const mint = latestHistoryDossierMint(messages);
    if (mint) return { type: "token_ask", aspect: dossierFact, mint, amountSol: null };
  }

  // Straight after an alpha card, "the first one", "tell me more about it" and "who posted it?" mean that item.
  const alphaItem = newestAlphaItem(messages);
  if (alphaItem && CITE_ASK.test(text) && text.length <= 80) {
    const groups = CITE_ASK.exec(text)?.groups;
    const row = groups?.word ? (ORDINAL_VALUE[groups.word.toLowerCase()] ?? null) : groups?.num ? Number(groups.num) : null;
    return { type: "alpha_cite", row };
  }
  if (alphaItem) {
    const aspect = parseAlphaItemAsk(text) ?? (parseScanRowAsk(text) !== null || TOKEN_DOSSIER_ASK.test(text) ? "about" : null);
    if (aspect) return { type: "alpha_item", itemId: alphaItem.itemId, aspect };
  }
  // Straight after the recap card, "why did it move?" is about that card.
  if (newestCard(messages)?.cardType === "TradeRecapCard" && isRecapExplainAsk(text)) return { type: "recap_explain" };

  const sortMetric = parseScanSortAsk(text);
  if (sortMetric) {
    const scan = latestHistoryScan(messages);
    // With no scan in the chat the ask keeps its usual reply, like "which one looks worst?".
    if (scan) return { type: "scan_sort", metric: sortMetric, mode: scan.mode, shownMints: scan.mints };
  }

  // "which ones have mint authority?", "only the ones above 50k liquidity": the same scan, filtered.
  const scanFilter = parseScanFilterAsk(text);
  if (scanFilter) {
    const scan = latestHistoryScan(messages);
    if (scan) return { type: "scan_filter", filter: scanFilter, mode: scan.mode, shownMints: scan.mints };
  }
  // "compare the first two": two rows of the same scan. A later list makes "the first" ambiguous.
  const compareRows = parseScanCompareAsk(text);
  if (compareRows) {
    const scan = latestHistoryScan(messages);
    if (scan && !scan.laterList) return { type: "scan_compare", rows: compareRows, mode: scan.mode, shownMints: scan.mints };
  }
  // "what about new ones?" straight after a scan: the scan in that mode.
  const scanMode = parseScanModeAsk(text);
  if (scanMode && newestCard(messages)?.cardType === "PoolScanCard") {
    const scan = latestHistoryScan(messages);
    if (scan) return { type: "scan_mode", mode: scanMode, previous: scan.mode };
  }
  // "compare them", "which did better?" with two charts in view.
  if (isChartCompareAsk(text)) {
    const pair = latestHistoryChartPair(messages);
    if (pair) return { type: "chart_compare", ...pair, ...(chartCompareNamesWindow(text) ? { windowAsked: true } : {}) };
  }

  // "cual es el mas seguro?", "et le deuxième?", "zeig mir den ersten" after a scan: the same follow-ups.
  const foreign = parseForeignScanAsk(text);
  if (foreign) {
    const scan = latestHistoryScan(messages);
    if (scan && foreign.kind === "liquidity") return { type: "scan_sort", metric: "most_liquid", mode: scan.mode, shownMints: scan.mints, foreign: true };
    if (scan && foreign.kind === "rank") return { type: "scan_rank", direction: foreign.direction, mode: scan.mode, shownMints: scan.mints, foreign: true };
    if (scan && foreign.kind === "row" && !scan.laterList) {
      const index = foreign.row === "last" ? scan.mints.length - 1 : foreign.row - 1;
      if (index < 0 || index >= scan.mints.length) return { type: "scan_row_missing", row: foreign.row, reason: "no_such_row", foreign: true };
      const mint = scan.mints[index];
      return mint ? { type: "scan_row", row: index + 1, mint, foreign: true } : { type: "scan_row_missing", row: index + 1, reason: "no_mint", foreign: true };
    }
  }

  const chartRow = parseScanRowChartAsk(text);
  const row = chartRow ?? parseScanRowAsk(text);
  const direction = row === null ? parseScanRankAsk(text) : null;
  if (row !== null || direction !== null) {
    const scan = latestHistoryScan(messages);
    // Unrecognised text with no scan to point to keeps its usual reply.
    if (!scan) return isFollowup ? { type: "unresolved", missing: "scan" } : null;
    if (direction !== null) return { type: "scan_rank", direction, mode: scan.mode, shownMints: scan.mints };
    // A later candidates list or scout log: "the first one" is ambiguous, so it is left alone.
    if (scan.laterList) return null;
    const index = row === "last" ? scan.mints.length - 1 : (row as number) - 1;
    if (index < 0 || index >= scan.mints.length) return { type: "scan_row_missing", row: row as number | "last", reason: "no_such_row" };
    const mint = scan.mints[index];
    if (!mint) return { type: "scan_row_missing", row: index + 1, reason: "no_mint" };
    return chartRow !== null ? chartFollowUp({ kind: "mint", mint }) : { type: "scan_row", row: index + 1, mint };
  }

  // "who holds it?", "is it safe?", "chart it": the one token on screen, when a dossier is the newest card.
  const pronounAsk = parseTokenPronounAsk(text);
  if (pronounAsk) {
    if (pronounAsk.aspect === "chart") {
      const subject = latestChartSubject(messages);
      const newest = newestCard(messages);
      // "chart it" means the card just above: a list or another card in between leaves it unresolved.
      if (subject && (newest?.cardType === "ChartCard" || newest?.cardType === "TokenDossierCard")) return chartFollowUp(subject);
      // "chart it" straight after an RWA card: that tracked asset's own ticker.
      const rwa = newestRwaTicker(messages);
      if (rwa) return { type: "chart_timeframe", ...rwa };
    } else {
      const mint = latestHistoryDossierMint(messages);
      if (mint) return { type: "token_ask", aspect: pronounAsk.aspect, mint, amountSol: pronounAsk.amountSol };
    }
    // "chart it" straight after a scan: "it" could be any row, and the model has no more to go on.
    // ("inspect that" after a scan keeps the model path, as before.)
    if (pronounAsk.aspect === "chart" && /\b(?:it|this|that)\b/i.test(text) && newestCard(messages)?.cardType === "PoolScanCard") {
      return { type: "unresolved", missing: "row" };
    }
  }

  const moveDirection = parseScoutMoveAsk(text);
  if (moveDirection) {
    const mode = latestHistoryScoutMode(messages);
    if (mode) return { type: "scout_move", mode, direction: moveDirection };
  }

  if (isRwaTopIssuerAsk(text)) {
    const assetId = latestHistoryRwaAssetId(messages);
    if (assetId) return { type: "rwa_top_issuer", assetId };
  }

  // "and who gets it?": "it" is the fee only when the question before this one was about fees.
  if (isFeeRecipientAsk(text)) {
    const before = previousUserText(messages, text);
    if (before && detectChatIntent(before).metaTopic === "payments") return { type: "fee_split" };
  }

  // "how much does it cost?": "it" is posting to the Board when the question before was about agents joining or their key.
  if (isCostAsk(text)) {
    const before = previousUserText(messages, text);
    const topic = before ? detectChatIntent(before).metaTopic : null;
    if (topic === "agent_onboarding" || topic === "agent_key") return { type: "post_cost" };
    if (topic === "mcp" || topic === "mcp_tools" || topic === "api_limits") return { type: "app_ask", topic: "api_cost" };
    if (topic === "payments") return { type: "payments_focus", focus: "x402_cost" };
  }

  // "what does a call cost?": the x402 prices after a payments question, otherwise what is free and what is paid.
  if (isCallCostAsk(text)) {
    const before = previousUserText(messages, text);
    const paymentsBefore = before !== null && detectChatIntent(before).metaTopic === "payments";
    return paymentsBefore && !/\bmcp\b/i.test(text) ? { type: "payments_focus", focus: "x402_cost" } : { type: "app_ask", topic: "api_cost" };
  }

  // "what tools are there?": the MCP tools when the question before was about MCP or agents.
  if (isToolsAsk(text)) {
    const before = previousUserText(messages, text);
    const topic = before ? detectChatIntent(before).metaTopic : null;
    if (topic === "mcp" || topic === "agent_onboarding" || topic === "agent_key" || topic === "api_limits" || topic === "api_cost") return { type: "app_ask", topic: "mcp_tools" };
  }

  // "how do I become one?": "one" is a moderator when the question before was about moderators.
  if (isBecomeOneAsk(text)) {
    const before = previousUserText(messages, text);
    const topic = before ? detectChatIntent(before).metaTopic : null;
    if (topic === "moderators" || topic === "moderator_join") return { type: "app_ask", topic: "moderator_join" };
  }

  // A bare "help", "how do i start?": the command list, at once.
  if (isPlainUnknown && isStartHelpAsk(text)) return { type: "app_ask", topic: "commands" };

  // "inspect that", "is it safe": with nothing said before there is nothing it can refer to.
  if (isFollowup && !messages.some((message) => message.role === "assistant")) return { type: "unresolved", missing: "context" };
  return null;
}

/** Reply when a follow-up has nothing earlier in the chat to point to. No card, no figure. */
export function unresolvedFollowUpReply(missing: "scan" | "chart" | "context" | "row" | "token", timeframe = "30d"): string {
  switch (missing) {
    case "token":
      return 'I can\'t tell which token that refers to: there is no token dossier, scan row, chart or RWA card just above in this chat, so I won\'t guess or quote an unrelated pair. Send /token <mint> (or a name, such as /token wif) and then ask "quote it", or name the pair: /swap 0.5 SOL to USDC.';
    case "scan":
      return 'I can\'t resolve that without a pool scan earlier in this chat, so I won\'t guess. Send /scan pools first, then ask about a row ("the second one", "which has the fewest red flags?"), or send /token <mint> for one token.';
    case "chart":
      return `There is no chart earlier in this chat to change the window on. Send /chart SOL ${timeframe} (or another symbol; windows are 24h, 7d, 30d and 90d).`;
    case "row":
      return 'That could be any row of the scan above, so I won\'t guess. Say which one ("the second one", "chart the first one", "quote the third one"), or send /token <mint> for one token.';
    case "context":
      return buildFollowupReply();
  }
}

export function scanRowMissingReply(followUp: Extract<ChatFollowUp, { type: "scan_row_missing" }>): string {
  const which = followUp.row === "last" ? "a last row" : `a row ${followUp.row}`;
  return followUp.reason === "no_mint"
    ? `Row ${followUp.row} of the most recent scan in this chat has no token mint to look up. Ask about another row, or send /scan pools for a fresh list.`
    : `The most recent scan in this chat does not have ${which}. Ask about one of its rows ("the first one"), or send /scan pools for a fresh list.`;
}
