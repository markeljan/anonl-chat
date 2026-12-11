import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type InferUIMessageChunk,
  type UIMessage,
} from "ai";
import {
  pipeJsonRender,
  SPEC_DATA_PART,
  SPEC_DATA_PART_TYPE,
  type SpecDataPart,
} from "@json-render/core";
import {
  createAnOnLAgent,
  droppedModelReplyText,
  generateDeterministicFallback,
  hasGatewayCredentials,
  isAnonlNoLiquidityIntent,
  marketCardSummary,
  rateLimitedModelReplyText,
  sanitizeChatReferralCode,
  sanitizeChatWallet,
} from "@/lib/ai/agent";
import { resolveAppOrigin } from "@/lib/agents/origin";
import { isLoopbackHttpUrl } from "@/lib/http/loopback-url";
import {
  isCardType,
  specDataPartsFromSpec,
  specFromCard,
  type CardPropsMap,
  type CardType,
} from "@/lib/ai/catalog";
import { z } from "zod";
import { SourceTypeSchema } from "@/contracts/rewards";
import { detectChatIntent } from "@/lib/ai/intent";
import { gatewayReplyDeadlineMs } from "@/lib/ai/gateway-deadline";
import { gatewayDropStage, gatewayReplyLogLine, gatewayTimingTap, type GatewayDropStage } from "@/lib/ai/gateway-drop";
import { gatewayHedgeAfterMs, raceHedged, type HedgeCall, type HedgeCallName } from "@/lib/ai/gateway-hedge";
import { isServerAnsweredFreeText } from "@/lib/ai/free-text-path";
import { resolveChatFollowUp } from "@/lib/ai/follow-up";
import { guardGatewayNarrative, isMarketIntent } from "@/lib/ai/gateway-narrative";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import type { PoolScanCardProps } from "@/lib/ai/pool-scan-card";
import { fetchPoolScanProps } from "@/lib/ai/pool-scan-props";
import type { ScoutLogCardProps } from "@/lib/ai/scout-log-card";
import type { TokenSearchCardProps } from "@/lib/ai/token-search-card";
import type { TokenDossierCardProps } from "@/lib/ai/token-dossier-card";
import { fetchTokenDossier } from "@/lib/ai/token-dossier-props";
import { readJsonBody } from "@/lib/http/read-json-object";
import { logInternalError } from "@/lib/http/safe-error";
import { clientAddress, hitRateLimit, RATE_LIMITS, rateLimited } from "@/lib/http/rate-limit";
import {
  MAX_CHAT_MESSAGES,
  MAX_CHAT_TEXT_CHARS,
  MESSAGE_TOO_LONG_ERROR,
  modelHistory,
  TOO_MANY_MESSAGES_ERROR,
} from "@/lib/ai/chat-limits";
import {
  cardsAgree,
  gatewayReplyCards,
  gatewayReplyProse,
  isFillerOnlyProse,
  withAppendedText,
  withServerText,
} from "@/lib/ai/gateway-reply-text";
import { withAdviceDisclaimerText } from "@/lib/ai/free-text-rules";
import { isGroundedToolCardType, type CardEvidence } from "@/lib/ai/ground-tool-card-spec";

/** Chat history is sent in full on every turn; 512 KiB is far above a real session. */
const MAX_CHAT_BODY_BYTES = 512 * 1024;

export const maxDuration = 60;

export type AnOnLUIMessage = UIMessage<
  never,
  {
    [SPEC_DATA_PART]: SpecDataPart;
    "blink-quote": BlinkSwapCardProps;
    "pool-scan": PoolScanCardProps;
    "token-dossier": TokenDossierCardProps;
    "token-dossier-mint": string;
    "scout-log": ScoutLogCardProps;
    "token-search": TokenSearchCardProps;
    "card-evidence": CardEvidence;
    "gateway-market": true;
    "chat-source": "gateway" | "deterministic";
    "server-text": true;
    "grounded-text": true;
  }
>;

