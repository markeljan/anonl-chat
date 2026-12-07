import "server-only";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Pool } from "@neondatabase/serverless";
import { applyLocalNeonPoolConfig } from "@/lib/db/neon";
import type { BlinkCardRecord, FeeConfig, PaymentRail, ReferralRecord, RewardLedgerEntry } from "@/contracts/rewards";

import type { ShieldedClaim } from "./shielded-claim";

export interface PaymentReceipt {
  scope: string;
  rail: PaymentRail;
  payer: string;
  expiresAt: string;
  grantExpiresAt?: string;
  responseHeader?: string;
  grantId?: string;
  proofHash?: string;
}

export interface SwapIntent {
  entry: RewardLedgerEntry;
  config: FeeConfig;
  card?: BlinkCardRecord;
  feeAccount?: string;
  expiresAt: number;
}

interface RewardState {
  feeConfig?: FeeConfig;
  ledger: Record<string, RewardLedgerEntry>;
  referrals: Record<string, ReferralRecord>;
  invites: Record<string, { code: string; day: string }>;
  usage: Record<string, number>;
  blinks: Record<string, BlinkCardRecord>;
  swaps: Record<string, SwapIntent>;
  payments: Record<string, PaymentReceipt>;
  claims: Record<string, ShieldedClaim>;
  nativeQuotes: Record<string, { amount: number; scope: string; expiresAt: number }>;
  swapDeliveries: Record<string, object>;
}

function empty(): RewardState {
  return { ledger: {}, referrals: {}, invites: {}, usage: {}, blinks: {}, swaps: {}, payments: {}, claims: {}, nativeQuotes: {}, swapDeliveries: {} };
}

let memory = empty();
let pool: Pool | undefined;
let schema: Promise<unknown> | undefined;

async function database(url: string) {
  if (!pool) applyLocalNeonPoolConfig();
  pool ??= new Pool({ connectionString: url, connectionTimeoutMillis: 4_000, max: 4 });
  schema ??= pool.query(`CREATE TABLE IF NOT EXISTS anonl_rewards_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state JSONB NOT NULL
  )`).catch((error) => { schema = undefined; throw error; });
  await schema;
  return pool;
}

async function postgres<T>(url: string, update: (state: RewardState) => T): Promise<T> {
  const client = await (await database(url)).connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO anonl_rewards_state VALUES (1, $1) ON CONFLICT DO NOTHING", [JSON.stringify(empty())]);
    const result = await client.query("SELECT state FROM anonl_rewards_state WHERE id = 1 FOR UPDATE");
    const state = { ...empty(), ...result.rows[0].state };
    const value = update(state);
    await client.query("UPDATE anonl_rewards_state SET state = $1 WHERE id = 1", [JSON.stringify(state)]);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function localPath() {
  return resolve(/*turbopackIgnore: true*/ process.env.ANONL_LOCAL_STORE_PATH || "data/local-store.json");
}

async function readLocal(path: string): Promise<RewardState> {
  const data = await readFile(/*turbopackIgnore: true*/ path, "utf8").catch(error => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "{}";
    throw error;
  });
  return { ...empty(), ...JSON.parse(data) };
}

export class ReceiptStoreUnavailable extends Error {
  constructor() {
    super("Payment receipt storage is unavailable");
  }
}

function usesTestMemory() {
  return process.env.NODE_ENV === "test" && !process.env.ANONL_LOCAL_STORE_PATH;
}

function assertDurableReceiptStorage() {
  // A function's filesystem is never shared between Vercel instances, including /tmp.
  if (process.env.VERCEL === "1" && !process.env.DATABASE_URL) throw new ReceiptStoreUnavailable();
}

export async function checkReceiptStorage() {
  assertDurableReceiptStorage();
  if (usesTestMemory()) return;
  try {
    const url = process.env.DATABASE_URL;
    if (url) {
      // Validate write access without rewriting the ledger on every unpaid request.
      const db = await database(url);
      await db.query("UPDATE anonl_rewards_state SET id = id WHERE FALSE");
    } else {
      const directory = dirname(localPath());
      await mkdir(directory, { recursive: true });
      await access(directory, constants.W_OK);
    }
  } catch {
    throw new ReceiptStoreUnavailable();
  }
}

/** Reading a frequently polled access grant must not lock and rewrite the whole ledger. */
export async function readPaymentReceipt(id: string): Promise<PaymentReceipt | undefined> {
  assertDurableReceiptStorage();
  if (usesTestMemory()) return memory.payments[id];
  try {
    const url = process.env.DATABASE_URL;
    if (!url) return (await readLocal(localPath())).payments[id];
    const result = await (await database(url)).query(
      "SELECT state->'payments'->$1::text AS receipt FROM anonl_rewards_state WHERE id = 1", [id],
    );
    return result.rows[0]?.receipt ?? undefined;
  } catch {
    throw new ReceiptStoreUnavailable();
  }
}

async function local<T>(update: (state: RewardState) => T): Promise<T> {
  const path = localPath();
  await mkdir(dirname(path), { recursive: true });
  const lock = path + ".lock";
  const timeout = Date.now() + 5_000;
  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || Date.now() >= timeout) throw error;
      await new Promise((done) => setTimeout(done, 20));
    }
  }
  try {
    const state = await readLocal(path);
    const result = update(state);
    const temporary = path + "." + randomUUID();
    await writeFile(temporary, JSON.stringify(state), { mode: 0o600, flush: true });
    await rename(temporary, path);
    return result;
  } finally {
    await rmdir(lock);
  }
}

export async function updateRewards<T>(update: (state: RewardState) => T): Promise<T> {
  if (usesTestMemory()) {
    const draft = structuredClone(memory);
    const value = update(draft);
    memory = draft;
    return value;
  }
  const url = process.env.DATABASE_URL;
  // A configured database stays authoritative across outages so an old local
  // balance or receipt cannot authorize a second debit or redemption.
  let callbackFailed = false;
  const apply = (state: RewardState) => {
    try { return update(state); }
    catch (error) { callbackFailed = true; throw error; }
  };
  try {
    return await (url ? postgres(url, apply) : local(apply));
  } catch (error) {
    if (callbackFailed) throw error;
    throw new ReceiptStoreUnavailable();
  }
}
