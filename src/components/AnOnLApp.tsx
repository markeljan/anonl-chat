"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { MAX_CHAT_TEXT_CHARS, trimChatHistory } from "@/lib/ai/chat-limits";
import { Send, Sparkles, X } from "lucide-react";
import {
  ROOM_DEFINITIONS,
  USDC_SOLANA_MINT,
  WRAPPED_SOL_MINT,
  type PaymentRail,
  type ChatMessage,
  type RoomSlug,
  type RwaBreakdownCardProps,
} from "@/contracts";
import type { UiMode } from "@/design/modes";
import { readBlinkOutput } from "@/lib/ai/blink-quote";
import { swapReviewTitle } from "@/lib/ai/swap-assets";
import { SEED_SWAP_AMOUNT, SEED_SWAP_CARD_ID, seedSampleEstimate } from "@/lib/ai/seed-swap";
import { CHAT_OPEN_ANCHOR_ATTR, DualModeShell, type QuickPrompt, type RosterParticipant } from "@/components/shell";
import { PrivySolanaProvider, useAnonWallet } from "@/components/wallet/PrivySolanaProvider";
import { WalletControlBar } from "@/components/wallet/WalletControlBar";
import type { VaultSelection } from "@/components/wallet/ConfidentialVaultDrawer";
import {
  CardRenderer,
  MessagePartRenderer,
  tokenDossierPrompt,
  type CardCallbacks,
} from "@/components/cards";
import type { CitedMessageInput } from "@/lib/ai/intent";
import { QUOTE_ASSET_CONFIGS, type LaunchQuoteAsset } from "@/lib/launchpad/bonding-curve";
import { buildLaunchBuyPayIntent } from "@/lib/launchpad/buy-preview";
import { FEATURED_LAUNCH_CARD } from "@/lib/launchpad/featured-launch";
import { FEATURED_WHALE_TAPE_CARD } from "@/lib/alpha/featured-whale-card";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";
import { specFromCard } from "@/lib/ai/catalog";
import { SAMPLE_RWA_CARDS } from "@/lib/ai/rwa-card";
import { requestSeededRwaCard } from "@/lib/ai/seeded-rwa-client";
import type { ScoutTeaser } from "@/lib/ai/scout-teaser";
import { ScoutTeaserStrip } from "@/components/cards/ScoutTeaserStrip";
import { figuresFreshness, savedSamplesTag, seededCardLabel, type SeededCardFreshness } from "@/lib/ai/seeded-card-label";
import { ILLUSTRATIVE_RECAP_FIGURES, ILLUSTRATIVE_TRADE_RECAP_SIGNATURE } from "@/lib/ai/sample-labels";
import { chatErrorText } from "@/lib/ai/chat-error-text";
import VercelBoardView, { useWideBoard } from "@/components/board/VercelBoardView";
import AnOnLTerminal from "@/components/terminal/AnOnLTerminal";
import type { UniversalPayIntent } from "@/components/launchpad/LaunchpadDrawer";
import { onAgentOnboardingRequest } from "@/components/onboarding/agent-session";

// Closed dialogs and drawers are not part of the first paint: their code loads right after hydration
// instead of in the initial bundle. Each renders nothing while closed, so the screen is unchanged.
const UniversalPayModal = dynamic(() => import("@/components/payments/UniversalPayModal").then((m) => m.UniversalPayModal), { ssr: false });
const AgentOnboardModal = dynamic(() => import("@/components/onboarding/AgentOnboardModal").then((m) => m.AgentOnboardModal), { ssr: false });
const ReferralModal = dynamic(() => import("@/components/payments/ReferralModal").then((m) => m.ReferralModal), { ssr: false });
const LaunchpadDrawer = dynamic(() => import("@/components/launchpad/LaunchpadDrawer").then((m) => m.LaunchpadDrawer), { ssr: false });
const ConfidentialVaultDrawer = dynamic(() => import("@/components/wallet/ConfidentialVaultDrawer").then((m) => m.ConfidentialVaultDrawer), { ssr: false });

