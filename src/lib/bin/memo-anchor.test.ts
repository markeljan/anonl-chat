import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { getBase58Decoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";

mock.module("server-only", () => ({}));

const { POST: submit } = await import("@/app/api/bin/submit/route");
const { POST: anchor } = await import("@/app/api/bin/[id]/anchor/route");
const { GET: list } = await import("@/app/api/bin/list/route");

const origin = "http://localhost:3000";
const payer = getBase58Decoder().decode(Buffer.from("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "hex"));
const signature = getBase58Decoder().decode(Buffer.alloc(64, 7));
const memoProgram = "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH";
const payload = "unpublished Raw Bin route test content";
const hashMemo = JSON.stringify({ app: "anonl", sha256: createHash("sha256").update(payload).digest("hex") });
const realFetch = globalThis.fetch;
const databaseUrl = process.env.DATABASE_URL;
const calls: string[] = [];
let lookup: unknown[] | undefined;
let receipt: unknown;
let offline = false;

beforeEach(() => {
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
    if (method === "getLatestBlockhash") {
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
  globalThis.fetch = realFetch;
  if (databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = databaseUrl;
  expect(calls.every(method => ["getLatestBlockhash", "getTransaction"].includes(method))).toBe(true);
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

function transaction(memo = hashMemo, programId = memoProgram, feePayer = payer) {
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
  expect(plan).toMatchObject({ status: "unsigned_plan", memo: hashMemo });
  const tx = getTransactionDecoder().decode(Buffer.from(plan.transaction, "base64"));
  expect(tx.signatures).toEqual({ [payer]: null });
  const message = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  if (message.version === 1) throw new Error("Expected a wallet-compatible v0 or legacy memo transaction");
  expect(String(message.staticAccounts[0])).toBe(payer);
  expect(message.instructions).toHaveLength(1);
  const [instruction] = message.instructions;
  expect(String(message.staticAccounts[instruction.programAddressIndex])).toBe(memoProgram);
  expect(Buffer.from(instruction.data ?? []).toString("utf8")).toBe(hashMemo);
  expect(await recorded(id)).toBeUndefined();
});

test("canonical Arweave transaction ID is the only drop data in its memo", async () => {
  const cid = Buffer.alloc(32, 123).toString("base64url");
  const id = await drop({ arweaveCid: cid });
  const response = await requestAnchor(id, { publicKey: payer });
  expect((await response.json()).memo).toBe(JSON.stringify({ app: "anonl", cid }));

  const malformed = await drop({ arweaveCid: "arbitrary-private-text" });
  expect((await requestAnchor(malformed, { publicKey: payer })).ok).toBe(false);
});

test("a successful finalized transaction with the expected payer and memo records the signature", async () => {
  const id = await drop();
  receipt = transaction();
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
  const raw = transaction();
  receipt = {
    ...raw,
    transaction: {
      ...raw.transaction,
      message: {
        ...raw.transaction.message,
        instructions: [{ programId: memoProgram, data: getBase58Decoder().decode(Buffer.from(hashMemo)), accounts: [payer] }],
      },
    },
  };
  expect((await requestAnchor(id, { signature })).status).toBe(200);
  expect(await recorded(id)).toBe(signature);
});

test.each([
  ["wrong transaction signature", { ...transaction(), transaction: { ...transaction().transaction, signatures: [getBase58Decoder().decode(Buffer.alloc(64, 8))] } }],
  ["unfinalized or unknown transaction", null],
  ["failed transaction", { ...transaction(), meta: { err: { InstructionError: [0, "InvalidArgument"] } } }],
  ["missing execution metadata", { ...transaction(), meta: null }],
  ["different content", transaction(hashMemo + "x")],
  ["different program", transaction(hashMemo, payer)],
  ["different payer", transaction(hashMemo, memoProgram, "11111111111111111111111111111111")],
])("rejects %s and leaves the drop unanchored", async (_, value) => {
  const id = await drop();
  receipt = value;
  expect((await requestAnchor(id, { signature })).status).toBe(value === null ? 409 : 422);
  expect(await recorded(id)).toBeUndefined();
});

test("RPC outage leaves a retryable error and no recorded signature", async () => {
  const id = await drop();
  offline = true;
  const response = await requestAnchor(id, { signature });
  expect(response.status).toBe(503);
  expect((await response.json()).error).toMatch(/rpc/i);
  expect(await recorded(id)).toBeUndefined();
});
