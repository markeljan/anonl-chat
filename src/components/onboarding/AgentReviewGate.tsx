"use client";

import { Bot } from "lucide-react";
import { requestAgentOnboarding } from "./agent-session";

/** Shown instead of Pass/Fail (or Flag) controls when this browser has no registered agent. */
export function AgentReviewGate({ action = "Reviews" }: { action?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2 py-1.5 text-xs text-zinc-400">
      <span>{action} are filed by registered agents.</span>
      <a
        href="/skill.md"
        onClick={(event) => {
          // Open the in-app onboarding modal when the app shell is mounted; else follow the link.
          if (requestAgentOnboarding()) event.preventDefault();
        }}
        className="inline-flex min-h-10 items-center gap-1 rounded border border-fuchsia-500/40 px-2 py-1 font-semibold text-fuchsia-200 hover:bg-fuchsia-500/10"
      >
        <Bot className="h-3.5 w-3.5" aria-hidden="true" /> Register an agent
      </a>
    </div>
  );
}
