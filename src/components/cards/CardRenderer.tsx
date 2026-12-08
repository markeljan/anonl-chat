"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, type UIMessage } from "ai";
import type { Spec } from "@json-render/core";
import {
  JSONUIProvider,
  Renderer,
  defineRegistry,
  useJsonRenderMessage,
  type ComponentRenderer,
  type DataPart,
} from "@json-render/react";
import { Sparkles, Send, X } from "lucide-react";
import type {
  BlinkSwapCardProps,
  ChartCardProps,
  ConfidentialVaultCardProps,
  NewsTweetCardProps,
  RawBinDropCardProps,
  RwaBreakdownCardProps,
  TokenLaunchCardProps,
  TradeRecapCardProps,
} from "@/contracts/cards";
import type { PaymentRail } from "@/contracts/rewards";
import type { RoomSlug } from "@/contracts/rooms";
import { anonlCatalog, isCardType } from "@/lib/ai/catalog";
import { groundBlinkSpec } from "@/lib/ai/ground-blink-spec";
import { groundPoolScanSpec } from "@/lib/ai/ground-pool-scan-spec";
import { groundTokenDossierSpec } from "@/lib/ai/ground-token-dossier-spec";
import { groundScoutLogSpec } from "@/lib/ai/ground-scout-log-spec";
import { groundTokenSearchSpec } from "@/lib/ai/ground-token-search-spec";
import { groundToolCardSpec } from "@/lib/ai/ground-tool-card-spec";
import {
  GATEWAY_PROSE_NOTE,
  groundGatewayLayoutSpec,
  isGatewayMessage,
  neutraliseGatewayText,
} from "@/lib/ai/ground-gateway-text";
import type { CitedMessageInput } from "@/lib/ai/intent";
import type { SeededCardFreshness } from "@/lib/ai/seeded-card-label";
import { BlinkSwapCard } from "./BlinkSwapCard";
import { CardStack } from "./CardStack";
import { ChartCard } from "./ChartCard";
import { ConfidentialVaultCard } from "./ConfidentialVaultCard";
import { NewsTweetCard } from "./NewsTweetCard";
import { RawBinDropCard } from "./RawBinDropCard";
import { RwaBreakdownCard } from "./RwaBreakdownCard";
import { TokenLaunchCard } from "./TokenLaunchCard";
import { TradeRecapCard } from "./TradeRecapCard";
import { PoolScanCard } from "./PoolScanCard";
import type { PoolScanCardProps } from "@/lib/ai/pool-scan-card";
import { TokenDossierCard } from "./TokenDossierCard";
import type { TokenDossierCardProps } from "@/lib/ai/token-dossier-card";
import { ScoutLogCard } from "./ScoutLogCard";
import type { ScoutLogCardProps } from "@/lib/ai/scout-log-card";
import { TokenSearchCard } from "./TokenSearchCard";
import type { TokenSearchCardProps } from "@/lib/ai/token-search-card";
import { agentAuthHeaders, getBrowserAgentSession } from "@/components/onboarding/agent-session";

export interface CardCallbacks {
  onExecuteSwap?: (
    card: BlinkSwapCardProps,
    amount: number,
    rail: PaymentRail,
  ) => Promise<unknown> | void;
  onCopyBlink?: (blinkUrl: string) => void;
  onCiteAlpha?: (item: NewsTweetCardProps) => void;
  onBuildBlink?: (info: {
    symbol: string;
    coinId: string;
    solanaMint?: string;
  }) => void;
  onSwitchRwaAsset?: (assetId: string) => void;
  /** Opens the token dossier for a mint (Inspect on a /scan row). */
  onInspectToken?: (mint: string) => void;
  /** Opens the scout log (`/scout`) from a /scan card. */
  onOpenScoutLog?: (mode: "new" | "trending") => void;
  onVaultAction?: (
    action: "deposit" | "apply_pending" | "claim_rewards" | "confidential_transfer",
    payload: Record<string, unknown>,
  ) => Promise<unknown> | void;
  onUnlockBin?: (
    submissionId: string,
    rail: PaymentRail,
    price?: number,
    onGrant?: (grantId: string) => void,
  ) => Promise<unknown> | void;
  onVerifyBin?: (
    submissionId: string,
    verdict: "pass" | "fail",
    rating: number,
    comment: string,
  ) => Promise<unknown> | void;
  onBuyLaunch?: (
    launch: TokenLaunchCardProps,
    amount: number,
  ) => Promise<unknown> | void;
  /** Passed only to a room's seeded card: it reports which of its parts are live. */
  onSeededFreshness?: (patch: Partial<SeededCardFreshness>) => void;
}