const messageSchema = z
  .object({
    id: z.string().optional(),
    role: z.enum(["user", "assistant", "system"]),
    parts: z.array(z.looseObject({ type: z.string() })).optional(),
    content: z.string().optional(),
  })
  .superRefine((message, ctx) => {
    // The visitor's own text is bounded; an assistant turn echoed back is cut instead (see below).
    if (message.role === "assistant") return;
    const tooLong =
      (message.content?.length ?? 0) > MAX_CHAT_TEXT_CHARS ||
      message.parts?.some((part) => part.type === "text" && typeof part.text === "string" && part.text.length > MAX_CHAT_TEXT_CHARS);
    if (tooLong) ctx.addIssue({ code: "custom", message: MESSAGE_TOO_LONG_ERROR });
  });

const chatRequestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(MAX_CHAT_MESSAGES, TOO_MANY_MESSAGES_ERROR),
  room: z.string().optional(),
  activeWallet: z.string().optional(),
  referralCode: z.string().optional(),
  citedMessages: z.array(z.object({
    id: z.string().optional(),
    messageId: z.string().optional(),
    authorAnonId: z.string().optional(),
    authorHandle: z.string().optional(),
    authorWallet: z.string().optional(),
    sourceType: SourceTypeSchema.optional(),
    text: z.string().optional(),
    headline: z.string().optional(),
    snippet: z.string().optional(),
    symbol: z.string().optional(),
  })).optional(),
});

function normalizeIncomingMessages(
  rawMessages: z.infer<typeof messageSchema>[],
): AnOnLUIMessage[] {
  return rawMessages
    .filter(
      (msg) =>
        msg.role === "user" ||
        msg.role === "assistant" ||
        msg.role === "system",
    )
    .map((msg, idx) => {
      const hasValidParts = Array.isArray(msg.parts) && msg.parts.length > 0;
      const parts = hasValidParts
        ? (msg.parts!.map((part) =>
            part.type === "text" && typeof part.text === "string" && part.text.length > MAX_CHAT_TEXT_CHARS
              ? { ...part, text: part.text.slice(0, MAX_CHAT_TEXT_CHARS) }
              : part,
          ) as AnOnLUIMessage["parts"])
        : ([
            {
              type: "text" as const,
              text: typeof msg.content === "string" ? msg.content.slice(0, MAX_CHAT_TEXT_CHARS) : "",
            },
          ] satisfies AnOnLUIMessage["parts"]);

      return {
        id: msg.id || `msg-${idx}-${Date.now()}`,
        role: msg.role === "system" ? "user" : (msg.role ?? "user"),
        parts,
      };
    });
}

function extractLatestUserText(messages: AnOnLUIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== "user") continue;
    const text = msg.parts
      .filter(
        (part): part is { type: "text"; text: string } =>
          part.type === "text" && typeof part.text === "string",
      )
      .map((part) => part.text)
      .join(" ")
      .trim();
    if (text) return text;
  }
  return "";
}

function splitTextForStreaming(text: string): string[] {
  const words = text.split(/(\s+)/);
  const chunks: string[] = [];
  let buffer = "";
  for (const token of words) {
    buffer += token;
    if (buffer.length >= 24) {
      chunks.push(buffer);
      buffer = "";
    }
  }
  if (buffer) {
    chunks.push(buffer);
  }
  return chunks.length > 0 ? chunks : [text];
}

function extractCardFromToolOutput(
  output: unknown,
): { cardType: CardType; props: CardPropsMap[CardType] } | null {
  if (!output || typeof output !== "object") return null;
  const candidate = output as { cardType?: unknown; props?: unknown };
  if (
    typeof candidate.cardType === "string" &&
    isCardType(candidate.cardType) &&
    candidate.props &&
    typeof candidate.props === "object"
  ) {
    return {
      cardType: candidate.cardType,
      props: candidate.props as CardPropsMap[CardType],
    };
  }
  return null;
}

type AnOnLChunk = InferUIMessageChunk<AnOnLUIMessage>;

