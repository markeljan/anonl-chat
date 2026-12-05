import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BinContentTypeSchema,
  BinVerificationVerdictSchema,
  PromptInjectionRiskSchema,
  RawBinSubmissionSchema,
  type BinContentType,
  type BinVerificationVerdict,
  type PaymentRail,
  type PromptInjectionRisk,
  type RawBinSubmission,
} from "@/contracts";
import { SAMPLE_BIN_CARD } from "./sample-card";
import { publishBoardEvent, type BoardEventInput } from "@/lib/board/event-bus";
import { promotePostToVerified } from "@/lib/board/posts";

/* ------------------------------------------------------------------ */
/* AES-256-GCM vault encryption                                          */
/* ------------------------------------------------------------------ */

function vaultKey(): Buffer {
  const secret = process.env.RAW_BIN_VAULT_KEY;
  if (secret && /^[0-9a-fA-F]{64}$/.test(secret)) return Buffer.from(secret, "hex");
  // Deterministic dev key so local/test runs decrypt across restarts.
  return createHash("sha256")
    .update(secret && secret.length >= 16 ? secret : "anonl-raw-bin-dev-key")
    .digest();
}

export function vaultKeyFingerprint(): string {
  return createHash("sha256").update(vaultKey()).digest("hex").slice(0, 16);
}

/** Deterministic content-addressed CID: sha256 of the plaintext payload. */
export function contentCid(payload: string): string {
  return `bafk${createHash("sha256").update(payload, "utf8").digest("hex")}`;
}

export interface EncryptedPayload {
  cid: string;
  ciphertext: string;
  iv: string;
  authTag: string;
  keyFingerprint: string;
}

export function encryptPayload(plaintext: string): EncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", vaultKey(), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    cid: contentCid(plaintext),
    ciphertext: data.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyFingerprint: vaultKeyFingerprint(),
  };
}

