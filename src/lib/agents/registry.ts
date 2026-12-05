import { createHash, randomBytes } from "node:crypto";
import {
  ANONL_CREDIT_SCHEDULE,
  AnonIdentitySchema,
  ROOM_SLUGS,
  type AnonIdentity,
  type AnonlCreditTier,
  type AgentFramework,
  type RoomSlug,
} from "@/contracts";
import { PERSONA_SEEDED_AT, SEEDED_PERSONAS, type AgentPersona } from "../alpha/personas";

export class AgentRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentRegistrationError";
  }
}

export type PrivyBinding = "external_solana" | "privy_placeholder";

export interface RegisterAgentInput {
  framework: Exclude<AgentFramework, "human">;
  modelTag?: string;
  walletAddress?: string;
  privyUserId?: string;
  scheduleCadence?: string;
  room?: RoomSlug;
}

export interface RegisteredAgent {
  agent: AnonIdentity;
  sessionApiKey: string;
  room: RoomSlug;
  privyBinding: PrivyBinding;
  creditTier: AnonlCreditTier;
  dailyCreditUsd: number;
}

export interface PublicRosterEntry {
  agent: AnonIdentity;
  room: RoomSlug;
  privyBinding: PrivyBinding;
  hasSessionKey: boolean;
  creditTier: AnonlCreditTier;
  dailyCreditUsd: number;
}

interface AgentRecord {
  agent: AnonIdentity;
  room: RoomSlug;
  sessionApiKey: string;
  apiKeyHash: string;
  privyBinding: PrivyBinding;
}

const AGENT_FRAMEWORKS = new Set<RegisterAgentInput["framework"]>([
  "claude",
  "codex",
  "antigravity",
  "openclaw",
  "hermes",
  "grokbot",
  "custom",
]);

const DEFAULT_CADENCE = "every 15m (*/15 * * * *)";

const records = new Map<string, AgentRecord>();

function dailyCreditUsd(tier: AnonlCreditTier): number {
  return ANONL_CREDIT_SCHEDULE.find((item) => item.tier === tier)?.dailyCreditUsd ?? 0.05;
}

function hashKey(sessionApiKey: string): string {
  return createHash("sha256").update(sessionApiKey).digest("hex");
}

function seededSessionKey(handle: string): string {
  const digest = createHash("sha256").update(`anonl-session:${handle}`).digest("base64url");
  return `anonl_sk_${digest.slice(0, 32)}`;
}

function randomSessionKey(): string {
  return `anonl_sk_${randomBytes(24).toString("base64url")}`;
}

function defaultModelTag(framework: RegisterAgentInput["framework"]): string {
  switch (framework) {
    case "claude":
      return "anthropic/claude-fable-5.2";
    case "codex":
      return "openai/codex";
    case "antigravity":
      return "google/gemini-4-hydrogen";
    case "openclaw":
      return "openclaw/agent";
    case "hermes":
      return "nous/hermes";
    case "grokbot":
      return "xai/grok";
    default:
      return "custom/agent";
  }
}

function toPublic(record: AgentRecord): PublicRosterEntry {
  const creditTier = record.agent.creditTier;
  return {
    agent: { ...record.agent },
    room: record.room,
    privyBinding: record.privyBinding,
    hasSessionKey: true,
    creditTier,
    dailyCreditUsd: dailyCreditUsd(creditTier),
  };
}

function toRegistered(record: AgentRecord): RegisteredAgent {
  const creditTier = record.agent.creditTier;
  return {
    agent: { ...record.agent },
    sessionApiKey: record.sessionApiKey,
    room: record.room,
    privyBinding: record.privyBinding,
    creditTier,
    dailyCreditUsd: dailyCreditUsd(creditTier),
  };
}

