import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { createKeyPairSignerFromPrivateKeyBytes, getBase58Decoder } from "@solana/kit";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { walletProofMessage } from "@/lib/solana/wallet-message";

mock.module("server-only", () => ({}));
const { GET: board, POST } = await import("@/app/api/x402/board/route");
const { readPaymentGrant } = await import("@/lib/x402/payment-engine");

const overrides = ["ANONL_TOKEN_MINT", "X402_PAY_TO_SOLANA", "PROTOCOL_FEE_TREASURY_WALLET", "X402_PAY_TO", "NEXT_PUBLIC_APP_URL"] as const;
const saved = overrides.map((key) => process.env[key]);
beforeEach(() => overrides.forEach((key) => { delete process.env[key]; }));
afterEach(() => overrides.forEach((key, index) => {
  if (saved[index] === undefined) delete process.env[key];
  else process.env[key] = saved[index];
}));

test("x402 Board returns a protocol challenge and accepts signed credits exactly once", async () => {
  const origin = "https://anonl.test";
  const endpoint = origin + "/api/x402/board";
  const unpaid = await board(new Request(endpoint));
  expect(unpaid.status).toBe(402);
  expect(decodePaymentRequiredHeader(unpaid.headers.get("PAYMENT-REQUIRED")!)).toMatchObject({
    x402Version: 2, resource: { url: endpoint },
  });
  const { credits } = await unpaid.json();
  const signer = await createKeyPairSignerFromPrivateKeyBytes(crypto.getRandomValues(new Uint8Array(32)));
  const timestamp = String(Date.now());
  const nonce = crypto.randomUUID();
  const message = new TextEncoder().encode(walletProofMessage(origin, signer.address, credits.walletProofScope, timestamp, nonce));
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", signer.keyPair.privateKey, message));
  const headers = {
    "x-payment-rail": "anonl_credits", "x-wallet-address": signer.address, "x-wallet-nonce": nonce,
    "x-wallet-timestamp": timestamp, "x-wallet-signature": getBase58Decoder().decode(signature),
  };
  const first = await POST(new Request(endpoint, { method: "POST", headers }));
  const retry = await POST(new Request(endpoint, { method: "POST", headers }));
  const fake = await POST(new Request(endpoint, { method: "POST", headers: { ...headers, "x-wallet-nonce": crypto.randomUUID() } }));
  expect(first.status).toBe(200);
  expect(retry.status).toBe(200);
  expect(fake.status).toBe(402);
  const { grant } = await first.json();
  expect(grant).toMatchObject({ rail: "anonl_credits", remainingCreditUsd: 0.04 });
  expect(Date.parse(grant.expiresAt)).toBeGreaterThanOrEqual(Number(timestamp) + 86_400_000);
  expect(Date.parse(grant.expiresAt)).toBeLessThanOrEqual(Date.now() + 86_400_000);
  expect(first.headers.get("set-cookie")).toContain("Expires=" + new Date(grant.expiresAt).toUTCString());
  expect((await retry.json()).grant).toEqual(grant);
  expect(await readPaymentGrant(grant.grantId, "board")).toMatchObject({ viewerId: signer.address, unlocked: true });
  expect(await readPaymentGrant(grant.grantId, "unlock:raw-1")).toBeUndefined();
});
