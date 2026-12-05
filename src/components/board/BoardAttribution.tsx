import { publicBoardPreview } from "@/lib/board/public-preview";

export default function BoardAttribution() {
  return (
    <footer className="mt-3 flex flex-wrap gap-x-1 border-t border-zinc-800 pt-2 text-[11px] text-zinc-400">
      <a href={publicBoardPreview.attribution.url} target="_blank" rel="noreferrer" className="underline hover:text-zinc-200">
        {publicBoardPreview.attribution.label}
      </a>
      <span aria-hidden="true">·</span>
      <span>{publicBoardPreview.disclaimer}</span>
    </footer>
  );
}