function fallbackCardChunks({ spec, cards }: Awaited<ReturnType<typeof generateDeterministicFallback>>): AnOnLChunk[] {
  const chunks: AnOnLChunk[] = [];
  for (const card of cards) {
    if (card.type === "BlinkSwapCard") chunks.push({ type: "data-blink-quote", data: card.props });
    // Server-attested scan: the client renders a PoolScanCard only from this or the scan tool output.
    if (card.type === "PoolScanCard") chunks.push({ type: "data-pool-scan", data: card.props });
    // Same for the token dossier (see groundTokenDossierSpec).
    if (card.type === "TokenDossierCard") chunks.push({ type: "data-token-dossier", data: card.props });
    // The scout log renders only from this server part (see groundScoutLogSpec).
    if (card.type === "ScoutLogCard") chunks.push({ type: "data-scout-log", data: card.props });
    // Name/ticker candidates render only from this server part (see groundTokenSearchSpec).
    if (card.type === "TokenSearchCard") chunks.push({ type: "data-token-search", data: card.props });
    // Chart, recap, alpha, RWA, vault, Raw Bin and launch cards render only from this part or
    // their tool output (see groundToolCardSpec): a model-written one carries no server figures.
    if (isGroundedToolCardType(card.type)) chunks.push({ type: "data-card-evidence", data: { cardType: card.type, props: card.props } });
  }
  // A text-only reply (unrecognised request) has no card to render.
  return spec.root ? [...chunks, ...specDataPartsFromSpec(spec)] : chunks;
}

async function prepareVerifiedGatewayStream(
  gatewayStream: ReadableStream<AnOnLChunk>,
  options: {
    requireCard: boolean;
    loadFallbackCards: () => Promise<AnOnLChunk[]>;
    /**
     * Scan or token intent only: the card type that needs server evidence and a loader for the
     * server-attested data part, used when the model skipped the tool.
     */
    evidence?: {
      cardType: CardType;
      dataPartType: string;
      load: () => Promise<AnOnLChunk[]>;
      /** Tool output of `cardType` counts as evidence only if this accepts its props (e.g. same mint). */
      matches?: (props: unknown) => boolean;
    };
    /** Aborted at the reply deadline: cancels the model stream wherever it is being read. */
    signal?: AbortSignal;
  },
): Promise<{ ok: true; stream: ReadableStream<AnOnLChunk> } | { ok: false }> {
  const reader = gatewayStream.getReader();
  // A pending read then resolves as done; after releaseLock the cancel rejects and is ignored.
  options.signal?.addEventListener("abort", () => void reader.cancel("Gateway reply deadline").catch(() => {}), { once: true });
  const bufferedPrefix: AnOnLChunk[] = [];
  let firstContentChunk: AnOnLChunk | null = null;
  let sawSpecChunk = false;
  let lastToolCard: {
    cardType: CardType;
    props: CardPropsMap[CardType];
  } | null = null;
  // A model-written PoolScanCard or TokenDossierCard renders only with evidence (see the ground*Spec helpers).
  let attested = false;
  // A tool card of the evidence type that fails `matches` (e.g. a dossier for a mint the model
  // garbled) is neither evidence nor the fallback card: the server loads the right one instead.
  const acceptToolCard = (card: ReturnType<typeof extractCardFromToolOutput>) => {
    if (!card || !options.evidence || card.cardType !== options.evidence.cardType) return card;
    return !options.evidence.matches || options.evidence.matches(card.props) ? card : null;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        reader.releaseLock();
        return { ok: false };
      }

      if (value.type === "error") {
        await reader.cancel("Gateway stream error").catch(() => {});
        reader.releaseLock();
        return { ok: false };
      }

      if (value.type === "tool-output-available") {
        const extracted = acceptToolCard(extractCardFromToolOutput(value.output));
        if (extracted) {
          lastToolCard = extracted;
          if (extracted.cardType === options.evidence?.cardType) attested = true;
        }
      }

      if (value.type === SPEC_DATA_PART_TYPE) {
        sawSpecChunk = true;
      }

      if (value.type === "start" || value.type === "start-step") {
        bufferedPrefix.push(value);
        continue;
      }

      firstContentChunk = value;
      break;
    }
  } catch {
    reader.releaseLock();
    return { ok: false };
  }

  const stream = new ReadableStream<AnOnLChunk>({
    async start(controller) {
      for (const prefixChunk of bufferedPrefix) {
        controller.enqueue(prefixChunk);
      }
      if (firstContentChunk) {
        controller.enqueue(firstContentChunk);
      }

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          if (value.type === "tool-output-available") {
            const extracted = acceptToolCard(extractCardFromToolOutput(value.output));
            if (extracted) {
              lastToolCard = extracted;
              if (extracted.cardType === options.evidence?.cardType) attested = true;
            }
          }

          if (value.type === SPEC_DATA_PART_TYPE) {
            sawSpecChunk = true;
          }

          if (
            (value.type === "finish-step" || value.type === "finish") &&
            !sawSpecChunk
          ) {
            if (lastToolCard) {
              const toolSpec = specFromCard(
                lastToolCard.cardType,
                lastToolCard.props as never,
              );
              for (const part of specDataPartsFromSpec(toolSpec)) {
                controller.enqueue({
                  type: SPEC_DATA_PART_TYPE,
                  data: part.data,
                });
              }
              sawSpecChunk = true;
            } else if (options.requireCard) {
              const fallbackParts = await options.loadFallbackCards();
              for (const part of fallbackParts) controller.enqueue(part);
              if (fallbackParts.some((part) => part.type === options.evidence?.dataPartType)) attested = true;
              sawSpecChunk = true;
            }
          }

          if (value.type === "finish" && !attested && options.evidence) {
            // The model wrote its own spec without calling the tool: attest real data.
            for (const part of await options.evidence.load()) controller.enqueue(part);
            attested = true;
          }

          controller.enqueue(value);
        }
        controller.close();
      } catch {
        controller.close();
      } finally {
        reader.releaseLock();
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
    },
  });

  return { ok: true, stream };
}

