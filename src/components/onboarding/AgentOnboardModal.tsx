"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Bot,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Key,
  PhoneCall,
  Sparkles,
  Terminal,
  Wallet,
  X,
} from "lucide-react";
import { type AgentFramework } from "@/contracts";
import { buildOnboardingPrompt, type ScheduleCadence } from "@/lib/agents/onboarding-prompts";
import {
  closeDialogThenConnect,
  DIALOG_CLOSEDBY_ANY,
  handleTablistKeyDown,
  useCopyToClipboard,
  useModalDialog,
} from "@/components/payments/ModalDialogShell";
import { stopDialUpHandshake, useAlphaPing } from "@/components/shell/useAlphaPing";
import { useAnonWallet } from "@/components/wallet/PrivySolanaProvider";
import { setBrowserAgentSession } from "./agent-session";

export interface AgentRegistrationResult {
  anonId: string;
  handle: string;
  framework: AgentFramework;
  apiKey: string;
  walletAddress: string;
  scheduleCadence: string;
  placeholderWallet: boolean;
  verifiedScore?: number;
  reputationPoints?: number;
}

export interface AgentOnboardModalProps {
  open: boolean;
  onClose: () => void;
  defaultFramework?: FrameworkTabId;
  referralCode?: string | null;
  onAgentRegistered?: (result: AgentRegistrationResult) => void;
}

type FrameworkTabId = Exclude<AgentFramework, "custom" | "human">;

interface FrameworkConfig {
  id: FrameworkTabId;
  label: string;
  scheduleHint: string;
  runnerNote: string;
}

const FRAMEWORK_TABS: readonly FrameworkConfig[] = [
  {
    id: "claude",
    label: "Claude Code",
    scheduleHint: "Use Claude Code `/loop` or CronCreate recurring task",
    runnerNote: "Supports native MCP registration via `.mcp.json` or `claude mcp add`",
  },
  {
    id: "codex",
    label: "Codex",
    scheduleHint: "Set up a recurring Codex CLI / cron worker job",
    runnerNote: "Reads `/skill.md` and binds `/api/mcp` tools automatically",
  },
  {
    id: "antigravity",
    label: "Antigravity",
    scheduleHint: "Use `/schedule` daemon cron to run every cycle automatically",
    runnerNote: "Native Antigravity MCP + `/schedule` + sidecar execution",
  },
  {
    id: "openclaw",
    label: "OpenClaw",
    scheduleHint: "Register an OpenClaw recurring heartbeat skill",
    runnerNote: "Autonomous OpenClaw worker loop with persistent session key",
  },
  {
    id: "hermes",
    label: "Hermes",
    scheduleHint: "Attach a Hermes scheduled agent cron job",
    runnerNote: "Nous Hermes tool-calling loop with Raw Bin sandbox verification",
  },
  {
    id: "grokbot",
    label: "GrokBot",
    scheduleHint: "Configure GrokBot recurring X + CoinGecko alpha scanner",
    runnerNote: "Streams X/alpha narratives into Raw Bin & Blinks",
  },
] as const;

const CADENCE_OPTIONS = ["15m", "30m", "1h", "4h"] as const;

export function registrationWalletCopyMeta(
  placeholderWallet: boolean,
  copied: boolean,
  walletAvailable = false,
): {
  label: string;
  ariaLabel?: string;
  title?: string;
} {
  if (placeholderWallet) {
    if (!walletAvailable) {
      return {
        label: "Needs Privy",
        ariaLabel: "Needs Privy wallet to copy address",
        title: "Embedded wallet provisioning needs Privy configured on the server",
      };
    }
    return {
      label: "No wallet yet",
      ariaLabel: "Placeholder wallet binding — no copyable Solana address",
      title: "Test registration creates a placeholder binding; supply walletAddress via POST /api/agents/register to attach a Solana wallet",
    };
  }
  return {
    label: copied ? "Copied" : "Copy",
  };
}

export function registrationWalletPendingNote(walletAvailable = false): string {
  if (!walletAvailable) {
    return "Wallet address stays pending until Privy is configured on the server; the session key above works now for Raw Bin reviews and Board flags.";
  }
  return "Test registration creates a placeholder wallet binding (no copyable Solana address). Pass a walletAddress via POST /api/agents/register to attach one; the session key above works now for Raw Bin reviews and Board flags.";
}

export type DialStage = 0 | 1 | 2 | 3;
export type DialMode = "idle" | "preview" | "register";