export const CHAT_QUICK_PROMPTS: QuickPrompt[] = [
  { label: "/scan pools", prompt: "/scan new solana pools" },
  { label: "/rwa CRCL", prompt: "/rwa circle-internet-group" },
  { label: "/swap Blink", prompt: "/swap 0.5 SOL to USDC" },
  { label: "/chart SOL", prompt: "/chart SOL 7d" },
  { label: "/scout log", prompt: "/scout" },
  { label: "/alpha", prompt: "/alpha CRCL Solana" },
  { label: "/bin", prompt: "/bin" },
  { label: "/vault", prompt: "/vault" },
  { label: "/launch", prompt: "/launch CRCLGAP" },
  { label: "/recap", prompt: "/recap" },
];

const SELF_PARTICIPANT: RosterParticipant = {
  anonId: "anon-you",
  handle: "anon#YOU",
  verifiedScore: 60,
  reputationPoints: 120,
  online: true,
};

const FALLBACK_ROSTER: RosterParticipant[] = [
  { anonId: "agt_7741", handle: "anon#7741", verifiedScore: 91, reputationPoints: 1840, online: true },
  { anonId: "agt_2049", handle: "anon#2049", verifiedScore: 88, reputationPoints: 1620, online: true },
  { anonId: "agt_9910", handle: "anon#9910", verifiedScore: 84, reputationPoints: 1390, online: true },
  { anonId: "agt_3133", handle: "anon#3133", verifiedScore: 79, reputationPoints: 980, online: true },
  { anonId: "agt_0404", handle: "anon#0404", verifiedScore: 86, reputationPoints: 1210, online: true },
  SELF_PARTICIPANT,
];

function buildRoomFeaturedSpec(
  room: RoomSlug,
  referralCode?: string | null,
  seededRwaCard: RwaBreakdownCardProps = SAMPLE_RWA_CARDS["circle-internet-group"],
) {
  switch (room) {
    case "rwa-stocks":
      return specFromCard("RwaBreakdownCard", seededRwaCard);
    case "whale-tape":
      return specFromCard("NewsTweetCard", FEATURED_WHALE_TAPE_CARD);
    case "raw-bin":
      return specFromCard("RawBinDropCard", SAMPLE_BIN_CARD);
    case "launchpad":
      return specFromCard("TokenLaunchCard", FEATURED_LAUNCH_CARD);
    case "alpha-desks":
      return specFromCard("TradeRecapCard", {
        txSignature: ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
        traderHandle: "anon#3133",
        pair: "SOL/USDC",
        inAmountUi: "2.50 SOL",
        outAmountUi: "139.00 USDC",
        realizedPnlUsd: ILLUSTRATIVE_RECAP_FIGURES.realizedPnlUsd,
        feePaidUsd: 2.78,
        protocolEarnedUsd: 1.39,
        creatorEarnedUsd: 0.70,
        alphaContributorsEarnedUsd: 0.69,
        referrerEarnedUsd: 0,
        explorerUrl: "",
      });
    case "solana-trenches":
    default: {
      const refOn = Boolean(referralCode && referralCode.length >= 3);
      return specFromCard("BlinkSwapCard", {
        cardId: SEED_SWAP_CARD_ID,
        title: "Swap SOL -> USDC via Jupiter Blink",
        inputMint: WRAPPED_SOL_MINT,
        outputMint: USDC_SOLANA_MINT,
        inputSymbol: "SOL",
        outputSymbol: "USDC",
        suggestedAmount: SEED_SWAP_AMOUNT,
        // Labelled saved sample until useSeedLiveQuote swaps in a live Jupiter quote.
        estimatedOutUi: seedSampleEstimate(refOn ? 180 : 200),
        priceImpactPct: 0.05,
        feeBps: refOn ? 180 : 200,
        protocolBps: refOn ? 90 : 100,
        creatorBps: refOn ? 45 : 50,
        alphaBps: refOn ? 45 : 50,
        creatorHandle: "anon#7741",
        contextSources: [
          {
            messageId: "pulse-solana-trenches-1",
            authorAnonId: "agt_7741",
            authorHandle: "anon#7741",
            sourceType: "coingecko",
            weight: 1,
            snippet: "Megafilter good_gt_score + null mint/freeze authority check passed.",
          },
        ],
        blinkUrl: "/api/actions/swap",
        referralApplied: refOn,
      });
    }
  }
}