/**
 * Every slash command takes the deterministic path, even with model credentials: the server builds
 * the card from the same one data load the model's tool would make, in a fraction of the time and
 * at no model cost (on anonl.fun on 2026-12-08 `/scan` took 29.6 s and `/token <mint>` ran into the
 * 60 s limit through the model). An unknown command gets the command list. Of free text, only what
 * the server cannot answer alone reaches the model (see isServerAnsweredFreeText).
 */
function isSlashCommand(intent: ReturnType<typeof detectChatIntent>): boolean {
  return Boolean(intent.slashCommand);
}

/**
 * The model's whole reply, or null when it has to be replaced by the deterministic answer: the
 * stream reported an error, was cancelled at the deadline, or closed without a `finish` chunk.
 */
async function collectGatewayReply(stream: ReadableStream<AnOnLChunk>, signal: AbortSignal): Promise<AnOnLChunk[] | null> {
  const chunks: AnOnLChunk[] = [];
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "error") {
        await reader.cancel("Gateway stream error").catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return !signal.aborted && chunks.some((chunk) => chunk.type === "finish") ? chunks : null;
}

/** How long before the model deadline the deterministic data load is started (see POST). */
const FALLBACK_HEAD_START_MS = 1_500;

/** Sent when the deterministic data load itself threw: the reply still ends with `finish`. */
const FALLBACK_FAILED_REPLY = "That request could not be completed just now. Please send it again.";

export function OPTIONS() {
  // Earlier deployments register a Blink even for unavailable pairs.
  return new Response(null, { status: 204, headers: {
    Allow: "OPTIONS, POST",
    "X-Anonl-Read-Only-Swap": "anonl-no-liquidity-v1",
    "Cache-Control": "no-store",
  } });
}

