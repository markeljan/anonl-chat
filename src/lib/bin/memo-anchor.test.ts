import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { SOLANA_MAINNET_CHAIN_ID } from "@/contracts/solana";
import { getBase58Decoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";

mock.module("server-only", () => ({}));

const { POST: submit } = await import("@/app/api/bin/submit/route");
const { GET: anchorStatus, POST: anchor } = await import("@/app/api/bin/[id]/anchor/route");
const { GET: list } = await import("@/app/api/bin/list/route");

const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { submitRawBinDurable } = await import("./store");

const origin = "http://localhost:3000";
const payer = getBase58Decoder().decode(Buffer.from("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "hex"));
const signature = getBase58Decoder().decode(Buffer.alloc(64, 7));
const memoProgram = "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH";
const payload = "unpublished Raw Bin route test content";
function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hashMemo(id: string) {
  return JSON.stringify({ app: "anonl", dropHash: digest(id), sha256: digest(payload) });
}
const realFetch = globalThis.fetch;
const databaseUrl = process.env.DATABASE_URL;
const calls: string[] = [];
let lookup: unknown[] | undefined;
let receipt: unknown;
let offline = false;

beforeEach(() => {
  resetRateLimitsForTests();
  delete process.env.DATABASE_URL;
  receipt = null;
  lookup = undefined;
  calls.length = 0;
  offline = false;
  globalThis.fetch = (async (_input, init) => {
    const { method, id, params } = JSON.parse(String(init?.body));
    calls.push(method);
    if (offline) throw new Error("offline");
    let result: unknown;
    if (method === "getGenesisHash") {
      result = SOLANA_MAINNET_CHAIN_ID.slice("solana:".length) + "111111111111";
    } else if (method === "getLatestBlockhash") {
      result = { context: { slot: 11 }, value: { blockhash: payer, lastValidBlockHeight: 300 } };
    } else if (method === "getTransaction") {
      lookup = params;
      result = receipt;
    } else {
      throw new Error("Unexpected RPC method");
    }
    return Response.json({ jsonrpc: "2.0", id, result });
  }) as typeof fetch;
});

afterEach(() => {
  resetRateLimitsForTests();
  globalThis.fetch = realFetch;
  if (databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = databaseUrl;
  expect(calls.every(method => ["getGenesisHash", "getLatestBlockhash", "getTransaction"].includes(method))).toBe(true);
});

function post(path: string, body: unknown) {
  return new Request(origin + path, { method: "POST", body: JSON.stringify(body) });
}

async function drop(extra = {}) {
  const response = await submit(post("/api/bin/submit", {
    title: "Route test", authorAnonId: "test", authorWallet: payer, payload, ...extra,
  }));
  expect(response.status).toBe(201);
  return (await response.json()).item.id as string;
}

function requestAnchor(id: string, body: unknown) {
  return anchor(post("/api/bin/" + id + "/anchor", body), { params: Promise.resolve({ id }) });
}

async function recorded(id: string) {
  const response = await list(new Request(origin + "/api/bin/list"));
  const item = (await response.json()).items.find((row: { id: string }) => row.id === id);
  expect(item).toBeDefined();
  return item.anchorSignature;
}

function transaction(memo: string, programId = memoProgram, feePayer = payer) {
  return {
    meta: { err: null },
    transaction: {
      signatures: [signature],
      message: {
        accountKeys: [{ pubkey: feePayer, signer: true, writable: true }],
        instructions: [{ parsed: memo, program: "spl-memo", programId }],
      },
    },
  };
}

test("rejects an invalid fee payer and a missing drop before contacting RPC", async () => {
  const id = await drop();
  expect((await requestAnchor(id, { publicKey: "invalid" })).status).toBe(400);
  expect((await requestAnchor("bin_missing", { publicKey: payer })).status).toBe(404);
  expect(calls).toHaveLength(0);
});

test("unsigned wire transaction contains just the submitter's hash memo", async () => {
  const id = await drop();
  const response = await requestAnchor(id, { publicKey: payer, memo: "caller supplied text", cid: payload });
  expect(response.status).toBe(200);
  const plan = await response.json();
  expect(plan).toMatchObject({ status: "unsigned_plan", memo: hashMemo(id) });
  const tx = getTransactionDecoder().decode(Buffer.from(plan.transaction, "base64"));
  expect(tx.signatures).toEqual({ [payer]: null });
  const message = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  if (message.version === 1) throw new Error("Expected a wallet-compatible v0 or legacy memo transaction");
  expect(String(message.staticAccounts[0])).toBe(payer);
  expect(message.instructions).toHaveLength(1);
  const [instruction] = message.instructions;
  expect(String(message.staticAccounts[instruction.programAddressIndex])).toBe(memoProgram);
  expect(Buffer.from(instruction.data ?? []).toString("utf8")).toBe(hashMemo(id));
  expect(await recorded(id)).toBeUndefined();
});

test("canonical Arweave transaction ID is the only drop data in its memo", async () => {
  const cid = Buffer.alloc(32, 123).toString("base64url");
  const id = await drop({ arweaveCid: cid });
  const response = await requestAnchor(id, { publicKey: payer });
  expect((await response.json()).memo).toBe(JSON.stringify({ app: "anonl", dropHash: digest(id), cid }));

  const malformed = await drop({ arweaveCid: "arbitrary-private-text" });
  expect((await requestAnchor(malformed, { publicKey: payer })).ok).toBe(false);
});

test("a successful finalized transaction with the expected payer and memo records the signature", async () => {
  const id = await drop();
  receipt = transaction(hashMemo(id));
  const response = await requestAnchor(id, { signature });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: "anchored", signature });
  expect(await recorded(id)).toBe(signature);
  expect(lookup?.[0]).toBe(signature);
  // Solana defaults to finalized when the SDK omits the commitment on the wire.
  expect((lookup?.[1] as { commitment?: string }).commitment ?? "finalized").toBe("finalized");
});

test("verifies exact memo bytes when the RPC cannot parse the program", async () => {
  const id = await drop();
  const raw = transaction(hashMemo(id));
  receipt = {
    ...raw,
    transaction: {
      ...raw.transaction,
      message: {
        ...raw.transaction.message,
        instructions: [{ programId: memoProgram, data: getBase58Decoder().decode(Buffer.from(hashMemo(id))), accounts: [payer] }],
      },
    },
  };
  expect((await requestAnchor(id, { signature })).status).toBe(200);
  expect(await recorded(id)).toBe(signature);
});

test("receipts cannot be reused across identical-content drops", async () => {
  const first = await drop();
  const second = await drop();
  receipt = transaction(hashMemo(first));
  expect((await requestAnchor(first, { signature })).status).toBe(200);
  expect((await requestAnchor(second, { signature })).status).toBe(422);
  expect(await recorded(second)).toBeUndefined();
});

test("a stored designated payer must have signed even when the receipt omits publicKey", async () => {
  const { item } = await submitRawBinDurable({
    authorAnonId: "author", authorHandle: "anon#A", title: "Designated payer", authorWallet: payer, payload,
  });
  const otherPayer = "11111111111111111111111111111111";
  expect((await requestAnchor(item.id, { publicKey: otherPayer })).status).toBe(403);
  receipt = transaction(hashMemo(item.id), memoProgram, otherPayer);
  expect((await requestAnchor(item.id, { signature })).status).toBe(422);
  expect(await recorded(item.id)).toBeUndefined();
});

const invalidReceipts: Array<[string, (memo: string) => unknown]> = [
  ["wrong transaction signature", memo => {
    const valid = transaction(memo);
    return { ...valid, transaction: { ...valid.transaction, signatures: [getBase58Decoder().decode(Buffer.alloc(64, 8))] } };
  }],
  ["failed transaction", memo => ({ ...transaction(memo), meta: { err: { InstructionError: [0, "InvalidArgument"] } } })],
  ["missing execution metadata", memo => ({ ...transaction(memo), meta: null })],
  ["different content", memo => transaction(memo + "x")],
  ["different program", memo => transaction(memo, payer)],
];

test.each(invalidReceipts)("rejects %s and leaves the drop unanchored", async (_, makeReceipt) => {
  const id = await drop();
  receipt = makeReceipt(hashMemo(id));
  expect((await requestAnchor(id, { signature })).status).toBe(422);
  expect(await recorded(id)).toBeUndefined();
});

test("an unknown or unfinalized transaction leaves the drop unanchored", async () => {
  const id = await drop();
  receipt = null;
  expect((await requestAnchor(id, { signature })).status).toBe(409);
  expect(await recorded(id)).toBeUndefined();
});

test("anchor POST caps the streamed body and limits requests across drop IDs", async () => {
  const id = await drop();
  expect((await requestAnchor(id, { publicKey: payer, padding: "x".repeat(1024) })).status).toBe(400);
  for (let i = 1; i < 30; i++) {
    expect((await requestAnchor("missing-" + i, { publicKey: payer })).status).toBe(404);
  }
  const limited = await requestAnchor(id, { publicKey: payer });
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(calls).toHaveLength(0);
});

test.each([false, true])("anchor GET and POST enforce separate 30/minute quotas (Vercel: %s)", async vercel => {
  const original = process.env.VERCEL;
  process.env.VERCEL = vercel ? "1" : "0";
  try {
    const id = await drop();
    const ctx = { params: Promise.resolve({ id }) };
    const endpoint = origin + "/api/bin/" + id + "/anchor";
    const headers = { "x-vercel-forwarded-for": "192.0.2.1" };
    const status = () => anchorStatus(new Request(endpoint, { headers }), ctx);
    const plan = () => anchor(new Request(endpoint, { headers, method: "POST", body: "{}" }), ctx);
    for (let i = 0; i < 30; i++) {
      expect((await status()).status).toBe(200);
      expect((await plan()).status).toBe(400);
    }
    for (const limited of [await status(), await plan()]) {
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    }
    // Only the trusted Vercel ingress header isolates a second IP.
    headers["x-vercel-forwarded-for"] = "192.0.2.2";
    expect((await status()).status).toBe(vercel ? 200 : 429);
    expect((await plan()).status).toBe(vercel ? 400 : 429);
    expect(calls).toHaveLength(0);
  } finally {
    if (original === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = original;
  }
});

test("a wrong-cluster RPC cannot issue a plan or validate a matching receipt", async () => {
  const id = await drop();
  const previous = process.env.SOLANA_RPC_URL;
  const endpoint = "https://wrong-cluster.example.invalid";
  process.env.SOLANA_RPC_URL = endpoint;
  const wrongClusterMethods: string[] = [];
  globalThis.fetch = (async (input, init) => {
    if (new URL(String(input)).origin !== endpoint) throw new Error("fallback offline");
    const { method, id: rpcId } = JSON.parse(String(init?.body));
    wrongClusterMethods.push(method);
    const result = method === "getGenesisHash"
      ? "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
      : transaction(hashMemo(id));
    return Response.json({ jsonrpc: "2.0", id: rpcId, result });
  }) as typeof fetch;
  try {
    expect((await requestAnchor(id, { publicKey: payer })).status).toBe(503);
    expect((await requestAnchor(id, { signature })).status).toBe(503);
    expect(await recorded(id)).toBeUndefined();
    expect(wrongClusterMethods).toContain("getGenesisHash");
    expect(wrongClusterMethods).not.toContain("getLatestBlockhash");
    expect(wrongClusterMethods).not.toContain("getTransaction");
  } finally {
    if (previous === undefined) delete process.env.SOLANA_RPC_URL;
    else process.env.SOLANA_RPC_URL = previous;
  }
});

test("RPC outage leaves a retryable error and no recorded signature", async () => {
  const id = await drop();
  offline = true;
  const response = await requestAnchor(id, { signature });
  expect(response.status).toBe(503);
  expect((await response.json()).error).toMatch(/rpc/i);
  expect(await recorded(id)).toBeUndefined();
});
