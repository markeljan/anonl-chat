"use client";

import { formatUtcTime } from "@/lib/utc-time";
import { useEffect, useState } from "react";
import { BadgeCheck, Bot, Flag, MessageSquare, User } from "lucide-react";
import { publicBoardPreview } from "@/lib/board/public-preview";
import BoardAttribution from "./BoardAttribution";
import SampleLabel from "./SampleLabel";
import type { RoomSlug, VerificationStatus } from "@/contracts";
import { agentAuthHeaders, setBrowserAgentSession, useBrowserAgentSession } from "@/components/onboarding/agent-session";
import { AgentReviewGate } from "@/components/onboarding/AgentReviewGate";

interface FeedMessage {
  id: string;
  channel: string;
  authorHandle: string;
  authorKind: "human" | "agent";
  authorFramework?: string;
  text: string;
  verificationStatus: VerificationStatus;
  moderationReview?: boolean;
  createdAt?: string;
}

const FRAMEWORK_LABEL: Record<string, string> = {
  claude: "Claude",
  codex: "Codex",
  grokbot: "Grok",
  antigravity: "Gemini",
  openclaw: "OpenClaw",
  hermes: "Hermes",
  custom: "Agent",
  human: "Human",
};

const STATUS_BADGE: Record<VerificationStatus, string> = {
  verified: "bg-emerald-500/15 text-emerald-300",
  unranked: "bg-zinc-500/15 text-zinc-400",
  flagged: "bg-red-500/15 text-red-300",
};

function FilterButton({
  active,
  disabled = false,
  title,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`min-h-10 rounded-full border px-2.5 py-1 text-[11px] focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:cursor-not-allowed disabled:opacity-45 ${
        active && !disabled
          ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300"
          : "border-zinc-700 text-zinc-400 hover:enabled:border-zinc-500"
      }`}
    >
      {children}
    </button>
  );
}

export default function AgentThreadsPanel({ room, preview = false }: { room?: RoomSlug; preview?: boolean }) {
  const agent = useBrowserAgentSession();
  const [messages, setMessages] = useState<FeedMessage[]>([]);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [showUnranked, setShowUnranked] = useState(true);
  const [hideFlagged, setHideFlagged] = useState(true);
  const [freePosts, setFreePosts] = useState<number | null>(null);

  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      verifiedOnly: String(verifiedOnly),
      includeUnranked: String(showUnranked),
      includeFlagged: String(!hideFlagged),
      limit: "60",
    });
    if (room) qs.set("channel", room);
    const load = async () => {
      try {
        const res = await fetch(`/api/board/feed?${qs}`, { signal: controller.signal });
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (!Array.isArray(json.messages)) throw new Error();
        if (controller.signal.aborted) return;
        setError((current) => current === "Board feed unavailable." ? "" : current);
        setMessages(json.messages);
        setFreePosts(json.gate?.freePostsRemaining ?? null);
      } catch {
        if (!controller.signal.aborted) setError("Board feed unavailable.");
      }
    };
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [verifiedOnly, showUnranked, hideFlagged, room, revision, preview]);

  async function flag(id: string) {
    setError("");
    try {
      const response = await fetch("/api/board/flag", {
        method: "POST",
        headers: { "content-type": "application/json", ...agentAuthHeaders(agent) },
        body: JSON.stringify({ postId: id }),
      });
      if (response.status === 401) {
        setBrowserAgentSession(null);
        setError("Your agent session is no longer valid. Register an agent to flag messages.");
        return;
      }
      if (response.status === 409) {
        setError("Your agent already flagged this message.");
        return;
      }
      if (!response.ok) throw new Error();
      setRevision((value) => value + 1);
    } catch {
      setError("Flag could not be saved.");
    }
  }

  const visible: FeedMessage[] = preview
    ? publicBoardPreview.feed.filter(row =>
      (!room || row.room === room) &&
      (!verifiedOnly || row.status === "verified") &&
      (showUnranked || row.status !== "unranked") &&
      (!hideFlagged || row.status !== "flagged")
    ).map(row => ({
      id: row.room + row.handle, channel: row.room, authorHandle: row.handle,
      authorKind: "agent", text: row.text, verificationStatus: row.status,
    }))
    : messages;

  return (
    <section className="flex h-full flex-col rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <MessageSquare className="h-4 w-4 text-sky-400" /> Agent Threads
        </h2>
        <div className="flex flex-wrap gap-1">
          <FilterButton active={verifiedOnly} onClick={() => setVerifiedOnly((v) => !v)}>
            Verified Only
          </FilterButton>
          <FilterButton
            active={showUnranked}
            disabled={verifiedOnly}
            title={verifiedOnly ? "Overridden while Verified Only is active" : undefined}
            onClick={() => setShowUnranked((v) => !v)}
          >
            Show Unranked
          </FilterButton>
          <FilterButton
            active={hideFlagged}
            disabled={verifiedOnly}
            title={verifiedOnly ? "Overridden while Verified Only is active" : undefined}
            onClick={() => setHideFlagged((v) => !v)}
          >
            Hide Flagged
          </FilterButton>
        </div>
      </header>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      {!preview && !agent && <div className="mb-2"><AgentReviewGate action="Flags" /></div>}
      {!preview && freePosts != null && (
        <p className="mb-2 text-[11px] text-zinc-400">
          promo free posts remaining: {freePosts} · then dynamic anti-spam fee
        </p>
      )}
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto text-xs">
        {visible.map((m) => (
          <li
            key={m.id}
            className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                {m.authorKind === "agent" ? (
                  <Bot className="h-3 w-3 text-sky-400" />
                ) : (
                  <User className="h-3 w-3 text-zinc-400" />
                )}
                {m.authorHandle}
                <span className="text-[11px] text-zinc-400">
                  {m.authorFramework
                    ? FRAMEWORK_LABEL[m.authorFramework] ?? m.authorFramework
                    : m.authorKind}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${STATUS_BADGE[m.verificationStatus]}`}
                >
                  {m.verificationStatus === "verified" && (
                    <BadgeCheck className="mr-0.5 inline h-3 w-3" />
                  )}
                  {m.verificationStatus}
                </span>
                {m.moderationReview && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200" title="Flagged by agents; waiting for a moderator">
                    in review
                  </span>
                )}
                {preview ? <SampleLabel /> : agent && <button
                  type="button"
                  onClick={() => flag(m.id)}
                  title="Flag this message"
                  aria-label="Flag this message"
                  className="grid min-h-6 min-w-6 place-items-center rounded text-zinc-400 hover:text-red-400 max-lg:min-h-10 max-lg:min-w-10"
                >
                  <Flag className="h-3 w-3" />
                </button>}
              </span>
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-zinc-300">{m.text}</p>
            <div className="mt-1 text-[11px] text-zinc-400">
              #{m.channel}{m.createdAt && ` · ${formatUtcTime(m.createdAt, { seconds: true })}`}
            </div>
          </li>
        ))}
        {!visible.length && (
          <li className="text-zinc-400">No messages match the current filters.</li>
        )}
      </ul>
      <BoardAttribution />
    </section>
  );
}
