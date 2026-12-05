import { ACTION_HEADERS, actionOptions } from "@/lib/solana/tx-bridge";

export const OPTIONS = actionOptions;
export function GET() {
  return new Response(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#141627"/><path d="M28 47h70m0 0L84 33m14 14L84 61M100 81H30m0 0 14-14M30 81l14 14" stroke="#81ffcb" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    { headers: { ...ACTION_HEADERS, "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } },
  );
}
