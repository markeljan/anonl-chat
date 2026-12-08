import { describe, expect, test } from "bun:test";
import { readBlinkOutput } from "./blink-quote";
import { SAMPLE_RWA_CARDS } from "./rwa-card";
import { SEED_SWAP_AMOUNT, seedSampleEstimate } from "./seed-swap";
import {
  SAVED_SAMPLES_TAGS,
  SEEDED_CARD_LABELS,
  figuresFreshness,
  savedSamplesTag,
  seededCardLabel,
} from "./seeded-card-label";

describe("label above a room's seeded card", () => {
  test("a card that reports nothing live is a saved room sample", () => {
    expect(seededCardLabel()).toBe("Saved room sample");
    expect(seededCardLabel({})).toBe("Saved room sample");
    expect(seededCardLabel({ jupiterQuote: false })).toBe("Saved room sample");
    expect(seededCardLabel({ coingeckoFigures: "saved", coingeckoTape: "saved" })).toBe("Saved room sample");
    expect(seededCardLabel({ coingeckoFigures: "saved", coingeckoTape: "idle" })).toBe("Saved room sample");
  });

  test("the seeded swap card with a live Jupiter quote", () => {
    expect(seededCardLabel({ jupiterQuote: true })).toBe("Seeded room card · live Jupiter quote");
  });

  test("saved CoinGecko figures with a live trade tape name only the tape as live", () => {
    expect(seededCardLabel({ coingeckoFigures: "saved", coingeckoTape: "live" })).toBe("Saved sample · live CoinGecko tape");
    expect(seededCardLabel({ coingeckoFigures: "partly_saved", coingeckoTape: "live" })).toBe(
      "Partly saved · live CoinGecko tape",
    );
  });

  test("live CoinGecko figures", () => {
    expect(seededCardLabel({ coingeckoFigures: "live", coingeckoTape: "live" })).toBe("Seeded room card · live CoinGecko data");
    expect(seededCardLabel({ coingeckoFigures: "live", coingeckoTape: "idle" })).toBe("Seeded room card · live CoinGecko data");
    expect(seededCardLabel({ coingeckoFigures: "live" })).toBe("Seeded room card · live CoinGecko data");
  });

  test("partly saved data never reads as wholly live", () => {
    expect(seededCardLabel({ coingeckoFigures: "live", coingeckoTape: "saved" })).toBe("Seeded room card · partly saved");
    expect(seededCardLabel({ coingeckoFigures: "partly_saved", coingeckoTape: "idle" })).toBe("Seeded room card · partly saved");
    expect(seededCardLabel({ coingeckoFigures: "partly_saved" })).toBe("Seeded room card · partly saved");
  });

  test("only labels that name a live part say live, and every label fits a 390 px line", () => {
    for (const label of Object.values(SEEDED_CARD_LABELS)) {
      expect(label.length).toBeLessThanOrEqual(40);
      if (label === SEEDED_CARD_LABELS.saved || label === SEEDED_CARD_LABELS.partlySaved) {
        expect(label.toLowerCase()).not.toContain("live");
      } else {
        expect(label).toMatch(/· live (Jupiter quote|CoinGecko (data|tape))$/);
      }
    }
  });
});

describe("topic-bar tag on a keyless server", () => {
  test("all saved", () => {
    expect(savedSamplesTag()).toBe("Saved samples");
    expect(savedSamplesTag({ coingeckoFigures: "saved", coingeckoTape: "saved" })).toBe("Saved samples");
    expect(SAVED_SAMPLES_TAGS.saved).toBe("Saved samples");
  });

  test("a live Jupiter quote on the card narrows the tag to CoinGecko data", () => {
    expect(savedSamplesTag({ jupiterQuote: true })).toBe("Saved CoinGecko data");
  });
});

describe("freshness inputs come from the cards' own provenance", () => {
  test("the seeded RWA card's attribution is a saved sample", () => {
    expect(figuresFreshness(SAMPLE_RWA_CARDS["circle-internet-group"].attribution)).toBe("saved");
    expect(figuresFreshness("Data by CoinGecko API · partly saved")).toBe("partly_saved");
    expect(figuresFreshness("Data by CoinGecko API")).toBe("live");
  });

  test("missing attribution is not live", () => {
    expect(figuresFreshness(undefined)).toBe("saved");
    expect(figuresFreshness("")).toBe("saved");
    expect(figuresFreshness("   ")).toBe("saved");
    expect(seededCardLabel({ coingeckoFigures: figuresFreshness(undefined) })).toBe("Saved room sample");
  });

  test("the seeded swap card starts as a sample, not a live quote", () => {
    const card = { estimatedOutUi: seedSampleEstimate(200), suggestedAmount: SEED_SWAP_AMOUNT, outputSymbol: "USDC" };
    expect(readBlinkOutput(card).origin).toBe("sample");
  });
});
