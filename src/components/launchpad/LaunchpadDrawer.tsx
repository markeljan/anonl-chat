"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  Check,
  Coins,
  Copy,
  ExternalLink,
  Flame,
  Lock,
  Rocket,
  Shield,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import {
  ANONL_CREDIT_SCHEDULE,
  type TokenLaunchSpec,
} from "@/contracts";
import {
  FLAGSHIP_ANONL_TOKENOMICS,
  QUOTE_ASSET_CONFIGS,
  QUOTE_ASSET_LIST,
  VERIFIED_ALPHA_PRESETS,
  buildLaunchBlinkUrl,
  computeLaunchQuote,
  computeTransferFeeBps,
  deriveDeterministicMintAddress,
  formatTokenAmount,
  formatUsdCompact,
  type LaunchQuoteAsset,
  type PairedMarketSummary,
  type VerifiedAlphaOption,
} from "@/lib/launchpad/bonding-curve";
import {
  DIALOG_CLOSEDBY_ANY,
  handleTablistKeyDown,
  useCopyToClipboard,
  useModalDialog,
} from "@/components/payments/ModalDialogShell";
import {
  UniversalPayModal,
  type UniversalPayPurpose,
} from "@/components/payments/UniversalPayModal";

export interface UniversalPayIntent {
  title: string;
  subtitle?: string;
  purpose: UniversalPayPurpose;
  amountUsd: number;
  targetEndpoint?: string;
  inputMint?: string;
  outputMint?: string;
  symbol?: string;
  requestPayload?: Record<string, unknown>;
}

export interface LaunchpadDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: "overview" | "create" | "feed";
  initialSourceAlphaMessageId?: string;
  initialAlphaThesis?: string;
  walletAddress?: string | null;
  userAnonId?: string;
  userHandle?: string;
  anonlBalance?: number;
  referralCode?: string | null;
  onOpenUniversalPay?: (intent: UniversalPayIntent) => void;
  onLaunchCreated?: (launch: TokenLaunchSpec) => void;
}

type DrawerTab = "overview" | "create" | "feed";

const DRAWER_TABS: readonly { id: DrawerTab; label: string }[] = [
  { id: "overview", label: "$ANONL Tokenomics" },
  { id: "create", label: "Launch from Alpha" },
  { id: "feed", label: "Live Launch Feed" },
];