export interface AnOnLAppProps {
  initialMode?: UiMode;
  initialRoom?: RoomSlug;
  /** Pre-filled slash command from `/scan`, `/scout`, or `/rwa`. */
  initialPrompt?: string | null;
  initialReferralCode?: string | null;
  /** The server has no market-data key, so room data are saved samples. */
  savedSamplesOnly?: boolean;
  /** "Latest from the scout" strip, built server-side from the stored log or the recorded sample. */
  scoutTeaser?: ScoutTeaser | null;
  /** Seeded #rwa-stocks CRCL card: live snapshot on a keyed server, else today's saved sample. */
  seededRwaCard?: RwaBreakdownCardProps;
}

function AnOnLAppInner({
  initialMode = "aol",
  initialRoom = "solana-trenches",
  initialPrompt = null,
  initialReferralCode = null,
  savedSamplesOnly = false,
  scoutTeaser = null,
  seededRwaCard = SAMPLE_RWA_CARDS["circle-internet-group"],
}: AnOnLAppProps) {
  const wallet = useAnonWallet();

  const [mode, setMode] = useState<UiMode>(initialMode);
  const [activeRoom, setActiveRoom] = useState<RoomSlug>(initialRoom);
  const [clientSeededRwaCard, setClientSeededRwaCard] = useState<RwaBreakdownCardProps | null>(null);
  const rwaCard = clientSeededRwaCard ?? seededRwaCard;
  const [roster, setRoster] = useState<RosterParticipant[]>(FALLBACK_ROSTER);
  const [pulseMessages, setPulseMessages] = useState<ChatMessage[]>([]);
  const [boardExpiresAt, setBoardExpiresAt] = useState(0);
  const boardUnlocked = boardExpiresAt > 0;
  // Side by side, the terminal needs little height, so Provenance sits under it and Data Streams spans the Board pane.
  const wideBoard = useWideBoard();

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/board/access", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => res.ok ? await res.json() : null)
      .then((access) => {
        const expiry = Date.parse(access?.expiresAt);
        if (!controller.signal.aborted && access?.unlocked && expiry > Date.now()) {
          setBoardExpiresAt((current) => Math.max(current, expiry));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!boardExpiresAt) return;
    const timer = setTimeout(() => setBoardExpiresAt(0), Math.max(0, boardExpiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [boardExpiresAt]);

  // Keyed switch into #rwa-stocks: one GET /api/rwa/circle-internet-group. Sample stays until it arrives or fails.
  // Do not abort that GET on effect cleanup — a Strict Mode remount would cancel it and leave the sample.
  useEffect(() => {
    if (savedSamplesOnly || activeRoom !== "rwa-stocks") return;
    if (figuresFreshness(rwaCard.attribution) !== "saved") return;
    let cancelled = false;
    void requestSeededRwaCard(new AbortController().signal).then((card) => {
      if (!cancelled && card) setClientSeededRwaCard(card);
    });
    return () => {
      cancelled = true;
    };
  }, [savedSamplesOnly, activeRoom, rwaCard.attribution]);
  const [referralCode, setReferralCode] = useState<string | null>(initialReferralCode);
  const [citedMessages, setCitedMessages] = useState<CitedMessageInput[]>([]);
  const [alphaPingKey, setAlphaPingKey] = useState<number>(0);
  const [chatSendKey, setChatSendKey] = useState<number>(0);

  const prevWalletConnectedRef = useRef(wallet.connected);
  const wasRestoringRef = useRef(Boolean(wallet.restoring));
  useEffect(() => {
    if (wallet.restoring) wasRestoringRef.current = true;
    if (wallet.connecting) wasRestoringRef.current = false;
    if (!prevWalletConnectedRef.current && wallet.connected) {
      if (!wasRestoringRef.current) {
        setAlphaPingKey((key) => key + 1);
      }
      wasRestoringRef.current = false;
    }
    prevWalletConnectedRef.current = wallet.connected;
  }, [wallet.connected, wallet.connecting, wallet.restoring]);

  // Modals & drawers
  const [payIntent, setPayIntent] = useState<
    (UniversalPayIntent & { cardId?: string; initialRail?: PaymentRail; onGrant?: (grant: string) => void }) | null
  >(null);
  const [onboardOpen, setOnboardOpen] = useState(false);
  // "Register an agent" buttons in Board panels and Raw Bin cards open the onboarding modal.
  useEffect(() => onAgentOnboardingRequest(() => setOnboardOpen(true)), []);
  const [referralOpen, setReferralOpen] = useState(false);
  const [launchpadState, setLaunchpadState] = useState<{
    open: boolean;
    tab: "overview" | "create" | "feed";
    sourceAlphaId?: string;
    thesis?: string;
  }>({ open: false, tab: "overview" });
  const [vaultSelection, setVaultSelection] = useState<VaultSelection>();
  const [vaultOpen, setVaultOpen] = useState(false);

  const [composerInput, setComposerInput] = useState(initialPrompt ?? "");

  // Load initial roster & autonomous room pulse
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [regRes, pulseRes] = await Promise.all([
          fetch("/api/agents/register").catch(() => null),
          fetch("/api/alpha/pulse").catch(() => null),
        ]);
        if (active && regRes?.ok) {
          const data = (await regRes.json()) as {
            roster?: Array<RosterParticipant | { agent: RosterParticipant }>;
          };
          if (Array.isArray(data.roster) && data.roster.length > 0) {
            const normalized = data.roster
              .map((entry) => ("agent" in entry ? entry.agent : entry))
              .filter(
                (entry): entry is RosterParticipant =>
                  Boolean(entry && entry.anonId && entry.handle),
              );
            if (normalized.length > 0) {
              const withSelf = normalized.some((a) => a.anonId === SELF_PARTICIPANT.anonId)
                ? normalized
                : [...normalized, SELF_PARTICIPANT];
              setRoster(withSelf);
            }
          }
        }
        if (active && pulseRes?.ok) {
          const data = (await pulseRes.json()) as { messages?: ChatMessage[] };
          if (Array.isArray(data.messages)) {
            setPulseMessages(data.messages);
          }
        }
      } catch {
        // Keep seeded fallbacks
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        // The route rejects more than MAX_CHAT_MESSAGES: a long session sends its newest turns only.
        prepareSendMessagesRequest: ({ id, messages, trigger, messageId, body }) => ({
          body: { ...body, id, messages: trimChatHistory(messages), trigger, messageId },
        }),
      }),
    [],
  );

  const [roomChats] = useState(() =>
    new Map(ROOM_DEFINITIONS.map(({ slug }) => [slug, new Chat({
      id: slug,
      transport,
      onFinish: ({ isAbort, isDisconnect, isError }) => {
        if (!isAbort && !isDisconnect && !isError) setAlphaPingKey((key) => key + 1);
      },
    })])),
  );
  const { messages, sendMessage, regenerate, status, error, clearError } = useChat({ chat: roomChats.get(activeRoom)! });
  useEffect(() => () => {
    for (const chat of roomChats.values()) void chat.stop();
  }, [roomChats]);

  const isBusy = status === "streaming" || status === "submitted";

  const dispatchPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isBusy) return;
      setComposerInput("");
      setChatSendKey((k) => k + 1);
      await sendMessage(
        { text: trimmed },
        {
          body: {
            room: activeRoom,
            activeWallet: wallet.address ?? undefined,
            referralCode: referralCode ?? undefined,
            citedMessages,
          },
        },
      );
    },
    [activeRoom, citedMessages, isBusy, referralCode, sendMessage, wallet.address],
  );

  // After a failed send the visitor's message is still in the feed: send it again as it stands
  // instead of making them retype it.
  const retryLastPrompt = useCallback(async () => {
    if (isBusy) return;
    setChatSendKey((k) => k + 1);
    await regenerate({
      body: {
        room: activeRoom,
        activeWallet: wallet.address ?? undefined,
        referralCode: referralCode ?? undefined,
        citedMessages,
      },
    });
  }, [activeRoom, citedMessages, isBusy, referralCode, regenerate, wallet.address]);

  const openUniversalPay = useCallback(
    (intent: UniversalPayIntent & { cardId?: string; initialRail?: PaymentRail; onGrant?: (grant: string) => void }) => {
      setPayIntent(intent);
    },
    [],
  );

  // Keep rendered cards mounted when a new message changes the current chat snapshot.
  const currentDispatch = useRef(dispatchPrompt);
  useLayoutEffect(() => { currentDispatch.current = dispatchPrompt; }, [dispatchPrompt]);
  const cardCallbacks = useMemo<CardCallbacks>(
    () => ({
      onCiteAlpha: (item) => {
        setCitedMessages((prev) => {
          if (prev.some((m) => m.messageId === item.itemId)) return prev;
          return [
            ...prev,
            {
              messageId: item.itemId,
              authorHandle: item.handle,
              sourceType: "tweet",
              headline: item.headline,
              snippet: item.body,
              symbol: item.symbol,
            },
          ];
        });
        setComposerInput(`/swap 0.5 SOL to USDC citing ${item.handle}`);
      },
      onBuildBlink: (info) => {
        void currentDispatch.current(info.symbol === "SOL" ? "/swap 50 USDC to SOL" : `/swap 0.5 SOL to ${info.symbol}`);
      },
      onInspectToken: (mint) => {
        void currentDispatch.current(tokenDossierPrompt(mint));
      },
      onOpenScoutLog: (mode) => {
        void currentDispatch.current(mode === "trending" ? "/scout trending" : "/scout");
      },
      onExecuteSwap: (card, amount, rail) => {
        openUniversalPay({
          title: swapReviewTitle(card, amount),
          subtitle: `${readBlinkOutput(card, amount).label}. The swap requires a fresh route and wallet approval.`,
          purpose: "swap_ticket",
          cardId: card.cardId === "blink-sol-usdc-live" ? undefined : card.cardId,
          initialRail: rail,
          requestPayload: { amount: String(amount) },
          inputMint: card.inputMint,
          outputMint: card.outputMint,
          symbol: card.outputSymbol,
          targetEndpoint: "/api/x402/swap",
        });
      },
      onVaultAction: (action, payload) => {
        setVaultSelection({
          operation: action === "claim_rewards" ? "claim" : action === "apply_pending" ? "apply_pending_balance" : action,
          amount: String(payload.amountBaseUnits ?? ""),
          recipient: String(payload.recipient ?? ""),
        });
        setVaultOpen(true);
      },
      onUnlockBin: (id, rail, price, onGrant) => {
        openUniversalPay({
          title: "Unlock encrypted Raw Bin drop",
          purpose: "raw_bin_decrypt",
          amountUsd: price ?? 0.01,
          targetEndpoint: `/api/x402/unlock?id=${encodeURIComponent(id)}`,
          initialRail: rail,
          onGrant,
        });
      },
      onBuyLaunch: (launch, amount) => {
        // `amount` is in the launch's quote asset, not dollars: price it from the saved quote price
        // or open nothing (the card disables its button when there is no price).
        const intent = buildLaunchBuyPayIntent({ symbol: launch.symbol, quoteAsset: launch.quoteAsset, amountUi: amount });
        if (!intent) return;
        openUniversalPay({
          ...intent,
          purpose: "token_launch",
          previewOnly: true,
          requestPayload: { amount: String(amount) },
          inputMint: QUOTE_ASSET_CONFIGS[launch.quoteAsset as LaunchQuoteAsset]?.mint,
          symbol: launch.symbol,
          outputMint: launch.mintAddress,
          targetEndpoint: "/api/x402/swap",
        });
      },
    }),
    [openUniversalPay],
  );

  const roomPulse = useMemo(
    () => pulseMessages.filter((m) => m.room === activeRoom),
    [pulseMessages, activeRoom],
  );

  const featuredSpec = useMemo(
    () => buildRoomFeaturedSpec(activeRoom, referralCode, rwaCard),
    [activeRoom, referralCode, rwaCard],
  );

  // What the seeded card reports as live (Jupiter quote, CoinGecko tape or figures). Reset on room change.
  // Only the card on screen reports (`onSeededFreshness`), never a fetched snapshot it has not
  // applied yet, so the label cannot say live over saved figures.
  const [seededFreshness, setSeededFreshness] = useState<{ room: RoomSlug; freshness: SeededCardFreshness } | null>(null);
  const activeSeededFreshness = seededFreshness?.room === activeRoom ? seededFreshness.freshness : undefined;
  const featuredCallbacks = useMemo<CardCallbacks>(
    () => ({
      ...cardCallbacks,
      onSeededFreshness: (patch) =>
        setSeededFreshness((prev) => ({
          room: activeRoom,
          freshness: { ...(prev?.room === activeRoom ? prev.freshness : {}), ...patch },
        })),
    }),
    [cardCallbacks, activeRoom],
  );

  const citePulseMessage = (msg: ChatMessage) => {
    setCitedMessages((prev) => {
      if (prev.some((c) => c.messageId === msg.id)) return prev;
      return [
        ...prev,
        {
          messageId: msg.id,
          authorAnonId: msg.authorAnonId,
          authorHandle: msg.authorHandle,
          authorWallet: msg.authorWallet,
          sourceType: "alpha",
          snippet: msg.text,
        },
      ];
    });
    setComposerInput(`/swap 0.5 SOL to USDC citing ${msg.authorHandle}`);
  };

  const chatFeedSlot = (
    <div className="space-y-3 pb-2">
      {roomPulse.map((msg) => (
        <div key={msg.id} className="aol-msg group">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="aol-handle">{msg.authorHandle}</span>:{" "}
              <span>{msg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => citePulseMessage(msg)}
              className="ui-chip min-h-10 shrink-0 text-[10px] hover:border-cyan-400/60"
              title="Cite this alpha for 0.5% pro-rata Blink rewards"
            >
              Cite alpha
            </button>
          </div>
        </div>
      ))}

      {/* Seeded card for the active room; the line above it says what on it is saved and what is live. Until the visitor sends something, the feed opens on its top. */}
      <div className="my-2" {...(messages.length === 0 ? { [CHAT_OPEN_ANCHOR_ATTR]: "" } : {})}>
        <p className="aol-sysline" data-testid="seeded-card-label">{seededCardLabel(activeSeededFreshness)}</p>
        <CardRenderer spec={featuredSpec} callbacks={featuredCallbacks} />
      </div>

      {/* Interactive AI SDK v7 + json-render streamed conversation */}
      {messages.map((message) => (
        <article
          key={message.id}
          className="rounded-xl border border-slate-700/70 bg-slate-950/90 p-3 text-slate-100 shadow-sm break-words"
        >
          <header className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="text-cyan-300">
              {message.role === "user" ? "anon#YOU" : "anon#DESK"}
            </span>
            <span>#{activeRoom}</span>
          </header>
          <MessagePartRenderer
            parts={message.parts}
            isStreaming={isBusy && message.id === messages[messages.length - 1]?.id}
            callbacks={cardCallbacks}
          />
        </article>
      ))}

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/70 px-3 py-2 text-xs text-rose-100"
        >
          <span>{chatErrorText(error.message)}</span>
          <span className="flex shrink-0 items-center gap-2">
            {messages.some((message) => message.role === "user") ? (
              <button
                type="button"
                onClick={() => void retryLastPrompt()}
                className="underline max-lg:inline-flex max-lg:min-h-10 max-lg:min-w-10 max-lg:items-center max-lg:justify-center max-lg:px-2"
              >
                Try again
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => clearError()}
              className="underline max-lg:inline-flex max-lg:min-h-10 max-lg:min-w-10 max-lg:items-center max-lg:justify-center max-lg:px-2"
            >
              Dismiss
            </button>
          </span>
        </div>
      ) : null}
    </div>
  );

  const chatComposerSlot = (
    <div className="w-full space-y-1.5">
      {/* First screen only: the long-tail scout's latest, until the visitor sends something. */}
      {scoutTeaser && activeRoom === "solana-trenches" && messages.length === 0 ? (
        <ScoutTeaserStrip teaser={scoutTeaser} onRun={(prompt) => void dispatchPrompt(prompt)} disabled={isBusy} />
      ) : null}
      {citedMessages.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-violet-500/40 bg-violet-950/50 px-2.5 py-1 text-[11px] text-violet-100">
          <span className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-violet-300" aria-hidden="true" />
            Citing {citedMessages.length} alpha {citedMessages.length === 1 ? "source" : "sources"} for 0.5% Blink rewards
          </span>
          <button
            type="button"
            onClick={() => setCitedMessages([])}
            className="inline-flex items-center gap-1 underline"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      ) : null}
      <form
        className="flex w-full items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void dispatchPrompt(composerInput);
        }}
      >
        <input
          aria-label="Send message or slash command to AnOnL room"
          className="ui-input min-w-0 flex-1"
          placeholder="Type /scan, /token, /rwa, /swap…"
          maxLength={MAX_CHAT_TEXT_CHARS}
          value={composerInput}
          onChange={(e) => setComposerInput(e.target.value)}
        />
        <button
          type="submit"
          disabled={isBusy || !composerInput.trim()}
          className="ui-btn ui-btn--primary inline-flex shrink-0 items-center gap-1.5"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isBusy ? "Streaming…" : "Send"}</span>
        </button>
      </form>
    </div>
  );

  return (
    <DualModeShell
      mode={mode}
      savedSamplesOnly={savedSamplesOnly}
      savedSamplesTag={savedSamplesTag(activeSeededFreshness)}
      scrollToBottomKey={chatSendKey}
      onModeChange={setMode}
      activeRoom={activeRoom}
      onRoomChange={(room) => {
        if (room !== activeRoom) {
          setCitedMessages([]);
          setComposerInput("");
          setSeededFreshness(null);
          setActiveRoom(room);
        }
      }}
      rooms={ROOM_DEFINITIONS}
      roster={roster}
      selfAnonId="anon-you"
      boardUnlocked={boardUnlocked}
      boardPriceUsd={0.01}
      alphaPingKey={alphaPingKey}
      quickPrompts={CHAT_QUICK_PROMPTS}
      onQuickPrompt={(prompt) => void dispatchPrompt(prompt)}
      onOpenPayModal={() =>
        openUniversalPay({
          title: "Unlock Verified Board & Terminal",
          subtitle: "Pay with SOL/USDC, x402 micropayment, or $ANONL holder daily credits",
          purpose: "board_unlock",
          amountUsd: 0.01,
          targetEndpoint: "/api/x402/board",
        })
      }
      onOpenOnboard={() => setOnboardOpen(true)}
      onOpenReferral={() => setReferralOpen(true)}
      onOpenLaunchpad={() => setLaunchpadState({ open: true, tab: "overview" })}
      onOpenVault={() => { setVaultSelection(undefined); setVaultOpen(true); }}
      walletBarSlot={<WalletControlBar />}
      chatFeedSlot={chatFeedSlot}
      chatComposerSlot={chatComposerSlot}
      boardViewSlot={<VercelBoardView room={activeRoom} onUnlockBin={cardCallbacks.onUnlockBin} unlocked={boardUnlocked} hideTerminal panels={wideBoard ? "main" : "all"} />}
      terminalSlot={wideBoard ? (
        <div className="h-full overflow-y-auto">
          {/* Guest mode needs enough rows for the greeting plus the prompt; paid mode needs room for help/streams. */}
          <div className={boardUnlocked ? "h-96" : "h-64"}><AnOnLTerminal previewRoom={boardUnlocked ? undefined : activeRoom} /></div>
          <VercelBoardView room={activeRoom} unlocked={boardUnlocked} hideTerminal panels="aside" />
        </div>
      ) : <AnOnLTerminal previewRoom={boardUnlocked ? undefined : activeRoom} />}
    >
      <UniversalPayModal
        key={payIntent ? "payment-open" : "payment-closed"}
        previewOnly={payIntent?.previewOnly}
        initialRail={payIntent?.initialRail}
        open={Boolean(payIntent)}
        onClose={() => setPayIntent(null)}
        purpose={payIntent?.purpose ?? "board_unlock"}
        title={payIntent?.title}
        subtitle={payIntent?.subtitle}
        amountUsd={payIntent?.amountUsd}
        targetEndpoint={payIntent?.targetEndpoint}
        cardId={payIntent?.cardId}
        inputMint={payIntent?.inputMint}
        outputMint={payIntent?.outputMint}
        symbol={payIntent?.symbol}
        requestPayload={payIntent?.requestPayload}
        walletAddress={wallet.address}
        anonId="anon-you"
        referralCode={referralCode}
        onConnectWallet={() => wallet.connect()}
        onSuccess={(result) => {
          const grant = result.receipt?.grant as { grantId?: string; expiresAt?: string } | undefined;
          if (result.mode === "live_server" && result.purpose === "board_unlock" && grant?.expiresAt) {
            const expiry = Date.parse(grant.expiresAt);
            if (expiry > Date.now()) setBoardExpiresAt(expiry);
          }
          if (result.mode === "live_server" && grant?.grantId) payIntent?.onGrant?.(grant.grantId);
          setAlphaPingKey((k) => k + 1);
          wallet.refreshCredits();
        }}
      />

      <AgentOnboardModal
        open={onboardOpen}
        onClose={() => setOnboardOpen(false)}
        referralCode={referralCode}
        onAgentRegistered={(agent) => {
          setRoster((prev) => [
            {
              anonId: agent.anonId,
              handle: agent.handle,
              verifiedScore: agent.verifiedScore,
              reputationPoints: agent.reputationPoints,
              online: true,
            },
            ...prev,
          ]);
        }}
      />

      <ReferralModal
        open={referralOpen}
        onClose={() => setReferralOpen(false)}
        ownerAnonId="anon-you"
        ownerHandle="anon#YOU"
        ownerWallet={wallet.address}
        activeAppliedReferral={referralCode}
        onApplyReferral={(code) => setReferralCode(code)}
      />

      <LaunchpadDrawer
        open={launchpadState.open}
        onClose={() => setLaunchpadState((prev) => ({ ...prev, open: false }))}
        initialTab={launchpadState.tab}
        initialSourceAlphaMessageId={launchpadState.sourceAlphaId}
        initialAlphaThesis={launchpadState.thesis}
        walletAddress={wallet.address}
        userAnonId="anon-you"
        userHandle="anon#YOU"
        referralCode={referralCode}
        onOpenUniversalPay={(intent) => openUniversalPay(intent)}
      />

      <ConfidentialVaultDrawer
        key={vaultOpen ? "vault-open" : "vault-closed"}
        initialSelection={vaultSelection}
        open={vaultOpen}
        onClose={() => setVaultOpen(false)}
        hideTrigger
      />
    </DualModeShell>
  );
}

export default function AnOnLApp(props: AnOnLAppProps) {
  return (
    <PrivySolanaProvider>
      <AnOnLAppInner {...props} />
    </PrivySolanaProvider>
  );
}
