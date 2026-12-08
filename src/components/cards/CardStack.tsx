"use client";

import React from "react";
import type { CardStackProps } from "@/lib/ai/catalog";

export function CardStack({
  title,
  subtitle,
  gap = "md",
  inspectAction,
  onInspectToken,
  children,
}: CardStackProps & { children?: React.ReactNode; onInspectToken?: (mint: string) => void }) {
  return (
    <div className={`flex w-full flex-col ${gap === "sm" ? "gap-2" : "gap-3"}`}>
      {title || subtitle ? (
        <div className="px-0.5">
          {title ? (
            <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              {title}
            </h2>
          ) : null}
          {subtitle ? (
            <p className="text-[11px] text-slate-400">{subtitle}</p>
          ) : null}
        </div>
      ) : null}
      {inspectAction && onInspectToken ? (
        <button
          type="button"
          onClick={() => onInspectToken(inspectAction.mint)}
          className="self-start rounded-md border border-amber-400/50 bg-amber-500/10 px-2.5 py-1 max-lg:min-h-10 text-xs font-semibold text-amber-100 hover:bg-amber-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300"
        >
          {inspectAction.label}
        </button>
      ) : null}
      {children}
    </div>
  );
}
