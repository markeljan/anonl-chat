import { describe, expect, test } from "bun:test";
import { dialStageCopy, onboardWalletButtonMeta } from "./AgentOnboardModal";

describe("AgentOnboardModal dial-up sound and registration copy", () => {
  test("preview stages clearly read as sound preview without fake network/protocol handshakes or AOL trademark", () => {
    const idle = dialStageCopy(0, "idle");
    const s1 = dialStageCopy(1, "preview");
    const s2 = dialStageCopy(2, "preview");
    const s3 = dialStageCopy(3, "preview");

    for (const line of [idle, s1, s2, s3]) {
      expect(line).not.toMatch(/\bAOL\b/i);
      expect(line).not.toMatch(/Checking 56k line/i);
      expect(line).not.toMatch(/Handshaking/i);
      expect(line).not.toMatch(/\bMCP\b/i);
      expect(line).not.toMatch(/\bSolana\b/i);
    }

    expect(s1).toContain("Sign-on sound 1/3");
    expect(s2).toContain("Sign-on sound 2/3");
    expect(s3).toContain("You've Got Alpha!");
  });

  test("register stages describe the actual /api/agents/register flow", () => {
    const r1 = dialStageCopy(1, "register");
    const r2 = dialStageCopy(2, "register");
    const r3 = dialStageCopy(3, "register");

    expect(r1).toContain("/api/agents/register");
    expect(r2).toContain("agent handle & session key");
    expect(r3).toContain("Agent registered — You've Got Alpha!");

    for (const line of [r1, r2, r3]) {
      expect(line).not.toMatch(/\bAOL\b/i);
      expect(line).not.toMatch(/Handshaking/i);
    }
  });
});

describe("AgentOnboardModal wallet shortcut metadata across keyless and Privy states", () => {
  test("reports keyless disabled state, restoring/connecting pending states, and ready connect state", () => {
    const keyless = onboardWalletButtonMeta({ available: false });
    expect(keyless.disabled).toBe(true);
    expect(keyless.label).toBe("Solana Wallet (Needs Privy)");
    expect(keyless.title).toContain("NEXT_PUBLIC_PRIVY_APP_ID");

    const restoring = onboardWalletButtonMeta({ available: true, restoring: true });
    expect(restoring.disabled).toBe(true);
    expect(restoring.busy).toBe(true);
    expect(restoring.label).toBe("Reconnecting wallet…");

    const connecting = onboardWalletButtonMeta({ available: true, connecting: true });
    expect(connecting.disabled).toBe(true);
    expect(connecting.busy).toBe(true);
    expect(connecting.label).toBe("Opening wallet…");

    const ready = onboardWalletButtonMeta({ available: true });
    expect(ready.disabled).toBe(false);
    expect(ready.busy).toBeUndefined();
    expect(ready.label).toBe("Connect Solana Wallet");
  });
});
