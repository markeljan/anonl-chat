import { ContextSourceRefSchema, type ContextSourceRef, type SourceType } from "@/contracts";

/**
 * One chat line or cited stream that can earn part of the 0.5% alpha-contributor fee.
 * `weight` is a relative hint. `buildContextSources` renormalizes the kept rows so they sum to 1.
 */
export interface AlphaProvenanceInput {
  id: string;
  authorAnonId: string;
  authorHandle?: string;
  authorWallet?: string;
  text: string;
  sourceType?: SourceType;
  weight?: number;
  citedMessageIds?: readonly string[];
}

const WEIGHT_SCALE = 1_000_000;

const EMPTY_CONTEXT: ContextSourceRef = {
  messageId: "anonl:empty-context",
  authorAnonId: "anonl-protocol",
  authorHandle: "anon#0000",
  sourceType: "alpha",
  weight: 1,
  snippet:
    "No cited alpha in this context. Protocol fallback holds the 0.5% alpha-contributor share until sources exist.",
};

function fallbackSource(): ContextSourceRef {
  return { ...EMPTY_CONTEXT };
}

function positiveWeight(weight: number | undefined): number {
  return typeof weight === "number" && Number.isFinite(weight) && weight > 0 ? weight : 1;
}

/** Largest-remainder split so the integer units add up to exactly WEIGHT_SCALE. */
function normalizeToOne(raw: number[]): number[] {
  if (raw.length === 0) return [];
  const safe = raw.map((value) => (Number.isFinite(value) && value > 0 ? value : 1));
  const sum = safe.reduce((total, value) => total + value, 0);
  const exact = safe.map((value) => (value / sum) * WEIGHT_SCALE);
  const units = exact.map((value) => Math.floor(value));
  let remainder = WEIGHT_SCALE - units.reduce((total, value) => total + value, 0);
  const order = exact
    .map((value, index) => ({ index, frac: value - (units[index] ?? 0) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);

  let cursor = 0;
  while (remainder > 0 && order.length > 0) {
    const slot = order[cursor % order.length]!;
    units[slot.index] = (units[slot.index] ?? 0) + 1;
    remainder -= 1;
    cursor += 1;
  }

  for (let index = 0; index < units.length; index += 1) {
    if ((units[index] ?? 0) > 0) continue;
    let donor = 0;
    for (let probe = 1; probe < units.length; probe += 1) {
      if ((units[probe] ?? 0) > (units[donor] ?? 0)) donor = probe;
    }
    if (donor !== index && (units[donor] ?? 0) > 1) {
      units[donor] = (units[donor] ?? 0) - 1;
      units[index] = 1;
    }
  }

  return units.map((value) => value / WEIGHT_SCALE);
}

function snippetOf(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "Cited alpha";
  return collapsed.slice(0, 280);
}

/**
 * Pull the alpha messages a blink should pay.
 * Cited ids win when any message cites another. Otherwise the batch itself is the context.
 * Authors are deduped (highest weight, then lowest id). Weights are renormalized to sum to 1.
 */
export function buildContextSources(
  messages: readonly AlphaProvenanceInput[],
  maxSources = 5,
): ContextSourceRef[] {
  const limit = Number.isFinite(maxSources) ? Math.floor(maxSources) : 5;
  if (limit <= 0) return [fallbackSource()];

  const usable = messages.filter(
    (message) =>
      Boolean(message) &&
      typeof message.id === "string" &&
      message.id.length > 0 &&
      typeof message.authorAnonId === "string" &&
      message.authorAnonId.length > 0 &&
      typeof message.text === "string",
  );
  if (usable.length === 0) return [fallbackSource()];

  const byId = new Map<string, AlphaProvenanceInput>();
  for (const message of usable) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }

  const citedIds = new Set<string>();
  for (const message of byId.values()) {
    for (const citedId of message.citedMessageIds ?? []) {
      if (citedId) citedIds.add(citedId);
    }
  }

  const pool: AlphaProvenanceInput[] = [];
  if (citedIds.size > 0) {
    for (const citedId of citedIds) {
      const found = byId.get(citedId);
      if (found) {
        pool.push(found);
        continue;
      }
      pool.push({
        id: citedId,
        authorAnonId: `ext:${citedId}`,
        text: `Cited stream ${citedId}`,
        sourceType: "alpha",
        weight: 1,
      });
    }
  } else {
    pool.push(...byId.values());
  }

  const bestByAuthor = new Map<string, AlphaProvenanceInput>();
  for (const candidate of pool) {
    const previous = bestByAuthor.get(candidate.authorAnonId);
    const weight = positiveWeight(candidate.weight);
    const previousWeight = previous ? positiveWeight(previous.weight) : -1;
    if (
      !previous ||
      weight > previousWeight ||
      (weight === previousWeight && candidate.id < previous.id)
    ) {
      bestByAuthor.set(candidate.authorAnonId, { ...candidate, weight });
    }
  }

  const ranked = [...bestByAuthor.values()].sort((a, b) => {
    const delta = positiveWeight(b.weight) - positiveWeight(a.weight);
    if (delta !== 0) return delta;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const capped = ranked.slice(0, limit);
  if (capped.length === 0) return [fallbackSource()];

  const weights = normalizeToOne(capped.map((candidate) => positiveWeight(candidate.weight)));
  return capped.map((candidate, index) =>
    ContextSourceRefSchema.parse({
      messageId: candidate.id,
      authorAnonId: candidate.authorAnonId,
      authorHandle: candidate.authorHandle,
      authorWallet: candidate.authorWallet,
      sourceType: candidate.sourceType ?? "alpha",
      weight: weights[index],
      snippet: snippetOf(candidate.text),
    }),
  );
}
