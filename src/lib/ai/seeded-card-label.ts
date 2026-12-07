/**
 * The line above each room's seeded card, and the topic-bar tag, say what on that card is saved
 * and what is live. The card reports its own freshness (see `onSeededFreshness` in CardCallbacks);
 * nothing reported means everything on it is a saved sample.
 */
export interface SeededCardFreshness {
  /** The seeded swap card holds a live Jupiter quote (not CoinGecko data). */
  jupiterQuote?: boolean;
  /** The card's CoinGecko figures (price, market caps, issuers), from its attribution. */
  coingeckoFigures?: "saved" | "partly_saved" | "live";
  /** The CoinGecko trade tape: live only while its latest poll was live, as its own heading says. */
  coingeckoTape?: "live" | "saved" | "idle";
}

export const SEEDED_CARD_LABELS = {
  saved: "Saved room sample",
  jupiter: "Seeded room card · live Jupiter quote",
  coingecko: "Seeded room card · live CoinGecko data",
  savedWithTape: "Saved sample · live CoinGecko tape",
  partlySavedWithTape: "Partly saved · live CoinGecko tape",
  partlySaved: "Seeded room card · partly saved",
} as const;

export function seededCardLabel(f: SeededCardFreshness = {}): string {
  if (f.jupiterQuote) return SEEDED_CARD_LABELS.jupiter;
  const tapeLive = f.coingeckoTape === "live";
  if (f.coingeckoFigures === "live") {
    // A saved tape under live figures would make "live CoinGecko data" an overstatement.
    return f.coingeckoTape === "saved" ? SEEDED_CARD_LABELS.partlySaved : SEEDED_CARD_LABELS.coingecko;
  }
  if (f.coingeckoFigures === "partly_saved") {
    return tapeLive ? SEEDED_CARD_LABELS.partlySavedWithTape : SEEDED_CARD_LABELS.partlySaved;
  }
  return tapeLive ? SEEDED_CARD_LABELS.savedWithTape : SEEDED_CARD_LABELS.saved;
}

/** Topic-bar tag on a keyless server: CoinGecko data there are saved, but a Jupiter quote can be live. */
export const SAVED_SAMPLES_TAGS = { saved: "Saved samples", jupiter: "Saved CoinGecko data" } as const;

export function savedSamplesTag(f: SeededCardFreshness = {}): string {
  return f.jupiterQuote ? SAVED_SAMPLES_TAGS.jupiter : SAVED_SAMPLES_TAGS.saved;
}

/** Card attribution strings mark saved and partly saved CoinGecko data (see CoinGeckoAttributionFooter). */
export function figuresFreshness(attribution: string | undefined): NonNullable<SeededCardFreshness["coingeckoFigures"]> {
  const a = (attribution ?? "").trim().toLowerCase();
  if (!a) return "saved";
  if (a.includes("saved sample")) return "saved";
  if (a.includes("partly saved")) return "partly_saved";
  return "live";
}