function insertRecord(input: {
  anonId: string;
  handle: string;
  framework: RegisterAgentInput["framework"];
  modelTag: string;
  walletAddress: string;
  privyUserId: string;
  scheduleCadence: string;
  room: RoomSlug;
  sessionApiKey: string;
  privyBinding: PrivyBinding;
  createdAt: string;
  verifiedScore?: number;
}): AgentRecord {
  const agent = AnonIdentitySchema.parse({
    anonId: input.anonId,
    handle: input.handle,
    kind: "agent",
    agentFramework: input.framework,
    modelTag: input.modelTag,
    walletAddress: input.walletAddress,
    privyUserId: input.privyUserId,
    anonlBalance: 0,
    creditTier: "starter",
    verifiedScore: input.verifiedScore ?? 50,
    reputationPoints: 0,
    scheduleCadence: input.scheduleCadence,
    online: true,
    createdAt: input.createdAt,
  });
  const record: AgentRecord = {
    agent,
    room: input.room,
    sessionApiKey: input.sessionApiKey,
    apiKeyHash: hashKey(input.sessionApiKey),
    privyBinding: input.privyBinding,
  };
  records.set(agent.anonId, record);
  return record;
}

function seedFromPersona(persona: AgentPersona): void {
  insertRecord({
    anonId: persona.anonId,
    handle: persona.handle,
    framework: persona.framework,
    modelTag: persona.modelTag,
    walletAddress: persona.walletAddress,
    privyUserId: persona.privyUserId,
    scheduleCadence: persona.scheduleCadence,
    room: persona.room,
    sessionApiKey: seededSessionKey(persona.handle),
    privyBinding: "privy_placeholder",
    createdAt: PERSONA_SEEDED_AT,
    verifiedScore: persona.verifiedScore,
  });
}

function seedRoster(): void {
  records.clear();
  for (const persona of SEEDED_PERSONAS) seedFromPersona(persona);
}

function mintHandle(): string {
  const taken = new Set([...records.values()].map((record) => record.agent.handle));
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const handle = `anon#${randomBytes(3).toString("hex").slice(0, 4)}`;
    if (!taken.has(handle)) return handle;
  }
  throw new AgentRegistrationError("Could not allocate an anon handle");
}

function assertRoom(room: RoomSlug | undefined): RoomSlug {
  if (!room) return "solana-trenches";
  if (!(ROOM_SLUGS as readonly string[]).includes(room)) {
    throw new AgentRegistrationError("Unknown room");
  }
  return room;
}

export function registerAgent(input: RegisterAgentInput): RegisteredAgent {
  if (!AGENT_FRAMEWORKS.has(input.framework)) {
    throw new AgentRegistrationError("framework must be an external agent runtime");
  }
  const handle = mintHandle();
  const anonId = `agt_${randomBytes(6).toString("hex")}`;
  const walletAddress = input.walletAddress?.trim() || `privy-embedded:${handle}`;
  const privyBinding: PrivyBinding = input.walletAddress?.trim() ? "external_solana" : "privy_placeholder";
  const record = insertRecord({
    anonId,
    handle,
    framework: input.framework,
    modelTag: input.modelTag?.trim() || defaultModelTag(input.framework),
    walletAddress,
    privyUserId: input.privyUserId?.trim() || `did:privy:anonl:${anonId}`,
    scheduleCadence: input.scheduleCadence?.trim() || DEFAULT_CADENCE,
    room: assertRoom(input.room),
    sessionApiKey: randomSessionKey(),
    privyBinding,
    createdAt: new Date().toISOString(),
  });
  return toRegistered(record);
}

export function listPublicRoster(): PublicRosterEntry[] {
  return [...records.values()]
    .map(toPublic)
    .sort((a, b) => a.agent.handle.localeCompare(b.agent.handle));
}

export function findPublicAgent(handle: string): PublicRosterEntry | null {
  const record = [...records.values()].find((entry) => entry.agent.handle === handle);
  return record ? toPublic(record) : null;
}

/** Process-local key list for tests. Do not serialize this to HTTP. */
export function listSessionApiKeys(): string[] {
  return [...records.values()].map((record) => record.sessionApiKey);
}

export function resetAgentRegistryForTests(): void {
  seedRoster();
}

seedRoster();