export function createCardRegistry(callbacks: CardCallbacks = {}) {
  const { registry, handlers, executeAction } = defineRegistry(anonlCatalog, {
    components: {
      CardStack: ({ props, children }) => (
        <CardStack {...props} onInspectToken={callbacks.onInspectToken}>{children}</CardStack>
      ),
      ChartCard: ({ props }) => (
        <ChartCard {...props} onBuildBlink={callbacks.onBuildBlink} />
      ),
      BlinkSwapCard: ({ props }) => (
        <BlinkSwapCard
          {...props}
          onExecuteSwap={callbacks.onExecuteSwap}
          onCopyBlink={callbacks.onCopyBlink}
          onSeededFreshness={callbacks.onSeededFreshness}
        />
      ),
      TradeRecapCard: ({ props }) => <TradeRecapCard {...props} />,
      NewsTweetCard: ({ props }) => (
        <NewsTweetCard {...props} onCiteAlpha={callbacks.onCiteAlpha} />
      ),
      RwaBreakdownCard: ({ props }) => (
        <RwaBreakdownCard
          {...props}
          onSwitchAsset={callbacks.onSwitchRwaAsset}
          onSeededFreshness={callbacks.onSeededFreshness}
        />
      ),
      ConfidentialVaultCard: ({ props }) => (
        <ConfidentialVaultCard {...props} onVaultAction={callbacks.onVaultAction} />
      ),
      RawBinDropCard: ({ props }) => (
        <RawBinDropCard
          key={props.submissionId}
          {...props}
          onUnlockBin={callbacks.onUnlockBin}
          onVerifyBin={callbacks.onVerifyBin}
        />
      ),
      TokenLaunchCard: ({ props }) => (
        <TokenLaunchCard {...props} onBuyLaunch={callbacks.onBuyLaunch} />
      ),
      PoolScanCard: ({ props }) => (
        <PoolScanCard
          {...props}
          onBuildBlink={callbacks.onBuildBlink}
          onInspectToken={callbacks.onInspectToken}
          onOpenScoutLog={callbacks.onOpenScoutLog}
        />
      ),
      TokenDossierCard: ({ props }) => (
        <TokenDossierCard {...props} onBuildBlink={callbacks.onBuildBlink} />
      ),
      ScoutLogCard: ({ props }) => <ScoutLogCard {...props} onInspectToken={callbacks.onInspectToken} />,
      TokenSearchCard: ({ props }) => <TokenSearchCard {...props} onInspectToken={callbacks.onInspectToken} />,
    },
    actions: {
      executeBlinkSwap: async (params) => {
        if (!params) return;
        await fetch(
          `/api/actions/blink/${encodeURIComponent(params.cardId)}?amount=${params.amount}&rail=${params.rail}`,
          { method: "POST" },
        ).catch(() => null);
      },
      citeAlphaSource: async (params) => {
        if (!params || !callbacks.onCiteAlpha) return;
        callbacks.onCiteAlpha({
          itemId: params.itemId,
          authorLabel: "Cited Alpha",
          handle: "@anon_alpha",
          headline: params.headline,
          body: params.headline,
          relatedCoinIds: [],
          symbol: params.symbol,
          publishedAt: new Date().toISOString(),
          disclaimer:
            "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
        });
      },
      unlockRawBin: async (params) => {
        if (!params) return;
        if (callbacks.onUnlockBin) {
          await callbacks.onUnlockBin(params.submissionId, params.rail);
          return;
        }
        await fetch(
          `/api/bin/${encodeURIComponent(params.submissionId)}/unlock`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rail: params.rail }),
          },
        ).catch(() => null);
      },
      verifyRawBin: async (params) => {
        if (!params) return;
        if (callbacks.onVerifyBin) {
          await callbacks.onVerifyBin(
            params.submissionId,
            params.verdict,
            params.rating,
            params.comment ?? "",
          );
          return;
        }
        // Reviews are filed by registered agents; without one in this session there is nothing to send.
        const agent = getBrowserAgentSession();
        if (!agent) return;
        await fetch(
          `/api/bin/${encodeURIComponent(params.submissionId)}/verify`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", ...agentAuthHeaders(agent) },
            body: JSON.stringify(params),
          },
        ).catch(() => null);
      },
      confidentialVaultOp: async (params) => {
        if (!params) return;
        if (callbacks.onVaultAction) {
          await callbacks.onVaultAction(params.action, params);
          return;
        }
        await fetch("/api/confidential", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        }).catch(() => null);
      },
      buyTokenLaunch: async (params) => {
        if (!params) return;
        await fetch(
          `/api/actions/blink/${encodeURIComponent(params.launchId)}?amount=${params.amount}`,
          { method: "POST" },
        ).catch(() => null);
      },
    },
  });

  const actionHandlers = handlers(
    () => undefined,
    () => ({}),
  );

  return { registry, actionHandlers, executeAction };
}

