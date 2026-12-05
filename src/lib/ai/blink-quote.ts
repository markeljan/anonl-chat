import type { BlinkSwapCardProps } from "@/contracts/cards";

const sourceLabels = {
  jupiter: "Live Jupiter quote at card creation",
  jupiterWithoutImpact: "Live Jupiter quote at card creation · impact unavailable",
  sample: "Saved-sample estimate · not a quote",
} as const;

/** Keep provenance alongside the amount through the existing card schema and tool stream. */
export function markBlinkOutput(output: string, source: keyof typeof sourceLabels): string {
  return output + " · " + sourceLabels[source];
}

export function readBlinkOutput(
  card: Pick<BlinkSwapCardProps, "estimatedOutUi" | "suggestedAmount" | "outputSymbol">,
  amount = card.suggestedAmount,
) {
  const [original, ...metadata] = (card.estimatedOutUi ?? "").split(" · ");
  const marker = metadata.join(" · ");
  const fromJupiter = marker === sourceLabels.jupiter || marker === sourceLabels.jupiterWithoutImpact;
  const changed = amount !== card.suggestedAmount;
  const match = /^([\d,.]+)\s+(\S+)$/.exec(original);
  const unit = match?.[2];
  const units = match ? Number(match[1].replaceAll(",", "")) : NaN;
  const scaled = (amount / card.suggestedAmount) * units;
  const valid = units >= 0 && Number.isFinite(scaled) && amount > 0 && card.suggestedAmount > 0;
  const output = !valid ? "—" : changed ? scaled.toFixed(scaled >= 10 ? 2 : 4) + " " + (unit ?? card.outputSymbol) : original;
  const live = fromJupiter && !changed && valid;
  let label = "Indicative estimate · source unknown, not a quote";
  if (live) label = sourceLabels.jupiter;
  else if (marker === sourceLabels.sample) label = sourceLabels.sample;
  else if (fromJupiter && changed) label = "Scaled estimate · not a quote";
  return { output, label, scaledFromJupiter: fromJupiter && changed && valid, showImpact: live && marker === sourceLabels.jupiter };
}
