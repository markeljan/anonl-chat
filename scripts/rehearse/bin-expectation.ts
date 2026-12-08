/**
 * What the new build's public Raw Bin list must show for a drop the OLD build sealed, decided from
 * the old build's own drop (its cid), never from the new build's answer.
 *
 * - Legacy drops (3282e3f and earlier: unsalted content-hash cid) keep showing their public
 *   keyFingerprint, unchanged.
 * - hmac-sha256-v2 drops (8f7b95e and later: cid `vault-v2-<64 hex>`) never show keyFingerprint
 *   (publicView omits it by design) and name commitmentScheme "hmac-sha256-v2".
 */
export const V2_SCHEME = "hmac-sha256-v2";
const V2_CID = /^vault-v2-[0-9a-f]{64}$/;

export function oldDropScheme(cid: string): "legacy" | typeof V2_SCHEME {
  return V2_CID.test(cid) ? V2_SCHEME : "legacy";
}

/** Returns why the listed item does not match the old drop, or null when it does. */
export function oldDropListMismatch(
  item: Record<string, unknown>,
  seed: { binCid?: string; binKeyFingerprint?: string },
): string | null {
  if (typeof seed.binCid !== "string") return "seed has no drop cid";
  if (item.cid !== seed.binCid) return "cid changed";
  if (oldDropScheme(seed.binCid) === V2_SCHEME) {
    if ("keyFingerprint" in item) return "hmac-sha256-v2 drop exposes keyFingerprint";
    if (item.commitmentScheme !== V2_SCHEME) return `commitmentScheme ${String(item.commitmentScheme)}, expected ${V2_SCHEME}`;
    return null;
  }
  return item.keyFingerprint === seed.binKeyFingerprint ? null : "legacy keyFingerprint changed";
}
