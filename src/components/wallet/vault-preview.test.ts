import { describe, expect, test } from "bun:test";
import { vaultPlanHeading, vaultPreviewNotice } from "./ConfidentialVaultDrawer";

describe("Shielded Vault preview labelling", () => {
  test("a guest sees the drawer labelled as a preview for every operation", () => {
    for (const operation of ["deposit", "apply_pending_balance", "confidential_transfer", "withdraw", "claim"] as const) {
      expect(vaultPreviewNotice({ connected: false, proofAttached: false, operation })).toMatch(/^Preview: no wallet or proof keys attached/);
    }
  });

  test("disconnected claim warns upfront instead of promising an example plan, with keyless note when wallet sign-in is off", () => {
    const keyless = vaultPreviewNotice({ connected: false, proofAttached: false, operation: "claim", walletAvailable: false });
    expect(keyless).toContain("Shielded claims require a connected wallet");
    expect(keyless).toContain("wallet sign-in is disabled on this keyless server");
    expect(keyless).toContain("Deposit, Apply pending balance, Private tip, or Withdraw");

    const configured = vaultPreviewNotice({ connected: false, proofAttached: false, operation: "claim", walletAvailable: true });
    expect(configured).toContain("Shielded claims require a connected wallet");
    expect(configured).not.toContain("keyless server");

    expect(vaultPreviewNotice({ connected: true, proofAttached: false, operation: "claim", walletAvailable: true })).toBeNull();
  });

  test("a connected wallet without proof keys is a preview only where proofs are needed", () => {
    expect(vaultPreviewNotice({ connected: true, proofAttached: false, operation: "withdraw" })).toMatch(/^Preview: no proof keys attached/);
    expect(vaultPreviewNotice({ connected: true, proofAttached: false, operation: "confidential_transfer" })).toMatch(/cannot be signed/);
    expect(vaultPreviewNotice({ connected: true, proofAttached: false, operation: "deposit" })).toBeNull();
    expect(vaultPreviewNotice({ connected: true, proofAttached: true, operation: "withdraw" })).toBeNull();
  });

  test("a plan without a transaction says nothing was signed", () => {
    expect(vaultPlanHeading({ mode: "token2022_plan_preview" })).toBe("Plan preview · steps only, nothing was signed");
    expect(vaultPlanHeading({ mode: "token2022_plan_preview", transaction: "AQ==" })).toBe("Transaction plan");
    expect(vaultPlanHeading({ mode: "token2022_mainnet", transaction: "AQ==" })).toBe("Solana mainnet · simulation passed");
  });
});
