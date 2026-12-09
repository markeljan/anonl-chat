/**
 * "1 pool", "2 pools": a count with its noun in the right number, so user-facing copy never
 * reads "pool(s)". Client-safe and pure.
 */
export function countNoun(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