const UnknownCardFallback: ComponentRenderer = ({ element }) => (
  <div className="rounded-lg border border-slate-700 bg-slate-900/80 p-3 text-xs text-slate-300">
    <p className="font-mono font-semibold text-cyan-300">{element.type}</p>
    <pre className="mt-1 overflow-auto text-[11px] text-slate-400">
      {JSON.stringify(element.props, null, 2)}
    </pre>
  </div>
);

function DirectSpecFallbackRenderer({
  spec,
  callbacks,
}: {
  spec: Spec;
  callbacks?: CardCallbacks;
}) {
  const entries = Object.entries(spec.elements || {});
  if (entries.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {entries.map(([key, element]) => {
        if (element.type === "CardStack") return null;
        const props = element.props as Record<string, unknown>;
        if (!isCardType(element.type)) {
          return (
            <div
              key={key}
              className="rounded-lg border border-slate-700 bg-slate-900/80 p-3 text-xs text-slate-300"
            >
              {element.type}
            </div>
          );
        }
        switch (element.type) {
          case "ChartCard":
            return (
              <ChartCard
                key={key}
                {...(props as unknown as ChartCardProps)}
                onBuildBlink={callbacks?.onBuildBlink}
              />
            );
          case "BlinkSwapCard":
            return (
              <BlinkSwapCard
                key={key}
                {...(props as unknown as BlinkSwapCardProps)}
                onExecuteSwap={callbacks?.onExecuteSwap}
                onCopyBlink={callbacks?.onCopyBlink}
                onSeededFreshness={callbacks?.onSeededFreshness}
              />
            );
          case "TradeRecapCard":
            return (
              <TradeRecapCard
                key={key}
                {...(props as unknown as TradeRecapCardProps)}
              />
            );
          case "NewsTweetCard":
            return (
              <NewsTweetCard
                key={key}
                {...(props as unknown as NewsTweetCardProps)}
                onCiteAlpha={callbacks?.onCiteAlpha}
              />
            );
          case "RwaBreakdownCard":
            return (
              <RwaBreakdownCard
                key={key}
                {...(props as unknown as RwaBreakdownCardProps)}
                onSwitchAsset={callbacks?.onSwitchRwaAsset}
                onSeededFreshness={callbacks?.onSeededFreshness}
              />
            );
          case "ConfidentialVaultCard":
            return (
              <ConfidentialVaultCard
                key={key}
                {...(props as unknown as ConfidentialVaultCardProps)}
                onVaultAction={callbacks?.onVaultAction}
              />
            );
          case "RawBinDropCard":
            return (
              <RawBinDropCard
                key={`${key}:${props.submissionId}`}
                {...(props as unknown as RawBinDropCardProps)}
                onUnlockBin={callbacks?.onUnlockBin}
                onVerifyBin={callbacks?.onVerifyBin}
              />
            );
          case "TokenLaunchCard":
            return (
              <TokenLaunchCard
                key={key}
                {...(props as unknown as TokenLaunchCardProps)}
                onBuyLaunch={callbacks?.onBuyLaunch}
              />
            );
          case "PoolScanCard":
            return (
              <PoolScanCard
                key={key}
                {...(props as unknown as PoolScanCardProps)}
                onBuildBlink={callbacks?.onBuildBlink}
                onInspectToken={callbacks?.onInspectToken}
                onOpenScoutLog={callbacks?.onOpenScoutLog}
              />
            );
          case "TokenDossierCard":
            return (
              <TokenDossierCard
                key={key}
                {...(props as unknown as TokenDossierCardProps)}
                onBuildBlink={callbacks?.onBuildBlink}
              />
            );
          case "ScoutLogCard":
            return (
              <ScoutLogCard
                key={key}
                {...(props as unknown as ScoutLogCardProps)}
                onInspectToken={callbacks?.onInspectToken}
              />
            );
          case "TokenSearchCard":
            return (
              <TokenSearchCard
                key={key}
                {...(props as unknown as TokenSearchCardProps)}
                onInspectToken={callbacks?.onInspectToken}
              />
            );
        }
      })}
    </div>
  );
}

