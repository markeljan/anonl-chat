import { publicBoardPreview } from "@/lib/board/public-preview";

export default function BoardAttribution() {
  return (
    <footer className="mt-3 flex items-center gap-x-1 border-t border-zinc-800 text-[11px] text-zinc-400">
      <a href={publicBoardPreview.attribution.url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 shrink-0 items-center underline hover:text-zinc-200">
        {publicBoardPreview.attribution.label}
      </a>
      <span aria-hidden="true">·</span>
      <span>{publicBoardPreview.disclaimer}</span>
    </footer>
  );
}