/**
 * Local/CI servers bound to loopback must mint Blink URLs for their own loopback origin
 * even when NEXT_PUBLIC_APP_URL is set to production (e.g. CI browser QA). On Vercel or
 * for any non-loopback Host header, pin to resolveAppOrigin(request) so a forged Host
 * cannot spoof minted links when NEXT_PUBLIC_APP_URL is configured.
 */
function resolveChatOrigin(request: Request): string {
  if (process.env.VERCEL !== "1") {
    try {
      const reqOrigin = new URL(request.url).origin;
      if (isLoopbackHttpUrl(reqOrigin)) return reqOrigin;
    } catch {
      // Ignore malformed request URLs and fall back to resolveAppOrigin.
    }
  }
  return resolveAppOrigin(request);
}

export async function POST(request: Request) {
  // Each turn can call the AI Gateway and CoinGecko: bound per-client rate and body size.
  const limited = rateLimited(request, RATE_LIMITS.chat);
  if (limited) return limited;
  const parsed = chatRequestSchema.safeParse(await readJsonBody(request, MAX_CHAT_BODY_BYTES));
  if (!parsed.success) {
    const capError = parsed.error.issues.find(
      (issue) => issue.message === TOO_MANY_MESSAGES_ERROR || issue.message === MESSAGE_TOO_LONG_ERROR,
    )?.message;
    return Response.json({ error: capError ?? "Expected a chat message list" }, { status: 400 });
  }
  const body = parsed.data;
  const uiMessages = normalizeIncomingMessages(body.messages);
  const promptText = extractLatestUserText(uiMessages);
  if (!promptText) return Response.json({ error: "A user message with text is required" }, { status: 400 });
  const origin = resolveChatOrigin(request);
  const activeWallet = sanitizeChatWallet(body.activeWallet);
  const referralCode = sanitizeChatReferralCode(body.referralCode);
  const intent = detectChatIntent(promptText, body.room, body.citedMessages);
  // "the second one", "which of those is the safest?", "and over 30 days?": resolved against the
  // conversation. The history is client-sent, so only a mint, a scan mode or a chart symbol is
  // taken from it (see follow-up.ts); the reply's figures come from the server's own lookup.
  const followUp = resolveChatFollowUp(promptText, intent, uiMessages, body.room);
  // The same per-IP key the chat limiter uses; it scopes the token dossier's per-caller budget.
  const callerKey = clientAddress(request);

  // One deterministic load per request: the card a gateway reply borrows and the words written
  // for it come from the same data. A failed load is forgotten, so the next caller tries again.
  let fallbackLoad: ReturnType<typeof generateDeterministicFallback> | undefined;
  const loadFallback = () => {
    if (fallbackLoad) return fallbackLoad;
    const load = generateDeterministicFallback({
      promptText,
      room: body.room,
      activeWallet,
      referralCode,
      citedMessages: body.citedMessages,
      origin,
      callerKey,
      followUp,
    });
    fallbackLoad = load;
    load.catch(() => {
      if (fallbackLoad === load) fallbackLoad = undefined;
    });
    return load;
  };

  const withAdviceLine = (text: string, hasCards: boolean) =>
    intent.adviceSeeking ? withAdviceDisclaimerText(text, hasCards) : text;

  const runFallback = async (
    writer: { write: (chunk: AnOnLChunk) => void },
    /**
     * Set when the turn was the model's to answer and it did not: its reply was dropped at this
     * stage, or ("rate_limited") the model-path limit kept the question from being sent at all.
     */
    modelDropped?: GatewayDropStage | "rate_limited",
  ) => {
    // Nothing is written before the load settles, so a failure still yields one complete reply
    // (text, finish-step, finish) and never an `error` chunk that leaves the composer streaming.
    const fallback = await loadFallback().catch((error: unknown) => {
      logInternalError("chat.fallback", error);
      return { summaryText: FALLBACK_FAILED_REPLY, spec: { root: "", elements: {} }, cards: [] };
    });
    // A question the model was asked and did not answer was not misunderstood: say what happened.
    const summaryText =
      modelDropped === "rate_limited"
        ? rateLimitedModelReplyText(fallback.summaryText)
        : modelDropped
          ? droppedModelReplyText(fallback.summaryText, modelDropped)
          : fallback.summaryText;

    writer.write({ type: "start" });
    writer.write({ type: "data-chat-source", data: "deterministic" });
    writer.write({ type: "start-step" });

    // No empty text part: a reply without words carries its card alone.
    if (summaryText.trim()) {
      const textId = `anonl-txt-${Date.now().toString(36)}`;
      writer.write({ type: "text-start", id: textId });
      for (const delta of splitTextForStreaming(summaryText)) {
        writer.write({ type: "text-delta", id: textId, delta });
      }
      writer.write({ type: "text-end", id: textId });
    }

    for (const part of fallbackCardChunks(fallback)) writer.write(part);

    writer.write({ type: "finish-step" });
    writer.write({ type: "finish", finishReason: "stop" });
  };

  const stream = createUIMessageStream<AnOnLUIMessage>({
    execute: async ({ writer }) => {
      // The unavailable mint has no route to discover or Blink to register.
      // `/token` without a valid mint (a name search or the fixed hint): no model can pick a mint.
      // `/token <catalog ticker>` (WIF, SOL): the server says which catalog mint it used, so no model narrates it.
      // `/scout` is always the server's own feed: no model writes or narrates scout findings.
      // Any slash command (`/scan`, `/token <mint>`, `/swap`, `/chart`, `/rwa`, …): the server builds
      // the card with the same single data load the model's tool would make (see isSlashCommand).
      // Free text the server can answer with its own grounded card or read: at once, with no model
      // call and none of the model-path budget (see isServerAnsweredFreeText). A follow-up the
      // conversation resolves, or one with nothing earlier to point to, is one of them.
      if (
        isAnonlNoLiquidityIntent(intent) ||
        (intent.kind === "token" && (!intent.tokenMint || intent.tokenCatalogTicker !== null)) ||
        intent.kind === "scout" ||
        isSlashCommand(intent) ||
        isServerAnsweredFreeText(intent, promptText, followUp) ||
        !hasGatewayCredentials(request.headers)
      ) {
        await runFallback(writer);
        return;
      }
      // The model path has its own tighter per-client limit. Over it the visitor is still
      // answered, on the deterministic path, and no model budget is spent. Counted last, so only
      // turns that would have reached the model use it up. Such a turn was not misunderstood:
      // where the deterministic answer is the unknown reply, it says the limit was reached.
      if (hitRateLimit(RATE_LIMITS.chatGateway, callerKey) !== undefined) {
        await runFallback(writer, "rate_limited");
        return;
      }

      // Open questions, explanations and multi-card asks from here. The model's reply is held until it is
      // complete, under a deadline: a hung or slow model is aborted and the visitor gets the
      // deterministic answer instead.
      const abort = new AbortController();
      const modelStartedAt = Date.now();
      // A second, identical call goes to the other provider when the first is silent for
      // GATEWAY_HEDGE_AFTER_MS; the turn commits to whichever sends a chunk first (see gateway-hedge.ts).
      const calls: Partial<Record<HedgeCallName, { tap: ReturnType<typeof gatewayTimingTap<AnOnLChunk>>; threw: boolean }>> = {};
      let hedge: { hedged: boolean; served: HedgeCallName | null } = { hedged: false, served: null };
      // The call that has claimed the turn so far: known before the race resolves (the deadline log needs it).
      let claimed: HedgeCallName | null = null;
      // The call the turn was committed to; with none, the first call.
      const servedCall = () => calls[hedge.served ?? "primary"];
      const servedTiming = () => servedCall()?.tap.timing ?? gatewayTimingTap<AnOnLChunk>(modelStartedAt).timing;
      // One line per dropped model reply: the stage and timings, never prompt or user text.
      const logDrop = (stage: GatewayDropStage) =>
        console.warn(gatewayReplyLogLine(stage, Date.now() - modelStartedAt, servedTiming(), hedge));
      const startModelCall = async (call: HedgeCall): Promise<AnOnLChunk[] | null> => {
        const tap = gatewayTimingTap<AnOnLChunk>(modelStartedAt);
        const state = { tap, threw: false };
        calls[call.name] = state;
        const claim = () => {
          const mine = call.claim();
          if (mine) claimed = call.name;
          return mine;
        };
        return (async (): Promise<AnOnLChunk[] | null> => {
        const agent = createAnOnLAgent({
          room: body.room,
          origin,
          activeWallet,
          referralCode,
          citedMessages: body.citedMessages,
          callerKey,
          route: call.name,
          // Only the committed call's tools run: a Blink is registered and a lookup budget charged once.
          mayRunTools: claim,
          // No `stopAfterToolCard`: a market ask reaches the model only when it asks for more than
          // one card (see isServerAnsweredFreeText), and that can take a second tool step.
        });

        // Older turns stay on the page: the model reads the newest few only.
        const modelMessages = await convertToModelMessages(modelHistory(uiMessages), {
          tools: agent.tools,
          ignoreIncompleteToolCalls: true,
        });

        const result = await agent.stream({
          prompt: modelMessages,
          abortSignal: call.signal,
        });

        // The first chunk of either call commits the turn to that call and aborts the other.
        const claimAtFirstChunk = new TransformStream<AnOnLChunk, AnOnLChunk>({
          transform(chunk, controller) {
            if (chunk.type !== "start") claim();
            controller.enqueue(chunk);
          },
        });
        const gatewayStream = pipeJsonRender(
          result.toUIMessageStream<AnOnLUIMessage>({ sendReasoning: false }).pipeThrough(tap.transform).pipeThrough(claimAtFirstChunk),
        );

        const verified = await prepareVerifiedGatewayStream(gatewayStream, {
          signal: call.signal,
          requireCard: isMarketIntent(intent.kind),
          loadFallbackCards: async () => fallbackCardChunks(await loadFallback()),
          evidence:
            intent.kind === "scan"
              ? {
                  cardType: "PoolScanCard",
                  dataPartType: "data-pool-scan",
                  load: async () => [{ type: "data-pool-scan", data: await fetchPoolScanProps({ mode: intent.scanMode }) }],
                }
              : intent.kind === "token" && intent.tokenMint
                ? {
                    cardType: "TokenDossierCard",
                    dataPartType: "data-token-dossier",
                    // Bind the dossier to the mint the user typed, not the one the model passed.
                    matches: (props) =>
                      Boolean(props && typeof props === "object" && (props as { requestedMint?: unknown }).requestedMint === intent.tokenMint),
                    load: async () => {
                      const lookup = await fetchTokenDossier(intent.tokenMint as string, { callerKey });
                      return lookup.found ? [{ type: "data-token-dossier", data: lookup.props }] : [];
                    },
                  }
                : undefined,
        });
        if (!verified.ok) return null;
        return collectGatewayReply(verified.stream.pipeThrough(guardGatewayNarrative<AnOnLChunk>(intent.kind)), call.signal);
        })().catch(() => {
          state.threw = true;
          return null;
        });
      };
      const gatewayReply = raceHedged<AnOnLChunk[]>({
        hedgeAfterMs: gatewayHedgeAfterMs(),
        signal: abort.signal,
        start: startModelCall,
      }).then((result) => {
        hedge = { hedged: result.hedged, served: result.served };
        return result.reply;
      });

      const deadlineMs = gatewayReplyDeadlineMs();
      let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<null>((resolve) => {
        deadlineTimer = setTimeout(() => resolve(null), deadlineMs);
      });
      // A model still silent this close to the deadline will probably be replaced: start the
      // deterministic load now, so the reply at the deadline does not also wait for a cold load
      // (measured: up to 1 s more). It is the same single load the fallback would make.
      const warmTimer = setTimeout(() => void loadFallback().catch(() => {}), Math.max(0, deadlineMs - FALLBACK_HEAD_START_MS));
      const DEADLINE_HIT = Symbol("deadline");
      const raced = await Promise.race([gatewayReply, deadline.then(() => DEADLINE_HIT)]);
      clearTimeout(deadlineTimer);
      clearTimeout(warmTimer);
      const reply = raced === DEADLINE_HIT ? null : (raced as AnOnLChunk[] | null);

      if (!reply) {
        // At the deadline the race has not resolved: say whether a second call was running, and
        // log the call that had claimed the turn (it may have been mid-reply), if any.
        if (raced === DEADLINE_HIT) hedge = { hedged: Boolean(calls.hedge), served: claimed };
        const stage = gatewayDropStage({
          deadlineHit: raced === DEADLINE_HIT,
          threw: servedCall()?.threw ?? false,
          sawError: servedTiming().sawError,
          sawFinish: servedTiming().sawFinish,
        });
        logDrop(stage);
        // Stops the model calls and cancels their streams; a reply that already failed is unaffected.
        abort.abort();
        await runFallback(writer, stage);
        return;
      }

      // The server's own parts go after the model's `start`, never before it: `start` carries the
      // message id, and a part written earlier makes the page keep a second, empty assistant message.
      const startIndex = reply.findIndex((chunk) => chunk.type === "start");
      let out: AnOnLChunk[] = [
        ...(startIndex === -1 ? [{ type: "start" } as AnOnLChunk] : reply.slice(0, startIndex + 1)),
        { type: "data-chat-source", data: "gateway" },
        // The client renders only dossiers for the mint the user typed (groundTokenDossierSpec).
        ...(intent.kind === "token" && intent.tokenMint
          ? [{ type: "data-token-dossier-mint", data: intent.tokenMint } as AnOnLChunk]
          : []),
        ...reply.slice(startIndex + 1),
      ];

      // A free-text question always gets words. The guard drops model prose for a market request,
      // the page hides it beside an unasked market card, and what is left of it elsewhere can be
      // nothing but "[figure removed]". Then the server's own deterministic text is sent instead.
      const prose = gatewayReplyProse(out);
      if (prose.hidden || isFillerOnlyProse(prose.text)) {
        // What the page will render, after the same grounding: a stubbed card is not described.
        const shown = await gatewayReplyCards(out).catch(() => []);
        const fallback = await loadFallback().catch(() => null);
        let serverText: string | null = null;
        if (fallback && cardsAgree(fallback.cards, shown)) {
          // Same cards as the deterministic answer: its summary (advice line included) fits as written.
          serverText = fallback.summaryText;
        } else if (shown.length > 0) {
          // The model chose another card: describe that card from its own props, or not at all.
          const lines = shown.map(marketCardSummary);
          if (lines.every((line): line is string => Boolean(line))) {
            serverText = withAdviceLine([...new Set(lines)].join(" "), true);
          }
        }
        if (!serverText?.trim()) {
          // No server text fits what the reply shows (for example a card the page stubs for lack
          // of server data): the whole deterministic answer instead, text and cards together.
          logDrop("unverified");
          await runFallback(writer, "unverified");
          return;
        }
        out = withServerText(out, serverText);
      } else {
        // Same rule as the deterministic path (generateDeterministicFallback): an advice ask always
        // carries the "not investment advice" line, whatever the model wrote.
        const hasCards = out.some((chunk) => chunk.type === SPEC_DATA_PART_TYPE || chunk.type === "tool-output-available");
        const withLine = withAdviceLine(prose.text, hasCards);
        if (withLine !== prose.text) out = withAppendedText(out, withLine.slice(prose.text.length).trim());
      }
      if (process.env.ANONL_GATEWAY_TIMING === "1") {
        console.info(gatewayReplyLogLine("answered", Date.now() - modelStartedAt, servedTiming(), hedge));
      }
      for (const chunk of out) writer.write(chunk);
    },
    onError: () => "AnOnL chat stream encountered an error.",
  });

  return createUIMessageStreamResponse({ stream });
}