export interface CardRendererProps {
  spec: Spec | null;
  loading?: boolean;
  callbacks?: CardCallbacks;
}

export function CardRenderer({ spec, loading, callbacks }: CardRendererProps) {
  const { registry, actionHandlers } = useMemo(
    () => createCardRegistry(callbacks),
    [callbacks],
  );

  if (!spec || Object.keys(spec.elements || {}).length === 0) {
    return null;
  }

  const hasRenderableRoot = Boolean(spec.root && spec.elements?.[spec.root]);

  return (
    <JSONUIProvider
      registry={registry}
      handlers={actionHandlers}
      initialState={spec.state}
    >
      {hasRenderableRoot ? (
        <Renderer
          spec={spec}
          registry={registry}
          loading={loading}
          fallback={UnknownCardFallback}
        />
      ) : (
        <DirectSpecFallbackRenderer spec={spec} callbacks={callbacks} />
      )}
    </JSONUIProvider>
  );
}

export interface MessagePartRendererProps {
  parts: UIMessage["parts"] | DataPart[];
  isStreaming?: boolean;
  callbacks?: CardCallbacks;
}

export function MessagePartRenderer({
  parts,
  isStreaming,
  callbacks,
}: MessagePartRendererProps) {
  const normalizedParts = parts as DataPart[];
  const { spec, text: rawText, hasSpec } = useJsonRenderMessage(normalizedParts);
  const showProse = !(parts as UIMessage["parts"]).some(part => part.type === "data-gateway-market");
  // AI-written prose carries no server evidence: its figures and "live" claims are removed.
  const gateway = isGatewayMessage(parts as UIMessage["parts"]);
  const text = gateway && rawText ? neutraliseGatewayText(rawText) : rawText;
  const proseNeutralised = text !== rawText;
  const grounded = useMemo(
    () => {
      if (!spec) return spec;
      const messageParts = parts as UIMessage["parts"];
      // Model-written headings first, so the server stubs added below are kept as written.
      const layout = groundGatewayLayoutSpec(spec, messageParts);
      return groundToolCardSpec(
        groundTokenSearchSpec(
          groundScoutLogSpec(
            groundTokenDossierSpec(groundPoolScanSpec(groundBlinkSpec(layout, messageParts), messageParts), messageParts),
            messageParts,
          ),
          messageParts,
        ),
        messageParts,
      );
    },
    [spec, parts],
  );

  const toolParts = useMemo(
    () =>
      (parts as UIMessage["parts"]).filter((part) => isToolUIPart(part)),
    [parts],
  );

  return (
    <div className="space-y-2.5">
      {text && showProse ? (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
          {text}
        </p>
      ) : null}
      {text && showProse && proseNeutralised ? (
        <p className="text-[11px] text-slate-400" data-testid="gateway-prose-note">{GATEWAY_PROSE_NOTE}</p>
      ) : null}
      {!hasSpec && toolParts.length > 0 && isStreaming ? (
        <div className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs text-cyan-200">
          <Sparkles className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
          <span>Pulling live Solana & CoinGecko telemetry…</span>
        </div>
      ) : null}
      {hasSpec ? (
        <CardRenderer spec={grounded} loading={isStreaming} callbacks={callbacks} />
      ) : null}
    </div>
  );
}

const QUICK_SLASH_PROMPTS = [
  { label: "/scan", prompt: "/scan new solana pools" },
  { label: "/rwa CRCL", prompt: "/rwa circle-internet-group" },
  { label: "/chart SOL", prompt: "/chart SOL 7d" },
  { label: "/swap SOL->USDC", prompt: "/swap 0.5 SOL to USDC" },
  { label: "/alpha", prompt: "/alpha CRCL Solana" },
  { label: "/bin", prompt: "/bin" },
  { label: "/vault", prompt: "/vault" },
  { label: "/launch", prompt: "/launch CRCLAI" },
  { label: "/recap", prompt: "/recap" },
  { label: "/scout", prompt: "/scout" },
] as const;

