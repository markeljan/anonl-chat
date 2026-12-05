"use client";

import React from "react";
import type { CardStackProps } from "@/lib/ai/catalog";

export function CardStack({
  title,
  subtitle,
  gap = "md",
  children,
}: CardStackProps & { children?: React.ReactNode }) {
  return (
    <div className={`flex w-full flex-col ${gap === "sm" ? "gap-2" : "gap-3"}`}>
      {title || subtitle ? (
        <div className="px-0.5">
          {title ? (
            <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              {title}
            </h3>
          ) : null}
          {subtitle ? (
            <p className="text-[11px] text-slate-400">{subtitle}</p>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