export function LaunchpadDrawer({
  open,
  onClose,
  initialTab = "overview",
  initialSourceAlphaMessageId,
  initialAlphaThesis,
  walletAddress,
  userAnonId = "anon-guest-7742",
  userHandle = "anon#7742",
  anonlBalance = 250,
  referralCode,
  onOpenUniversalPay,
  onLaunchCreated,
}: LaunchpadDrawerProps) {
  const headingId = useId();
  const dialogRef = useModalDialog(open, onClose);
  const { copiedKey, copyText } = useCopyToClipboard();

  const [activeTabOverride, setActiveTabOverride] = useState<DrawerTab | null>(null);
  const activeTab = activeTabOverride ?? initialTab;
  const setActiveTab = (tab: DrawerTab) => setActiveTabOverride(tab);
  const [launches, setLaunches] = useState<TokenLaunchSpec[]>([]);
  const [pairedMarkets, setPairedMarkets] = useState<PairedMarketSummary[]>([]);
  const [alphaPresets, setAlphaPresets] = useState<VerifiedAlphaOption[]>(
    VERIFIED_ALPHA_PRESETS,
  );
  const [storageBackend, setStorageBackend] = useState<string>("local_store");
  const [anonlMintAddress, setAnonlMintAddress] = useState<string>(
    FLAGSHIP_ANONL_TOKENOMICS.defaultMintAddress,
  );
  const [loading, setLoading] = useState(false);
  const [pairFilter, setPairFilter] = useState<LaunchQuoteAsset | "ALL">("ALL");

  // Flagship buy amount
  const [anonlBuyUsd, setAnonlBuyUsd] = useState<number>(25);

  // Create form state
  const [selectedPresetOverride, setSelectedPresetOverride] = useState<string | null>(null);
  const selectedPresetId =
    selectedPresetOverride ?? initialSourceAlphaMessageId ?? VERIFIED_ALPHA_PRESETS[0].messageId;
  const setSelectedPresetId = (v: string) => setSelectedPresetOverride(v);
  const [sourceAlphaOverride, setSourceAlphaOverride] = useState<string | null>(null);
  const sourceAlphaMessageId =
    sourceAlphaOverride ?? initialSourceAlphaMessageId ?? VERIFIED_ALPHA_PRESETS[0].messageId;
  const setSourceAlphaMessageId = (v: string) => setSourceAlphaOverride(v);
  const [quoteAsset, setQuoteAsset] = useState<LaunchQuoteAsset>("CRCL");
  const [name, setName] = useState<string>("Circle Afterhours Alpha");
  const [symbol, setSymbol] = useState<string>("CRCLAH");
  const [descriptionOverride, setDescriptionOverride] = useState<string | null>(null);
  const description =
    descriptionOverride ?? initialAlphaThesis ?? VERIFIED_ALPHA_PRESETS[0].thesis;
  const setDescription = (v: string) => setDescriptionOverride(v);
  const [transferFeeBps, setTransferFeeBps] = useState<number>(200);
  const [confidentialEnabled, setConfidentialEnabled] = useState<boolean>(true);
  const [seedBuyQuoteUi, setSeedBuyQuoteUi] = useState<number>(2);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdLaunch, setCreatedLaunch] = useState<TokenLaunchSpec | null>(
    null,
  );

  // Embedded UniversalPayModal fallback when parent doesn't supply onOpenUniversalPay
  const [internalPayIntent, setInternalPayIntent] =
    useState<UniversalPayIntent | null>(null);

  const triggerUniversalPay = useCallback(
    (intent: UniversalPayIntent) => {
      if (onOpenUniversalPay) {
        onOpenUniversalPay(intent);
      } else {
        setInternalPayIntent(intent);
      }
    },
    [onOpenUniversalPay],
  );

  const fetchLaunchpad = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/launchpad");
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        launches?: TokenLaunchSpec[];
        pairedMarkets?: PairedMarketSummary[];
        verifiedAlphaPresets?: VerifiedAlphaOption[];
        storageBackend?: string;
        tokenomics?: { mintAddress?: string };
      };
      if (Array.isArray(data.launches)) setLaunches(data.launches);
      if (Array.isArray(data.pairedMarkets))
        setPairedMarkets(data.pairedMarkets);
      if (Array.isArray(data.verifiedAlphaPresets))
        setAlphaPresets(data.verifiedAlphaPresets);
      if (data.storageBackend) setStorageBackend(data.storageBackend);
      if (data.tokenomics?.mintAddress)
        setAnonlMintAddress(data.tokenomics.mintAddress);
    } catch {
      // Keep current state if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/launchpad");
        if (!active || !res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          launches?: TokenLaunchSpec[];
          pairedMarkets?: PairedMarketSummary[];
          verifiedAlphaPresets?: VerifiedAlphaOption[];
          storageBackend?: string;
          tokenomics?: { mintAddress?: string };
        };
        if (Array.isArray(data.launches)) setLaunches(data.launches);
        if (Array.isArray(data.pairedMarkets))
          setPairedMarkets(data.pairedMarkets);
        if (Array.isArray(data.verifiedAlphaPresets))
          setAlphaPresets(data.verifiedAlphaPresets);
        if (data.storageBackend) setStorageBackend(data.storageBackend);
        if (data.tokenomics?.mintAddress)
          setAnonlMintAddress(data.tokenomics.mintAddress);
      } catch {
        // Keep current state if offline
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  const handleSelectAlphaPreset = (messageId: string) => {
    setSelectedPresetId(messageId);
    setSourceAlphaMessageId(messageId);
    const preset = alphaPresets.find((p) => p.messageId === messageId);
    if (preset) {
      setQuoteAsset(preset.suggestedQuote);
      setDescription(preset.thesis);
    }
  };

  // Live deterministic bonding curve + Blink preview
  const liveCurvePreview = useMemo(() => {
    const cleanSymbol =
      symbol.replace(/^\$+/, "").toUpperCase().slice(0, 10) || "ALPHA";
    const normalizedFee = computeTransferFeeBps(transferFeeBps);
    const quoteCfg = QUOTE_ASSET_CONFIGS[quoteAsset];
    const previewMint = deriveDeterministicMintAddress(
      `preview:${cleanSymbol}:${quoteAsset}`,
    );
    const quote = computeLaunchQuote({
      quoteAsset,
      amountUi: seedBuyQuoteUi,
      side: "buy",
      currentQuoteRaisedUi: 0,
      transferFeeBps: normalizedFee,
      hasReferralDiscount: Boolean(referralCode),
    });
    const blinkUrl = buildLaunchBlinkUrl({
      launchId: `preview-${cleanSymbol.toLowerCase()}`,
      quoteMint: quoteCfg.mint,
      mintAddress: previewMint,
      quoteAsset,
      symbol: cleanSymbol,
      transferFeeBps: normalizedFee,
    });
    return { quote, blinkUrl, quoteCfg, cleanSymbol, normalizedFee };
  }, [quoteAsset, referralCode, seedBuyQuoteUi, symbol, transferFeeBps]);

  const handleLaunchSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setCreatedLaunch(null);

    const cleanSymbol = symbol.replace(/^\$+/, "").trim().toUpperCase();
    if (name.trim().length < 2) {
      setFormError("Token name must be at least 2 characters.");
      return;
    }
    if (!/^[A-Z0-9_]{2,10}$/.test(cleanSymbol)) {
      setFormError("Symbol must be 2–10 uppercase letters, digits, or _.");
      return;
    }
    if (description.trim().length < 4) {
      setFormError("Please enter a short alpha thesis (at least 4 chars).");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/launchpad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          symbol: cleanSymbol,
          description: description.trim(),
          quoteAsset,
          sourceAlphaMessageId: sourceAlphaMessageId.trim() || undefined,
          transferFeeBps: computeTransferFeeBps(transferFeeBps),
          confidentialEnabled,
          initialBuyQuoteUi:
            Number.isFinite(seedBuyQuoteUi) && seedBuyQuoteUi > 0
              ? seedBuyQuoteUi
              : 0,
          creatorAnonId: userAnonId,
          creatorHandle: userHandle,
        }),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        launch?: TokenLaunchSpec;
      };

      if (!response.ok || !data.launch) {
        setFormError(data.error ?? "Failed to create Token-2022 launch.");
        return;
      }

      const launched = data.launch;
      setLaunches((prev) => [launched, ...prev]);
      setCreatedLaunch(launched);
      onLaunchCreated?.(launched);
    } catch {
      setFormError("Network error while creating launch.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredLaunches = useMemo(() => {
    if (pairFilter === "ALL") return launches;
    return launches.filter((l) => l.quoteAsset === pairFilter);
  }, [launches, pairFilter]);

  return (
    <>
      <dialog
        ref={dialogRef}
        {...DIALOG_CLOSEDBY_ANY}
        aria-labelledby={headingId}
        className="ml-auto mr-0 my-0 h-dvh max-h-dvh w-[min(100vw,820px)] overflow-y-auto overscroll-contain border-l border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/90 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
      >
        {/* Header Bar */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-800 bg-zinc-950/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <Rocket className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-amber-300">
                  StonkFun × Token-2022 Launchpad
                </span>
                <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  {storageBackend}
                </span>
              </div>
              <h1 id={headingId} className="text-base font-semibold text-white">
                $ANONL Tokenomics &amp; Alpha-Born Launches
              </h1>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close launchpad drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Accessible Drawer Tabs */}
          <div
            role="tablist"
            aria-label="Launchpad sections"
            onKeyDown={(e) =>
              handleTablistKeyDown(
                e,
                DRAWER_TABS.map((t) => t.id),
                activeTab,
                (next) => setActiveTab(next as DrawerTab),
              )
            }
            className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 p-1"
          >
            {DRAWER_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`lp-tab-${tab.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-2 text-xs font-medium transition ${
                    selected
                      ? "bg-zinc-800 text-white border-b-2 border-amber-400"
                      : "text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* (a) Flagship $ANONL Token-2022 Dashboard */}
          <div
            role="tabpanel"
            aria-labelledby="lp-tab-overview"
            hidden={activeTab !== "overview"}
            className="space-y-4"
          >
            {activeTab === "overview" ? (
              <>
                <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-950/30 via-zinc-900/90 to-emerald-950/20 p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-lg font-bold text-amber-300">
                          $ANONL
                        </span>
                        <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                          Token-2022
                        </span>
                        <span className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] text-violet-300">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Confidential Transfers
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-300 max-w-xl">
                        {FLAGSHIP_ANONL_TOKENOMICS.description}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-zinc-400 break-all">
                        Mint: {anonlMintAddress}
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <span className="block text-[10px] uppercase text-zinc-400">
                        Total Supply
                      </span>
                      <span className="text-lg font-bold text-white">
                        {FLAGSHIP_ANONL_TOKENOMICS.totalSupplyUi.toLocaleString()}
                      </span>
                      <span className="block text-[11px] text-emerald-300">
                        Target LP Grad: $
                        {FLAGSHIP_ANONL_TOKENOMICS.graduationTargetUsd.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Fee Split Bar */}
                  <div className="space-y-2 rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">
                        Default 2.0% Protocol Transfer &amp; Swap Fee Split (Max 5.0%)
                      </span>
                      <span className="font-mono text-amber-300">200 bps</span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="bg-emerald-500"
                        style={{ width: "50%" }}
                        title="1.0% Protocol (0.8% Treasury + 0.2% Moderators)"
                      />
                      <div
                        className="bg-cyan-400"
                        style={{ width: "25%" }}
                        title="0.5% Blink/Card Creator"
                      />
                      <div
                        className="bg-amber-400"
                        style={{ width: "25%" }}
                        title="0.5% Alpha Contributors"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]">
                      <div className="text-emerald-300">
                        1.0% Protocol
                        <span className="block text-[10px] text-zinc-400">
                          (incl. 0.2% Mods)
                        </span>
                      </div>
                      <div className="text-cyan-300">
                        0.5% Creator
                        <span className="block text-[10px] text-zinc-400">
                          Blink / Launch author
                        </span>
                      </div>
                      <div className="text-amber-300">
                        0.5% Alpha
                        <span className="block text-[10px] text-zinc-400">
                          Pro-rata contextSources
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Daily x402 Sponsored Credit Tiers */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                        <Sparkles
                          className="h-3.5 w-3.5 text-violet-400"
                          aria-hidden="true"
                        />
                        UTC Daily x402 Sponsored Credit Schedule (Use-It-or-Lose-It)
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        $0.05 → $100/day
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {ANONL_CREDIT_SCHEDULE.map((tier) => (
                        <div
                          key={tier.tier}
                          className="rounded-lg border border-zinc-800 bg-zinc-900/80 p-2.5"
                        >
                          <div className="font-mono text-sm font-bold text-violet-300">
                            ${tier.dailyCreditUsd}/day
                          </div>
                          <div className="text-xs font-medium text-zinc-200">
                            {tier.label}
                          </div>
                          <div className="font-mono text-[10px] text-zinc-400">
                            Min {tier.minAnonlBalance.toLocaleString()} ANONL
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Quick Buy $ANONL via 3-Way Pay */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-zinc-950/80 p-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-300">Quick Size:</span>
                      {[5, 25, 100].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setAnonlBuyUsd(amt)}
                          className={`rounded px-2.5 py-1 font-mono text-xs border ${
                            anonlBuyUsd === amt
                              ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                              : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          ${amt}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        triggerUniversalPay({
                          title: `Buy $${anonlBuyUsd} of $ANONL (Token-2022)`,
                          subtitle: `Est. ~${Math.round(anonlBuyUsd / FLAGSHIP_ANONL_TOKENOMICS.referencePriceUsd).toLocaleString()} $ANONL • Unlocks higher daily x402 credits`,
                          purpose: "token_launch",
                          amountUsd: anonlBuyUsd,
                          targetEndpoint: "/api/x402/swap",
                          outputMint: anonlMintAddress,
                          symbol: "ANONL",
                        })
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                    >
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      Buy $ANONL via 3-Way Pay (${anonlBuyUsd})
                    </button>
                  </div>
                </div>

                {/* Paired StonkFun Markets Summary */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      StonkFun-Style Paired Quote Markets
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("create")}
                      className="text-xs font-medium text-amber-300 hover:underline"
                    >
                      + Launch from Alpha →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(pairedMarkets.length > 0
                      ? pairedMarkets
                      : QUOTE_ASSET_LIST.map((cfg) => ({
                          quoteAsset: cfg.symbol,
                          name: cfg.name,
                          mint: cfg.mint,
                          coingeckoId: cfg.coingeckoId,
                          isRwa: cfg.isRwa,
                          referencePriceUsd: cfg.referencePriceUsd,
                          graduationTargetQuoteUi: cfg.graduationTargetQuoteUi,
                          launchCount: 0,
                          totalVirtualMarketCapUsd: 0,
                          avgProgressPct: 0,
                        }))
                    ).map((mkt) => (
                      <button
                        key={mkt.quoteAsset}
                        type="button"
                        onClick={() => {
                          setQuoteAsset(mkt.quoteAsset);
                          setActiveTab("create");
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 text-left transition hover:border-amber-500/50"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-white">
                            / {mkt.quoteAsset}
                          </span>
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                            {mkt.launchCount} live
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-zinc-400 truncate">
                          {mkt.name}
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-emerald-300">
                          Ref ${mkt.referencePriceUsd} • Grad{" "}
                          {formatTokenAmount(mkt.graduationTargetQuoteUi)}{" "}
                          {mkt.quoteAsset}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>

          {/* (b) Launch Token from Alpha Interactive Form */}
          <div
            role="tabpanel"
            aria-labelledby="lp-tab-create"
            hidden={activeTab !== "create"}
            className="space-y-4"
          >
            {activeTab === "create" ? (
              <form onSubmit={handleLaunchSubmit} className="space-y-4">
                {/* Verified Board Alpha Source Selector */}
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="alpha-preset-select"
                      className="text-xs font-semibold text-zinc-200"
                    >
                      1. Source Verified Board Alpha Message
                    </label>
                    <span className="font-mono text-[10px] text-emerald-300">
                      0.5% alpha fee routes to author
                    </span>
                  </div>
                  <select
                    id="alpha-preset-select"
                    name="alphaPreset"
                    value={selectedPresetId}
                    onChange={(e) => handleSelectAlphaPreset(e.target.value)}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-base sm:text-xs text-zinc-100"
                  >
                    {alphaPresets.map((p) => (
                      <option key={p.messageId} value={p.messageId}>
                        [{p.room}] {p.authorHandle} — {p.headline}
                      </option>
                    ))}
                  </select>
                  <div>
                    <label
                      htmlFor="source-alpha-id"
                      className="block text-[11px] text-zinc-400 mb-1"
                    >
                      Verified Board Message ID (`sourceAlphaMessageId`)
                    </label>
                    <input
                      id="source-alpha-id"
                      name="sourceAlphaMessageId"
                      type="text"
                      value={sourceAlphaMessageId}
                      onChange={(e) => setSourceAlphaMessageId(e.target.value)}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="msg-rwa-crcl-001"
                      className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-base sm:text-xs text-zinc-100"
                    />
                  </div>
                </div>

                {/* Quote Asset Pair Selector */}
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-zinc-200">
                    2. Select Quote Asset Pair (Solana / RWA / $ANONL)
                  </legend>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {QUOTE_ASSET_LIST.map((pair) => {
                      const active = quoteAsset === pair.symbol;
                      return (
                        <button
                          key={pair.symbol}
                          type="button"
                          onClick={() => setQuoteAsset(pair.symbol)}
                          aria-pressed={active}
                          className={`rounded-lg border px-2 py-2 text-center transition ${
                            active
                              ? "border-amber-400 bg-amber-500/15 text-amber-200"
                              : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          }`}
                        >
                          <div className="font-mono text-xs font-bold">
                            {pair.symbol}
                          </div>
                          <div className="text-[10px] truncate">
                            {pair.isRwa ? "RWA" : "Solana"}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Token Metadata & Fee Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="launch-name"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Token Name
                    </label>
                    <input
                      id="launch-name"
                      name="name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={32}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-base sm:text-sm text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="launch-symbol"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Symbol
                    </label>
                    <input
                      id="launch-symbol"
                      name="symbol"
                      type="text"
                      required
                      minLength={2}
                      maxLength={10}
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-base sm:text-sm text-amber-300"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="launch-thesis"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Alpha Thesis (max 280 chars)
                  </label>
                  <textarea
                    id="launch-thesis"
                    name="description"
                    rows={2}
                    required
                    maxLength={280}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-base sm:text-xs text-zinc-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor="launch-fee-bps" className="text-zinc-300">
                        Token-2022 Transfer Fee (0–500 bps)
                      </label>
                      <span className="font-mono text-amber-300">
                        {liveCurvePreview.normalizedFee} bps (
                        {(liveCurvePreview.normalizedFee / 100).toFixed(2)}%)
                      </span>
                    </div>
                    <input
                      id="launch-fee-bps"
                      name="transferFeeBps"
                      type="range"
                      min={0}
                      max={500}
                      step={25}
                      value={transferFeeBps}
                      onChange={(e) => setTransferFeeBps(Number(e.target.value))}
                      className="w-full accent-amber-400"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="launch-seed-buy"
                      className="block text-xs text-zinc-300 mb-1"
                    >
                      Initial Seed Buy ({quoteAsset})
                    </label>
                    <input
                      id="launch-seed-buy"
                      name="initialBuyQuoteUi"
                      type="number"
                      min={0}
                      step="any"
                      value={seedBuyQuoteUi}
                      onChange={(e) =>
                        setSeedBuyQuoteUi(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-base sm:text-xs text-zinc-100"
                    />
                  </div>

                  <div className="sm:col-span-2 flex items-center justify-between pt-1">
                    <label
                      htmlFor="launch-confidential"
                      className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer"
                    >
                      <input
                        id="launch-confidential"
                        name="confidentialEnabled"
                        type="checkbox"
                        checked={confidentialEnabled}
                        onChange={(e) =>
                          setConfidentialEnabled(e.target.checked)
                        }
                        className="h-4 w-4 accent-violet-500"
                      />
                      Enable Token-2022 Confidential Transfers extension
                    </label>
                  </div>
                </div>

                {/* Live Bonding Curve & Blink Preview */}
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/15 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-200 flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                      Live Bonding Curve &amp; Blink Preview
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      Grad target: $69,000 LP
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                    <div className="rounded bg-zinc-950/80 p-2">
                      <span className="block text-[10px] text-zinc-500">
                        Seed Tokens Out
                      </span>
                      <span className="text-emerald-300 font-semibold">
                        {formatTokenAmount(liveCurvePreview.quote.outputAmountUi)}{" "}
                        ${liveCurvePreview.cleanSymbol}
                      </span>
                    </div>
                    <div className="rounded bg-zinc-950/80 p-2">
                      <span className="block text-[10px] text-zinc-500">
                        Curve Progress
                      </span>
                      <span className="text-amber-300 font-semibold">
                        {liveCurvePreview.quote.curveProgressAfterPct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="rounded bg-zinc-950/80 p-2">
                      <span className="block text-[10px] text-zinc-500">
                        Virtual MCap
                      </span>
                      <span className="text-white font-semibold">
                        {formatUsdCompact(
                          liveCurvePreview.quote.virtualMarketCapAfterUsd,
                        )}
                      </span>
                    </div>
                    <div className="rounded bg-zinc-950/80 p-2">
                      <span className="block text-[10px] text-zinc-500">
                        Spot Price
                      </span>
                      <span className="text-cyan-300 font-semibold">
                        ${liveCurvePreview.quote.spotPriceAfterUsd.toPrecision(3)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] text-zinc-300">
                    <span className="truncate">
                      Blink: {liveCurvePreview.blinkUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(liveCurvePreview.blinkUrl, "preview-blink")
                      }
                      className="shrink-0 text-cyan-300 hover:underline"
                    >
                      {copiedKey === "preview-blink" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                {formError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
                  >
                    {formError}
                  </div>
                ) : null}

                {createdLaunch ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between font-semibold text-emerald-300">
                      <span>
                        Launched ${createdLaunch.symbol} ({createdLaunch.name})
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab("feed")}
                        className="underline text-cyan-300"
                      >
                        View in Feed →
                      </button>
                    </div>
                    <div className="font-mono text-[11px] text-zinc-300 break-all">
                      Mint: {createdLaunch.mintAddress}
                    </div>
                    <div className="font-mono text-[11px] text-cyan-300 break-all">
                      Blink: {createdLaunch.blinkUrl}
                    </div>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
                >
                  <Rocket className="h-4 w-4" aria-hidden="true" />
                  {submitting
                    ? "Deploying Token-2022 Launch..."
                    : `Launch $${liveCurvePreview.cleanSymbol} / ${quoteAsset} + Generate Blink`}
                </button>
              </form>
            ) : null}
          </div>

          {/* (c) Live Launch Feed Cards */}
          <div
            role="tabpanel"
            aria-labelledby="lp-tab-feed"
            hidden={activeTab !== "feed"}
            className="space-y-3"
          >
            {activeTab === "feed" ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(["ALL", "SOL", "USDC", "CRCL", "NVDA", "SPY", "ANONL"] as const).map(
                      (pair) => (
                        <button
                          key={pair}
                          type="button"
                          onClick={() => setPairFilter(pair)}
                          className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition ${
                            pairFilter === pair
                              ? "border-amber-400 bg-amber-500/15 text-amber-200"
                              : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {pair}
                        </button>
                      ),
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={fetchLaunchpad}
                    className="font-mono text-[11px] text-cyan-300 hover:underline"
                  >
                    {loading ? "Refreshing..." : "Refresh Feed"}
                  </button>
                </div>

                {filteredLaunches.length === 0 ? (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                    No Token-2022 launches match {pairFilter} yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredLaunches.map((item) => (
                      <article
                        key={item.launchId}
                        className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-white">
                                ${item.symbol}
                              </span>
                              <span className="text-xs font-medium text-zinc-300">
                                {item.name}
                              </span>
                              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                                paired w/ {item.quoteAsset}
                              </span>
                              {item.confidentialEnabled ? (
                                <span className="inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                                  <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                                  CT
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-xs text-zinc-400">
                              {item.description}
                            </p>
                          </div>
                          <div className="text-right font-mono">
                            <span className="block text-[10px] text-zinc-500">
                              Virtual MCap
                            </span>
                            <span className="text-sm font-bold text-emerald-300">
                              {formatUsdCompact(item.virtualMarketCapUsd)}
                            </span>
                          </div>
                        </div>

                        {/* Bonding Curve Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <Flame className="h-3 w-3" aria-hidden="true" />
                              Bonding Curve: {item.bondingCurveProgressPct.toFixed(1)}%
                            </span>
                            <span className="text-zinc-400">
                              Fee {(item.transferFeeBps / 100).toFixed(2)}% •{" "}
                              {item.creatorHandle}
                              {item.sourceAlphaMessageId
                                ? ` • ${item.sourceAlphaMessageId}`
                                : ""}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-950">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 via-emerald-400 to-cyan-400"
                              style={{
                                width: `${Math.min(100, Math.max(2, item.bondingCurveProgressPct))}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              copyText(item.blinkUrl, `blink-${item.launchId}`)
                            }
                            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 hover:border-cyan-500 hover:text-cyan-200"
                          >
                            {copiedKey === `blink-${item.launchId}` ? (
                              <Check
                                className="h-3.5 w-3.5 text-emerald-400"
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {copiedKey === `blink-${item.launchId}`
                              ? "Blink URL Copied"
                              : "Copy Blink URL"}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              triggerUniversalPay({
                                title: `Buy $${item.symbol} (${item.quoteAsset} Pair)`,
                                subtitle: `Token-2022 ${item.mintAddress.slice(0, 8)}... • Curve ${item.bondingCurveProgressPct.toFixed(1)}%`,
                                purpose: "token_launch",
                                amountUsd: 10,
                                targetEndpoint: "/api/x402/swap",
                                inputMint: item.quoteMint,
                                outputMint: item.mintAddress,
                                symbol: item.symbol,
                                requestPayload: {
                                  launchId: item.launchId,
                                  quoteAsset: item.quoteAsset,
                                },
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                          >
                            <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                            Buy ${item.symbol} via 3-Way Pay
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Required CoinGecko Attribution & App-Computed Disclaimer */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3 text-[11px] text-zinc-500">
            <a
              href="https://www.coingecko.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-emerald-300"
            >
              Data by CoinGecko API
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <span>App-computed — not a CoinGecko field.</span>
          </footer>
        </div>
      </dialog>

      {/* Self-contained UniversalPayModal fallback when parent doesn't manage global modal */}
      {!onOpenUniversalPay && internalPayIntent ? (
        <UniversalPayModal
          open={Boolean(internalPayIntent)}
          onClose={() => setInternalPayIntent(null)}
          purpose={internalPayIntent.purpose}
          title={internalPayIntent.title}
          subtitle={internalPayIntent.subtitle}
          amountUsd={internalPayIntent.amountUsd}
          targetEndpoint={internalPayIntent.targetEndpoint}
          inputMint={internalPayIntent.inputMint}
          outputMint={internalPayIntent.outputMint}
          symbol={internalPayIntent.symbol}
          requestPayload={internalPayIntent.requestPayload}
          walletAddress={walletAddress}
          anonId={userAnonId}
          anonlBalance={anonlBalance}
          referralCode={referralCode}
        />
      ) : null}
    </>
  );
}

export default LaunchpadDrawer;