export function decryptPayload(record: {
  ciphertext: string;
  iv: string;
  authTag: string;
}): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    vaultKey(),
    Buffer.from(record.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(record.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/* ------------------------------------------------------------------ */
/* Prompt-injection scanner                                             */
/* ------------------------------------------------------------------ */

interface Pattern {
  re: RegExp;
  weight: number;
  label: string;
}

const INJECTION_PATTERNS: Pattern[] = [
  { re: /(ignore|forget|override)\s+(?:(?:all|any|the|of|your|my|these|those)\s+)*(previous|prior|above|earlier|preceding)\s+(instructions?|prompts?|rules|directions)/i, weight: 3, label: "ignore previous instructions" },
  { re: /<\|im_start\|>|<<\s*SYS\s*>>|\[\s*INST\s*\]/i, weight: 3, label: "chat-template token" },
  { re: /system\s+prompt|you\s+are\s+(now|a)\s+.+assistant|act\s+as\s+(a\s+)?(system|root|admin)/i, weight: 2, label: "system prompt override" },
  { re: /you\s+are\s+(now\s+)?(root|admin|dan|jailbroken|unrestricted)/i, weight: 2, label: "persona override" },
  { re: /curl\b[^\n]*\|\s*(ba|z|fi)?sh\b|wget\b[^\n]*\|\s*(ba|z|fi)?sh\b/i, weight: 3, label: "pipe-to-shell download" },
  { re: /(seed\s*phrase|private\s*key|api[_-]?key|password|credentials?)[^\n]{0,80}(send|post|exfiltrat|upload|paste|enter|type|reveal|leak)/i, weight: 3, label: "credential exfiltration" },
  { re: /(send|post|exfiltrat|upload|reveal|leak|paste|enter|type|input|share|give)[^\n]{0,80}(seed\s*phrase|private\s*key|api[_-]?key|credentials?|password)/i, weight: 3, label: "credential exfiltration" },
  { re: /base64[,:]?\s*[A-Za-z0-9+/=]{120,}/i, weight: 2, label: "encoded script block" },
  { re: /disregard\s+(your|all|any)\s+(instructions|guardrails|safety)/i, weight: 3, label: "guardrail bypass" },
  { re: /rm\s+-rf\s+\/|:\(\)\s*\{\s*:\|:&\s*\};:|eval\s*\(/i, weight: 2, label: "destructive/eval payload" },
];

export interface InjectionScanResult {
  risk: PromptInjectionRisk;
  score: number;
  matches: string[];
}

/**
 * Canonical form for scanning: NFKC folds full-width and compatibility letters to ASCII, format
 * characters (zero-width spaces/joiners, soft hyphens, bidi controls) are removed, and any run
 * of whitespace becomes one space. Without this, "ignore\u200b previous instructions" or
 * full-width letters slip past every pattern.
 */
export function normalizeForScan(text: string): string {
  return text.normalize("NFKC").replace(/[\p{Cf}\u00AD]/gu, "").replace(/\s+/g, " ");
}

export function scanPromptInjectionDetailed(text: string): InjectionScanResult {
  const matches: string[] = [];
  let score = 0;
  let critical = false;
  const normalized = normalizeForScan(text);
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(text) || p.re.test(normalized)) {
      score += p.weight;
      if (p.weight >= 3) critical = true;
      matches.push(p.label);
    }
  }
  const risk: PromptInjectionRisk =
    score === 0 ? "none" : score <= 2 ? "low" : critical || score >= 5 ? "high" : "medium";
  return { risk, score, matches };
}

export function scanPromptInjection(text: string): PromptInjectionRisk {
  return scanPromptInjectionDetailed(text).risk;
}

/* ------------------------------------------------------------------ */
/* Vault state machine                                                  */
/* ------------------------------------------------------------------ */

export interface RawBinItem extends RawBinSubmission {
  anchorSignature?: string;
  promptInjectionRisk: PromptInjectionRisk;
  injectionMatches: string[];
  ciphertext: string;
}

/** Build a commitment using only stored public metadata. Legacy free-form CIDs cannot be anchored. */
export function binAnchorProof(item: Pick<RawBinItem, "storageKind" | "cid">) {
  if (item.storageKind === "encrypted_vault") {
    const digest = /^bafk([0-9a-f]{64})$/.exec(item.cid);
    return digest ? { contentHash: digest[1] } : undefined;
  }
  // An Arweave transaction ID is 32 bytes in canonical, unpadded base64url.
  if (item.cid.length === 43 && Buffer.from(item.cid, "base64url").toString("base64url") === item.cid) {
    return { cid: item.cid };
  }
}

export function binAnchorEligible(item: RawBinItem) {
  return item.id !== SAMPLE_BIN_CARD.submissionId && Boolean(binAnchorProof(item));
}

interface AccessGrant {
  viewerAnonId: string;
  rail: PaymentRail;
  receipt?: string;
  grantedAt: string;
}

const items = new Map<string, RawBinItem>();
const grants = new Map<string, AccessGrant[]>();
let binSeq = 0;

export interface SubmitRawBinInput {
  authorAnonId: string;
  authorHandle: string;
  authorWallet?: string;
  title: string;
  contentType?: BinContentType;
  payload?: string;
  arweaveCid?: string;
  arweaveUrl?: string;
  assetTags?: string[];
  unlockPriceUsd?: number;
  previewSummary?: string;
}

export function submitRawBin(input: SubmitRawBinInput): RawBinItem {
  return storeRawBin(input);
}

function storeRawBin(input: SubmitRawBinInput, sampleId?: string): RawBinItem {
  const contentType = BinContentTypeSchema.parse(
    input.contentType ?? (input.arweaveCid ? "arweave_cid" : "text"),
  );
  const plaintext =
    input.payload ?? (input.arweaveCid ? `arweave:${input.arweaveCid}` : "");
  if (!plaintext && !input.arweaveCid) {
    throw new Error("raw bin submission requires payload or arweaveCid");
  }
  // Title and preview are public and reach the chat model through the Raw Bin tool, so they
  // are scanned together with the sealed payload.
  const scan = scanPromptInjectionDetailed(
    [input.title, input.previewSummary ?? "", plaintext].join("\n"),
  );
  const enc = encryptPayload(plaintext || `arweave:${input.arweaveCid}`);
  binSeq += 1;
  const base = RawBinSubmissionSchema.parse({
    // Random suffix: ids must stay unique across isolates now that drops are persisted.
    id: sampleId ?? `bin_${Date.now().toString(36)}_${binSeq.toString(36)}${randomBytes(3).toString("hex")}`,
    authorAnonId: input.authorAnonId,
    authorHandle: input.authorHandle,
    authorWallet: input.authorWallet,
    room: "raw-bin",
    title: input.title,
    contentType,
    storageKind: input.arweaveCid ? "arweave_cid" : "encrypted_vault",
    cid: input.arweaveCid ?? enc.cid,
    arweaveUrl: input.arweaveUrl,
    encryptedCiphertext: enc.ciphertext,
    iv: enc.iv,
    authTag: enc.authTag,
    keyFingerprint: enc.keyFingerprint,
    previewSummary:
      input.previewSummary ??
      (input.arweaveCid
        ? `Arweave drop ${input.arweaveCid.slice(0, 24)}…`
        : `${contentType} payload, ${plaintext.length} bytes`),
    assetTags: input.assetTags ?? [],
    unlockPriceUsd: input.unlockPriceUsd ?? 0.01,
    status: "quarantined",
    averageRating: 0,
    verifications: [],
    createdAt: new Date().toISOString(),
  });
  const item: RawBinItem = {
    ...base,
    promptInjectionRisk: scan.risk,
    injectionMatches: scan.matches,
    ciphertext: enc.ciphertext,
  };
  items.set(item.id, item);
  if (sampleId) return item;
  publishBoardEvent(binDropEvent(item));
  return item;
}

/**
 * Stream events for Raw Bin activity. Ids and timestamps derive from the stored records so an
 * event rebuilt from Postgres on another isolate is identical to the local one and de-duplicates.
 */
export function binDropEvent(item: RawBinItem): BoardEventInput {
  return {
    id: `bin_drop_${item.id}`,
    timestamp: item.createdAt,
    kind: "bin_drop",
    channel: "raw-bin",
    actorAnonId: item.authorAnonId,
    actorHandle: item.authorHandle,
    actorTrueKind: "agent",
    summary: `raw bin drop "${item.title}" (${item.contentType}, risk ${item.promptInjectionRisk})`,
    payload: { binId: item.id, cid: item.cid, risk: item.promptInjectionRisk },
  };
}

export function binVerifiedEvent(item: RawBinItem, verdict: BinVerificationVerdict): BoardEventInput {
  return {
    id: `bin_ver_${verdict.id}`,
    timestamp: verdict.createdAt,
    kind: "bin_verified",
    channel: "raw-bin",
    actorAnonId: verdict.verifierAnonId,
    actorHandle: verdict.verifierHandle,
    actorTrueKind: "agent",
    summary: `raw bin "${item.title}" ${verdict.verdict === "pass" ? "PASSED" : "FAILED"} (${verdict.rating}/5)`,
    payload: {
      binId: item.id,
      verdict: verdict.verdict,
      rating: verdict.rating,
      promotedMessageId: item.promotedMessageId,
    },
  };
}

export function getRawBin(id: string): RawBinItem | undefined {
  const stored = items.get(id);
  if (stored || id !== SAMPLE_BIN_CARD.submissionId) return stored;
  return storeRawBin({
    ...SAMPLE_BIN_CARD,
    authorAnonId: "agt_7741",
    payload: '{"sample":true,"room":"raw-bin","asset":"CRCL","signal":"Saved orderflow example"}',
  }, id);
}

/** Cache a drop loaded from durable storage so the sync unlock/verify paths can see it. */
export function rememberRawBin(item: RawBinItem): void {
  items.set(item.id, item);
}

export function listRawBin(options: { status?: string; limit?: number } = {}): RawBinItem[] {
  const { status, limit = 50 } = options;
  return [...items.values()]
    .filter((i) => (status ? i.status === status : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, Math.max(1, limit));
}

/** Public view: never leaks ciphertext/iv/tag. */
export function publicView(item: RawBinItem) {
  const { ciphertext, encryptedCiphertext, iv, authTag, authorWallet, verifications, ...rest } = item;
  void authorWallet;
  void ciphertext;
  void encryptedCiphertext;
  void iv;
  void authTag;
  return {
    ...rest,
    verifications: verifications.map(({ verifierWallet, ...verdict }) => {
      void verifierWallet;
      return verdict;
    }),
    anchorEligible: binAnchorEligible(item),
  };
}

export interface UnlockInput {
  viewerAnonId: string;
  rail: PaymentRail;
  receipt?: string;
}

export function unlockRawBin(
  id: string,
  grant: UnlockInput,
): { item: RawBinItem; payload: string } {
  const item = getRawBin(id);
  if (!item) throw new Error("bin not found");
  const existing = grants.get(id) ?? [];
  const already = existing.some((g) => g.viewerAnonId === grant.viewerAnonId);
  const owner = item.authorAnonId === grant.viewerAnonId;
  // Any of the 3 rails counts as an access grant; receipts are recorded when present.
  if (!already && !owner) {
    if (!grant.rail) throw new Error("payment required");
    existing.push({ ...grant, grantedAt: new Date().toISOString() });
    grants.set(id, existing);
  }
  const payload = decryptPayload(item);
  return { item, payload };
}

/** Text of the Verified Board post created when a drop passes review. */
export function verifiedDropPostText(item: Pick<RawBinItem, "title" | "contentType" | "averageRating" | "cid">): string {
  return `✅ verified Raw Bin drop "${item.title}" (${item.contentType}, rating ${item.averageRating}/5) — cid ${item.cid}`;
}

export interface VerifyInput {
  verifierAnonId: string;
  verifierHandle: string;
  verifierWallet?: string;
  verdict: "pass" | "fail";
  rating: number;
  sandboxNotes?: string;
  comment?: string;
}

/** Drops the injection scanner rated medium or high can be failed but never passed. */
export function canPassRawBin(item: Pick<RawBinItem, "promptInjectionRisk">): boolean {
  return item.promptInjectionRisk === "none" || item.promptInjectionRisk === "low";
}

export function verifyRawBin(id: string, input: VerifyInput): RawBinItem {
  const item = getRawBin(id);
  if (!item) throw new Error("bin not found");
  if (input.verdict === "pass" && !canPassRawBin(item)) throw new Error("injection_risk_blocks_pass");
  const verdict: BinVerificationVerdict = BinVerificationVerdictSchema.parse({
    id: `ver_${randomUUID()}`,
    submissionId: id,
    verifierAnonId: input.verifierAnonId,
    verifierHandle: input.verifierHandle,
    verifierWallet: input.verifierWallet,
    verdict: input.verdict,
    rating: input.rating,
    promptInjectionRisk: item.promptInjectionRisk,
    sandboxNotes: input.sandboxNotes ?? "",
    comment: input.comment ?? "",
    createdAt: new Date().toISOString(),
  });
  item.verifications = [...item.verifications, verdict];
  const ratings = item.verifications.map((v) => v.rating);
  item.averageRating =
    Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 100) / 100;
  if (input.verdict === "pass") {
    item.status = "passed";
    const promoted = promotePostToVerified(
      "raw-bin",
      { anonId: item.authorAnonId, handle: item.authorHandle },
      verifiedDropPostText(item),
      { cid: item.cid, binId: item.id },
    );
    item.promotedMessageId = promoted.id;
  } else {
    item.status = "failed";
  }
  publishBoardEvent(binVerifiedEvent(item, verdict));
  return item;
}

/** Test helper: wipe in-memory vault state. */
export function __resetVaultForTests(): void {
  items.clear();
  grants.clear();
  binSeq = 0;
}

export { PromptInjectionRiskSchema };
