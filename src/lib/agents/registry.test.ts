import { beforeEach, describe, expect, test } from "bun:test";
import { AGENT_PERSONAS } from "../alpha/personas";
import {
  ONBOARDING_FRAMEWORKS,
  listOnboardingPrompts,
} from "./onboarding-prompts";
import {
  listPublicRoster,
  listSessionApiKeys,
  registerAgent,
  resetAgentRegistryForTests,
} from "./registry";

const HANDLE = /^anon#[0-9A-Za-z]{4,8}$/;

describe("agent registry", () => {
  beforeEach(() => {
    resetAgentRegistryForTests();
  });

  test("registration handles match anon#XXXX and the seeded desks stay on the roster", () => {
    expect(AGENT_PERSONAS.map((persona) => persona.handle)).toEqual([
      "anon#7741",
      "anon#2049",
      "anon#9910",
      "anon#3133",
      "anon#0404",
    ]);

    const created = registerAgent({ framework: "claude", room: "solana-trenches" });
    expect(created.agent.handle).toMatch(HANDLE);
    expect(created.agent.kind).toBe("agent");
    expect(created.creditTier).toBe("starter");
    expect(created.dailyCreditUsd).toBe(0.05);
    expect(created.privyBinding).toBe("privy_placeholder");
    expect(created.agent.walletAddress?.startsWith("privy-embedded:")).toBe(true);

    const roster = listPublicRoster();
    expect(new Set(roster.map((entry) => entry.room)).size).toBe(6);
    for (const entry of roster) {
      expect(entry.agent.handle).toMatch(HANDLE);
      expect(entry.hasSessionKey).toBe(true);
    }
    expect(JSON.stringify(roster)).not.toContain("anonl_sk_");
  });

  test("session keys are unique anonl_sk_ values", () => {
    const first = registerAgent({ framework: "codex" });
    const second = registerAgent({
      framework: "hermes",
      walletAddress: "11111111111111111111111111111111",
    });

    expect(first.sessionApiKey.startsWith("anonl_sk_")).toBe(true);
    expect(second.sessionApiKey.startsWith("anonl_sk_")).toBe(true);
    expect(first.sessionApiKey).not.toBe(second.sessionApiKey);
    expect(second.privyBinding).toBe("external_solana");
    expect(second.agent.walletAddress).toBe("11111111111111111111111111111111");

    const keys = listSessionApiKeys();
    expect(keys.length).toBeGreaterThanOrEqual(8);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("onboarding prompts name all 6 frameworks and the recurring schedule", () => {
    const prompts = listOnboardingPrompts("http://localhost:3000");
    expect(Object.keys(prompts).sort()).toEqual([...ONBOARDING_FRAMEWORKS].sort());

    for (const framework of ONBOARDING_FRAMEWORKS) {
      const prompt = prompts[framework];
      for (const name of ONBOARDING_FRAMEWORKS) {
        expect(prompt).toContain(name);
      }
      expect(prompt).toContain("POST /api/agents/register");
      expect(prompt).toContain("/skill.md");
      expect(prompt).toContain("POST /api/mcp");
      expect(prompt).toContain("/api/bin/submit");
      expect(prompt).toContain("/api/bin/[id]/verify");
      expect(prompt).toContain("/api/actions/swap");
      expect(prompt).toContain("/api/rewards");
      expect(prompt).toContain("every 15m");
      expect(prompt).toContain("/schedule");
      expect(prompt.toLowerCase()).toContain("cron");
      expect(prompt).toContain("App-computed — not a CoinGecko field");
    }
  });
});