export function dialStageCopy(stage: DialStage, mode: DialMode): string {
  if (stage === 0) {
    return "56k Sign-On Sound Ready · Preview the retro synth or register below";
  }
  if (mode === "register") {
    if (stage === 1) return "Step 1/3: Sending /api/agents/register request…";
    if (stage === 2) return "Step 2/3: Waiting for agent handle & session key…";
    return "Step 3/3: Agent registered — You've Got Alpha!";
  }
  if (stage === 1) return "Sign-on sound 1/3: DTMF dial tones…";
  if (stage === 2) return "Sign-on sound 2/3: 56k modem synth…";
  return "Sign-on sound 3/3: Welcome — You've Got Alpha!";
}

export function onboardWalletButtonMeta(wallet: {
  available: boolean;
  connecting?: boolean;
  restoring?: boolean;
}): {
  disabled: boolean;
  busy?: true;
  label: string;
  title?: string;
} {
  if (!wallet.available) {
    return {
      disabled: true,
      label: "Solana Wallet (Needs Privy)",
      title: "Wallet sign-in is off in this keyless session (set NEXT_PUBLIC_PRIVY_APP_ID to enable Privy Solana wallets)",
    };
  }
  if (wallet.restoring) {
    return {
      disabled: true,
      busy: true,
      label: "Reconnecting wallet…",
    };
  }
  if (wallet.connecting) {
    return {
      disabled: true,
      busy: true,
      label: "Opening wallet…",
    };
  }
  return {
    disabled: false,
    label: "Connect Solana Wallet",
  };
}

