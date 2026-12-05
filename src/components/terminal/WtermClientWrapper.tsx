"use client";

import dynamic from "next/dynamic";
import type { BoardTerminalProps } from "./WtermTerminalInner";

// `ssr: false` is only legal inside a Client Component — never import this
// wrapper from a Server Component directly for the dynamic part.
const WtermTerminalInner = dynamic(() => import("./WtermTerminalInner"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-black font-mono text-xs text-zinc-400">
      loading wterm…
    </div>
  ),
});

export default function WtermClientWrapper(props: BoardTerminalProps) {
  return <WtermTerminalInner {...props} />;
}
