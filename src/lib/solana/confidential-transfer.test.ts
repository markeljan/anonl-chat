import { describe, expect, mock, test } from "bun:test";
import { address, createNoopSigner } from "@solana/kit";
import { getConfidentialDepositInstruction } from "@solana-program/token-2022";
mock.module("server-only", () => ({}));
const {
  buildConfidentialPlan, confidentialInputSchema, summarizeToken2022Instruction, transitionConfidentialBalance,
} = await import("./confidential-transfer");

const wallet = "11111111111111111111111111111111";
const mint = "So11111111111111111111111111111111111111112";

describe("Token-2022 Confidential Balances", () => {
  test("preserves public, pending and available balances across deposit, apply and withdrawal", () => {
    const initial = { public: 100n, pending: 0n, available: 0n };
    const deposited = transitionConfidentialBalance(initial, "deposit", 40n);
    expect(deposited).toEqual({ public: 60n, pending: 40n, available: 0n });
    expect(() => transitionConfidentialBalance(deposited, "withdraw", 1n)).toThrow();
    const applied = transitionConfidentialBalance(deposited, "apply_pending_balance");
    expect(applied).toEqual({ public: 60n, pending: 0n, available: 40n });
    expect(transitionConfidentialBalance(applied, "confidential_transfer", 5n)).toEqual({
      public: 60n, pending: 0n, available: 35n,
    });
    expect(transitionConfidentialBalance(applied, "withdraw", 40n)).toEqual(initial);
    expect(() => transitionConfidentialBalance(initial, "deposit", 101n)).toThrow();
  });

  test("labels each unsigned lifecycle preview and describes proof context handling", async () => {
    for (const operation of ["deposit", "apply_pending_balance", "confidential_transfer", "withdraw"]) {
      const result = await buildConfidentialPlan(confidentialInputSchema.parse({ wallet, operation }));
      expect(result).toMatchObject({ mode: "token2022_plan_preview", operation });
      expect(result.steps.length).toBeGreaterThan(1);
      expect("transaction" in result).toBe(false);
    }
  });

  test("identifies the wire discriminator and parses amounts as strings", () => {
    const ix = getConfidentialDepositInstruction({
      token: address(wallet), authority: createNoopSigner(address(wallet)), mint: address(mint), amount: 1_234n, decimals: 6,
    });
    expect(summarizeToken2022Instruction(ix)).toMatchObject({
      type: "ConfidentialDeposit", amountBaseUnits: "1234", decimals: 6,
    });
    expect(() => summarizeToken2022Instruction({ ...ix, programAddress: address(wallet) })).toThrow();
  });
});