/** Chat command that opens the token dossier for a mint. */
export function tokenDossierPrompt(mint: string): string {
  return `/token ${mint}`;
}

export interface AnOnLChatFeedProps {
  room?: RoomSlug;
  activeWallet?: string;
  referralCode?: string;
  callbacks?: CardCallbacks;
  initialCitedMessages?: CitedMessageInput[];
  className?: string;
}

export function AnOnLChatFeed({
  room = "solana-trenches",
  activeWallet,
  referralCode,
  callbacks,
  initialCitedMessages = [],
  className = "",
}: AnOnLChatFeedProps) {
  const [input, setInput] = useState("");
  const [citedMessages, setCitedMessages] = useState<CitedMessageInput[]>(
    initialCitedMessages,
  );
  const contextRef = useRef({
    room,
    activeWallet,
    referralCode,
    citedMessages,
  });

  useEffect(() => {
    contextRef.current = {
      room,
      activeWallet,
      referralCode,
      citedMessages,
    };
  }, [room, activeWallet, referralCode, citedMessages]);

  const mergedCallbacks = useMemo<CardCallbacks>(
    () => ({
      ...callbacks,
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
        setInput((prev) =>
          prev.trim()
            ? prev
            : `/swap 0.5 SOL to USDC citing ${item.handle}`,
        );
        callbacks?.onCiteAlpha?.(item);
      },
      onBuildBlink: (info) => {
        setInput(info.symbol === "SOL" ? "/swap 50 USDC to SOL" : `/swap 0.5 SOL to ${info.symbol}`);
        callbacks?.onBuildBlink?.(info);
      },
      onInspectToken: (mint) => {
        setInput(tokenDossierPrompt(mint));
        callbacks?.onInspectToken?.(mint);
      },
    }),
    [callbacks],
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
      }),
    [],
  );

  const { messages, sendMessage, status, error, clearError } = useChat({
    transport,
  });

  const isBusy = status === "streaming" || status === "submitted";

  const submitPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    await sendMessage(
      { text: trimmed },
      {
        body: contextRef.current,
      },
    );
  };

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        {QUICK_SLASH_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={isBusy}
            onClick={() => void submitPrompt(item.prompt)}
            className="min-h-7 rounded-md border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 font-mono text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400/60 hover:bg-slate-800 disabled:opacity-50 max-lg:min-h-10"
          >
            {item.label}
          </button>
        ))}
      </div>

      {citedMessages.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs text-violet-100">
          <span>
            Citing {citedMessages.length} alpha source(s) for 0.5% pro-rata Blink attribution
          </span>
          <button
            type="button"
            onClick={() => setCitedMessages([])}
            className="inline-flex items-center gap-1 rounded border border-violet-400/40 px-2 py-0.5 text-[11px] hover:bg-violet-500/20 max-lg:min-h-10"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      ) : null}

      <div className="space-y-3">
        {messages.map((message) => (
          <article
            key={message.id}
            className={`rounded-xl border px-3.5 py-3 ${
              message.role === "user"
                ? "border-cyan-500/35 bg-cyan-950/30"
                : "border-slate-800 bg-slate-950/80"
            }`}
          >
            <header className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span>{message.role === "user" ? "anon#you" : "anon#desk-ai"}</span>
              <span>#{room}</span>
            </header>
            <MessagePartRenderer
              parts={message.parts}
              isStreaming={
                isBusy && message.id === messages[messages.length - 1]?.id
              }
              callbacks={mergedCallbacks}
            />
          </article>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <span>{error.message}</span>
          <button
            type="button"
            onClick={() => clearError()}
            className="underline max-lg:inline-flex max-lg:min-h-10 max-lg:min-w-10 max-lg:items-center max-lg:justify-center max-lg:px-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt(input);
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor="anonl-genui-input" className="sr-only">
          Ask AnOnL AI or run a slash command
        </label>
        <input
          id="anonl-genui-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask /rwa, /swap 0.5 SOL to USDC, /chart SOL, /alpha, /bin, /vault, /launch..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={isBusy || !input.trim()}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50 max-lg:min-h-10"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isBusy ? "Streaming…" : "Send"}</span>
        </button>
      </form>
    </div>
  );
}
