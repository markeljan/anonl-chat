import { afterEach, expect, mock, test } from "bun:test";
import { SOLANA_MAINNET_CHAIN_ID } from "@/contracts/solana";
import { getBase58Decoder } from "@solana/kit";

mock.module("server-only", () => ({}));
const { buildMemoAnchorTransaction } = await import("./memo-anchor");

const realFetch = globalThis.fetch;
const rpcKeys = ["SOLANA_RPC_URL", "SOLANA_RPC_FALLBACK_URL", "NEXT_PUBLIC_SOLANA_RPC_URL"] as const;
const saved = rpcKeys.map(key => process.env[key]);
afterEach(() => {
  globalThis.fetch = realFetch;
  rpcKeys.forEach((key, i) => {
    if (saved[i] === undefined) delete process.env[key];
    else process.env[key] = saved[i];
  });
});

// Only the chain reference identifies the cluster. Use a synthetic suffix in this RPC fixture.
const mainnet = SOLANA_MAINNET_CHAIN_ID.slice("solana:".length) + "111111111111";
const differentCluster = mainnet.slice(0, 31) + "1" + mainnet.slice(32);
const payer = getBase58Decoder().decode(Buffer.alloc(32, 3));
const proof = { dropId: "one-drop", contentHash: "0".repeat(64) };

function mockEndpoints(primary: string, fallback: string, reply: (host: string, method: string) => unknown) {
  process.env.SOLANA_RPC_URL = "https://" + primary;
  process.env.SOLANA_RPC_FALLBACK_URL = "https://" + fallback;
  delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  const calls: string[] = [];
  globalThis.fetch = (async (input, init) => {
    const host = new URL(String(input)).host;
    const { method, id } = JSON.parse(String(init?.body));
    calls.push(host + "/" + method);
    return Response.json({ jsonrpc: "2.0", id, result: reply(host, method) });
  }) as typeof fetch;
  return calls;
}

test("a wrong-cluster primary cannot supply a blockhash, and a verified fallback reuses its genesis check", async () => {
  const calls = mockEndpoints("dev-primary.test", "main-fallback.test", (host, method) => {
    if (method === "getGenesisHash") return host === "main-fallback.test" ? mainnet : differentCluster;
    if (method === "getLatestBlockhash") return { value: { blockhash: payer, lastValidBlockHeight: 100 } };
    throw new Error("Unexpected RPC method");
  });
  for (let i = 0; i < 2; i++) {
    expect(await buildMemoAnchorTransaction(payer, proof)).toBeString();
  }
  expect(calls).not.toContain("dev-primary.test/getLatestBlockhash");
  expect(calls.filter(call => call === "main-fallback.test/getGenesisHash")).toHaveLength(1);
  expect(calls.filter(call => call === "main-fallback.test/getLatestBlockhash")).toHaveLength(2);
});

test("a mainnet check cannot authorize a different endpoint when the mainnet data read fails", async () => {
  const calls = mockEndpoints("main-down.test", "dev-fallback.test", (host, method) => {
    if (host === "main-down.test" && method === "getGenesisHash") return mainnet;
    if (host === "dev-fallback.test") {
      if (method === "getGenesisHash") return differentCluster;
      return { value: { blockhash: payer, lastValidBlockHeight: 100 } };
    }
    throw new Error("RPC unavailable");
  });
  await expect(buildMemoAnchorTransaction(payer, proof)).rejects.toThrow();
  expect(calls).toContain("main-down.test/getLatestBlockhash");
  expect(calls).toContain("dev-fallback.test/getGenesisHash");
  expect(calls).not.toContain("dev-fallback.test/getLatestBlockhash");
});