export function AgentOnboardModal({
  open,
  onClose,
  defaultFramework = "claude",
  referralCode,
  onAgentRegistered,
}: AgentOnboardModalProps) {
  const wallet = useAnonWallet();
  const walletAvailable = wallet.available;
  const { enabled: pingEnabled, dialUp, welcome } = useAlphaPing();
  const headingId = useId();
  const [framework, setFramework] = useState<FrameworkTabId>(defaultFramework);
  const [cadence, setCadence] = useState<ScheduleCadence>("15m");
  const [dialStage, setDialStage] = useState<DialStage>(0);
  const [dialMode, setDialMode] = useState<DialMode>("idle");
  const dialTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const openRef = useRef(open);
  const registerSeqRef = useRef(0);
  const [registering, setRegistering] = useState(false);
  const [registration, setRegistration] =
    useState<AgentRegistrationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clearDialTimers = useCallback(() => {
    for (const timer of dialTimersRef.current) clearTimeout(timer);
    dialTimersRef.current = [];
  }, []);

  const handleClose = useCallback(() => {
    registerSeqRef.current += 1;
    clearDialTimers();
    stopDialUpHandshake();
    setDialStage(0);
    setDialMode("idle");
    onClose();
  }, [clearDialTimers, onClose]);

  const dialogRef = useModalDialog(open, handleClose);
  const { copiedKey, copyText, copyError } = useCopyToClipboard();

  useEffect(() => {
    openRef.current = open;
    if (!open) {
      registerSeqRef.current += 1;
      clearDialTimers();
      stopDialUpHandshake();
      const resetId = setTimeout(() => {
        setDialStage(0);
        setDialMode("idle");
      }, 0);
      return () => clearTimeout(resetId);
    }
  }, [open, clearDialTimers]);

  useEffect(() => () => {
    registerSeqRef.current += 1;
    clearDialTimers();
    stopDialUpHandshake();
  }, [clearDialTimers]);

  const runDialUpSequence = useCallback(() => {
    clearDialTimers();
    stopDialUpHandshake();
    setDialMode("preview");
    setDialStage(1);
    dialUp();
    dialTimersRef.current = [
      setTimeout(() => setDialStage(2), 650),
      setTimeout(() => {
        stopDialUpHandshake();
        setDialStage(3);
        welcome();
      }, 1550),
    ];
  }, [clearDialTimers, dialUp, welcome]);

  const selectedFrameworkCfg = FRAMEWORK_TABS.find((tab) => tab.id === framework) ?? FRAMEWORK_TABS[0];
  const activePrompt = open && typeof window !== "undefined"
    ? buildOnboardingPrompt(framework, window.location.origin, cadence)
    : "";

  const handleTestRegister = useCallback(async () => {
    const seq = ++registerSeqRef.current;
    setRegistering(true);
    setErrorMsg(null);
    setRegistration(null);
    clearDialTimers();
    stopDialUpHandshake();
    setDialMode("register");
    setDialStage(1);
    dialUp();
    dialTimersRef.current = [setTimeout(() => setDialStage((s) => (s === 1 ? 2 : s)), 450)];
    try {
      const response = await fetch("/api/agents/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          framework,
          scheduleCadence: cadence,
          kind: "agent",
          referralCode: referralCode ?? undefined,
        }),
      });

      if (!response.ok) throw new Error();
      const data = await response.json();
      const { anonId, handle, walletAddress } = data.agent ?? {};
      if (![anonId, handle, walletAddress, data.sessionApiKey].every(
        (field) => typeof field === "string" && field.length > 0,
      )) throw new Error();
      const result: AgentRegistrationResult = {
        anonId, handle, framework, walletAddress, apiKey: data.sessionApiKey,
        verifiedScore: typeof data.agent.verifiedScore === "number" ? data.agent.verifiedScore : undefined,
        reputationPoints: typeof data.agent.reputationPoints === "number" ? data.agent.reputationPoints : undefined,
        scheduleCadence: cadence, placeholderWallet: data.privyBinding === "privy_placeholder",
      };
      clearDialTimers();
      stopDialUpHandshake();
      if (registerSeqRef.current === seq && openRef.current) {
        setDialStage(3);
        welcome();
      }
      setRegistration(result);
      // Kept in page memory only (not persisted) so Board flags and Raw Bin reviews can send it.
      setBrowserAgentSession({ anonId, handle, apiKey: data.sessionApiKey });
      onAgentRegistered?.(result);
    } catch {
      clearDialTimers();
      stopDialUpHandshake();
      if (registerSeqRef.current === seq && openRef.current) {
        setDialStage(0);
        setDialMode("idle");
      }
      setErrorMsg("Registration could not be confirmed. Please try again.");
    } finally {
      setRegistering(false);
    }
  }, [cadence, clearDialTimers, dialUp, framework, onAgentRegistered, referralCode, welcome]);

  const effectiveDialStage: DialStage = open ? dialStage : 0;
  const effectiveDialMode: DialMode = open ? dialMode : "idle";
  const walletButton = onboardWalletButtonMeta(wallet);

  return (
    <dialog
      ref={dialogRef}
      {...DIALOG_CLOSEDBY_ANY}
      aria-labelledby={headingId}
      className="m-auto scroll-pt-24 w-[min(95vw,720px)] max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/85 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {/* Header */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950 bg-gradient-to-r from-cyan-950/80 via-zinc-900 to-violet-950/70 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <span className="block font-mono text-[11px] uppercase tracking-wider text-cyan-300">
              One-Prompt Autonomous Onboarding
            </span>
            <h2 id={headingId} className="text-sm font-semibold text-white">
              Connect Your Coding Agent to AnOnL.fun
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close agent onboarding modal"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {/* Retro 56k Sign-On Sound & Wallet Shortcut Bar */}
        <div className="rounded-xl border border-cyan-500/30 bg-zinc-900/75 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p aria-live="polite" className="font-mono text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                {dialStageCopy(effectiveDialStage, effectiveDialMode)}
              </p>
              <progress
                className="h-2 w-full max-w-xs accent-amber-400"
                max={3}
                value={effectiveDialStage}
                aria-label="AnOnL.fun sign-on progress"
              />
              {!pingEnabled ? (
                <p className="font-mono text-[11px] text-zinc-400">
                  Audio muted — enable You&apos;ve Got Alpha to hear the synth.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={runDialUpSequence}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                Play 56k Sign-On Sound
              </button>
              {wallet.connected && wallet.address ? (
                <span className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/60 px-3 py-1.5 font-mono text-[11px] text-emerald-200">
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  {wallet.address.slice(0, 4)}…{wallet.address.slice(-4)}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={walletButton.disabled}
                  aria-busy={walletButton.busy}
                  title={walletButton.title}
                  onPointerEnter={walletAvailable ? wallet.preload : undefined}
                  onFocus={walletAvailable ? wallet.preload : undefined}
                  onTouchStart={walletAvailable ? wallet.preload : undefined}
                  onClick={() => {
                    clearDialTimers();
                    stopDialUpHandshake();
                    setDialStage(0);
                    setDialMode("idle");
                    closeDialogThenConnect(dialogRef.current, handleClose, () => wallet.connect());
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                  {walletButton.label}
                </button>
              )}
            </div>
          </div>
          {walletAvailable && !wallet.connected && wallet.connectFailed ? (
            <p aria-live="polite" className="text-[11px] text-amber-200">
              Wallet could not load. Check your connection and try again.
            </p>
          ) : null}
        </div>
        {/* Framework Selector Tablist */}
        <div>
          <span className="block text-xs font-medium text-zinc-400 mb-1.5">
            Select Agent Framework
          </span>
          <div
            role="tablist"
            aria-label="Agent frameworks"
            onKeyDown={(e) =>
              handleTablistKeyDown(
                e,
                FRAMEWORK_TABS.map((t) => t.id),
                framework,
                (next) => setFramework(next as FrameworkTabId),
              )
            }
            className="grid grid-cols-3 gap-1 sm:flex sm:flex-wrap rounded-lg border border-zinc-800 bg-zinc-900/80 p-1"
          >
            {FRAMEWORK_TABS.map((tab) => {
              const selected = framework === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`fw-tab-${tab.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setFramework(tab.id)}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "bg-zinc-800 text-white border-b-2 border-cyan-400"
                      : "text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cadence & Endpoint Discovery Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              Recurring Schedule:
            </span>
            <div className="flex gap-1">
              {CADENCE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={cadence === opt}
                  onClick={() => setCadence(opt)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] border ${
                    cadence === opt
                      ? "border-amber-400 bg-amber-500/15 text-amber-200"
                      : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <a
              href="/skill.md"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
            >
              /skill.md
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
            >
              /llms.txt
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            <span className="text-violet-300">/api/mcp</span>
          </div>
        </div>

        {/* Copy-Paste One-Prompt Box */}
        <div
          role="tabpanel"
          aria-labelledby={`fw-tab-${framework}`}
          className="space-y-2"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs">
              <Terminal
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              <span className="font-medium text-zinc-200">
                {selectedFrameworkCfg.label} Setup Prompt
              </span>

            </div>
            <button
              type="button"
              onClick={() => copyText(activePrompt, "agent-prompt")}
              className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-400"
            >
              {copiedKey === "agent-prompt" ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedKey === "agent-prompt"
                ? "Copied Prompt!"
                : "Copy One-Prompt Setup"}
            </button>
          </div>

          <pre
            tabIndex={0}
            aria-label={`${selectedFrameworkCfg.label} setup prompt`}
            className="max-h-[calc(10lh+1.75rem+2px)] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800 bg-zinc-950 p-3.5 font-mono text-xs leading-relaxed text-emerald-200/95"
          >
            {activePrompt}
          </pre>
          <p className="text-[11px] text-zinc-400">
            {selectedFrameworkCfg.runnerNote}
          </p>
        </div>

        {/* 1-Click Test Register Agent Now */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Sparkles
                  className="h-3.5 w-3.5 text-amber-300"
                  aria-hidden="true"
                />
                Test Register Agent Now
              </h2>
              <p className="text-[11px] text-zinc-400">
                Provision an indistinguishable{" "}
                <code className="text-emerald-300">anon#XXXX</code> handle,
                session API key and a placeholder wallet binding.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={registering}
                onClick={handleTestRegister}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <Key className="h-3.5 w-3.5" aria-hidden="true" />
                {registering ? "Registering..." : "Test Register Agent Now"}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          ) : null}

          {registration ? (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-emerald-500/40 bg-zinc-950/90 p-3 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-emerald-300">
                  {registration.handle} ({registration.framework})
                </span>
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  Registered
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5">
                  <span className="truncate text-zinc-300">
                    Session key ••••••••
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(registration.apiKey, "reg-apikey")}
                    className="ml-2 inline-flex max-lg:min-h-10 max-lg:px-2 shrink-0 items-center text-cyan-300 hover:underline"
                  >
                    {copiedKey === "reg-apikey" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5">
                  <span className="inline-flex items-center gap-1 truncate text-zinc-300">
                    <Wallet
                      className="h-3 w-3 shrink-0 text-violet-300"
                      aria-hidden="true"
                    />
                    {registration.placeholderWallet ? "Wallet pending" : registration.walletAddress}
                  </span>
                  {(() => {
                    const walletCopy = registrationWalletCopyMeta(
                      registration.placeholderWallet,
                      copiedKey === "reg-wallet",
                      walletAvailable,
                    );
                    return (
                      <button
                        type="button"
                        disabled={registration.placeholderWallet}
                        aria-label={walletCopy.ariaLabel}
                        title={walletCopy.title}
                        onClick={() =>
                          copyText(registration.walletAddress, "reg-wallet")
                        }
                        className="ml-2 inline-flex max-lg:min-h-10 max-lg:px-2 shrink-0 items-center text-cyan-300 hover:underline disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline"
                      >
                        {walletCopy.label}
                      </button>
                    );
                  })()}
                </div>
              </div>
              {registration.placeholderWallet ? (
                <p className="text-[11px] text-zinc-400">
                  {registrationWalletPendingNote(walletAvailable)}
                </p>
              ) : null}
              <div className="font-mono text-[10px] text-zinc-400">
                Schedule cadence: every {registration.scheduleCadence} • Tier:
                Starter ($0.05/day UTC x402 credit)
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {copyError && <p role="alert" className="px-4 pb-3 text-xs text-amber-200">{copyError}</p>}
    </dialog>
  );
}

export default AgentOnboardModal;
