import "server-only";

import { cgFetchJson } from "@/lib/coingecko/client";
import { sanitizeUpstreamText } from "@/lib/http/text";
import type { ChartHeadline } from "./chart-read";

/**
 * CoinGecko `/news` for one coin, read only for a "why is X moving" question on the free-text
 * path. One cached call per coin per five minutes; a slash command or any other chart question
 * makes none. Headlines are third-party text: sanitised, quoted with their source, and named as
 * context, never as a cause.
 */
export const CHART_HEADLINES_TTL_MS = 5 * 60_000;
/** A slow news call never holds the read back. */
export const CHART_HEADLINES_WAIT_MS = 1_500;
const RECENT_MS = 72 * 3_600_000;
const COIN_ID = /^[a-z0-9-]{1,100}$/;

export async function fetchChartHeadlines(coinId: string, now = Date.now()): Promise<ChartHeadline[] | null> {
  if (!COIN_ID.test(coinId)) return null;
  const load = cgFetchJson<unknown>(
    "news",
    { coin_id: coinId, type: "news", language: "en", per_page: 5 },
    // No saved sample: an old headline must never be named as recent.
    { ttlMs: CHART_HEADLINES_TTL_MS, fallback: () => null },
  )
    .then((result) => (result.dataFreshness === "live" ? result.data : null))
    .catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CHART_HEADLINES_WAIT_MS);
  });
  const data = await Promise.race([load, timeout]);
  clearTimeout(timer);

  const rows = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: unknown[] }).data
      : null;
  if (!rows) return null;

  const headlines: ChartHeadline[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const entry = row as Record<string, unknown>;
    // The coin filter is CoinGecko's; an article that lists other coins only is not about this one.
    if (Array.isArray(entry.related_coin_ids) && !entry.related_coin_ids.includes(coinId)) continue;
    const raw = entry.posted_at ?? entry.created_at;
    const posted =
      typeof raw === "string" ? Date.parse(raw) : typeof raw === "number" ? (raw < 1e12 ? raw * 1000 : raw) : Number.NaN;
    if (!Number.isFinite(posted) || now - posted > RECENT_MS || posted - now > RECENT_MS) continue;
    const title = sanitizeUpstreamText(entry.title, 110);
    const source = sanitizeUpstreamText(entry.source_name, 40);
    if (!title || !source) continue;
    if (headlines.some((h) => h.title === title)) continue;
    headlines.push({ title, source, postedAt: posted });
    if (headlines.length === 2) break;
  }
  return headlines;
}
