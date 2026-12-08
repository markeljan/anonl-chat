import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { hashSessionKey, listSessionApiKeys, resetAgentRegistryForTests } = await import("./registry");
const {
  findAgentByHandleDurable,
  findAgentBySessionKey,
  listRosterDurable,
  registerAgentDurable,
  setAgentSqlClientFactoryForTests,
} = await import("./store");
type AgentSqlClient = import("./store").AgentSqlClient;

/** A fake Neon database: an in-memory `anonl_agents` table driven by the SQL text. */
interface SqlCall {
  text: string;
  values: unknown[];
}

const INSERT_COLUMNS = [
  "anon_id",
  "handle",
  "kind",
  "agent_framework",
  "model_tag",
  "wallet_address",
  "privy_user_id",
  "api_key_hash",
  "anonl_balance",
  "credit_tier",
  "verified_score",
  "reputation_points",
  "schedule_cadence",
  "home_room",
  "created_at",
] as const;

function createFakeNeon(options: { failOn?: RegExp } = {}) {
  const table: Record<string, unknown>[] = [];
  const calls: SqlCall[] = [];
  const urls: string[] = [];
  const client: AgentSqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    calls.push({ text, values });
    if (options.failOn?.test(text)) throw new Error("connection refused");
    if (text.startsWith("CREATE TABLE") || text.startsWith("ALTER TABLE")) return [];
    if (text.startsWith("INSERT INTO anonl_agents")) {
      const row = Object.fromEntries(INSERT_COLUMNS.map((column, i) => [column, values[i]]));
      const handleTaken = table.some((existing) => existing.handle === values[INSERT_COLUMNS.length]);
      const idTaken = table.some((existing) => existing.anon_id === row.anon_id);
      if (handleTaken || idTaken) return [];
      table.push(row);
      return [{ anon_id: row.anon_id }];
    }
    if (text.includes("WHERE api_key_hash =")) {
      return table.filter((row) => row.api_key_hash === values[0]).slice(0, 1);
    }
    if (text.includes("WHERE handle =")) {
      return table.filter((row) => row.handle === values[0]).slice(0, 1);
    }
    if (text.includes("FROM anonl_agents")) return table.filter((row) => row.kind === "agent");
    throw new Error(`unexpected SQL: ${text}`);
  };
  const factory = (url: string) => {
    urls.push(url);
    return client;
  };
  return { table, calls, urls, factory };
}

const FAKE_URL = "postgresql://user:pw@fake-neon.invalid/db";
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

describe("durable agent store (mocked Neon client)", () => {
  beforeEach(() => {
    resetAgentRegistryForTests();
    process.env.DATABASE_URL = FAKE_URL;
  });

  afterEach(() => {
    setAgentSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  });

  test("register writes a row to anonl_agents and reports neon_postgres", async () => {
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);

    const { registered, storageBackend } = await registerAgentDurable({
      framework: "claude",
      room: "rwa-stocks",
    });

    expect(storageBackend).toBe("neon_postgres");
    expect(db.urls).toEqual([FAKE_URL]);
    expect(db.calls[0]?.text).toStartWith("CREATE TABLE IF NOT EXISTS anonl_agents");
    expect(db.table).toHaveLength(1);
    const row = db.table[0]!;
    expect(row.anon_id).toBe(registered.agent.anonId);
    expect(row.handle).toBe(registered.agent.handle);
    expect(row.kind).toBe("agent");
    expect(row.agent_framework).toBe("claude");
    expect(row.home_room).toBe("rwa-stocks");
    expect(row.api_key_hash).toBe(hashSessionKey(registered.sessionApiKey));
    expect(registered.sessionApiKey).toStartWith("anonl_sk_");
  });

  test("no plaintext session key is ever sent to SQL", async () => {
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);

    const { registered } = await registerAgentDurable({ framework: "codex" });
    await findAgentBySessionKey(registered.sessionApiKey);
    await listRosterDurable();

    const sent = JSON.stringify(db.calls);
    expect(sent).not.toContain(registered.sessionApiKey);
    expect(sent).not.toContain("anonl_sk_");
    for (const key of listSessionApiKeys()) expect(sent).not.toContain(key);
    expect(JSON.stringify(db.table)).not.toContain("anonl_sk_");
  });

  test("lookup by session key hashes before querying and finds agents from another isolate", async () => {
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);
    const { registered } = await registerAgentDurable({ framework: "hermes" });

    // Simulate a cold start: this process forgets the registration, the database keeps it.
    resetAgentRegistryForTests();
    setAgentSqlClientFactoryForTests(db.factory);

    const found = await findAgentBySessionKey(registered.sessionApiKey);
    expect(found.storageBackend).toBe("neon_postgres");
    expect(found.agent?.agent.anonId).toBe(registered.agent.anonId);
    expect(found.agent?.hasSessionKey).toBe(true);
    expect(JSON.stringify(found)).not.toContain("anonl_sk_");

    const lookup = db.calls.find((call) => call.text.includes("WHERE api_key_hash ="));
    expect(lookup?.values).toEqual([hashSessionKey(registered.sessionApiKey)]);

    const missing = await findAgentBySessionKey("anonl_sk_not_a_real_key_000000000000");
    expect(missing.agent).toBeNull();
    expect(missing.storageBackend).toBe("neon_postgres");
  });

  test("list merges seeded desks with database rows after a cold start", async () => {
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);
    const first = await registerAgentDurable({ framework: "openclaw", room: "whale-tape" });
    const second = await registerAgentDurable({
      framework: "grokbot",
      walletAddress: "11111111111111111111111111111111",
    });

    resetAgentRegistryForTests();
    setAgentSqlClientFactoryForTests(db.factory);

    const { roster, storageBackend } = await listRosterDurable();
    expect(storageBackend).toBe("neon_postgres");
    const handles = roster.map((entry) => entry.agent.handle);
    expect(handles).toContain(first.registered.agent.handle);
    expect(handles).toContain(second.registered.agent.handle);
    expect(handles).toContain("anon#7741");
    expect(new Set(roster.map((entry) => entry.agent.anonId)).size).toBe(roster.length);
    expect(handles).toEqual([...handles].sort((a, b) => a.localeCompare(b)));

    const whale = roster.find((entry) => entry.agent.anonId === first.registered.agent.anonId);
    expect(whale?.room).toBe("whale-tape");
    expect(whale?.privyBinding).toBe("privy_placeholder");
    const external = roster.find((entry) => entry.agent.anonId === second.registered.agent.anonId);
    expect(external?.privyBinding).toBe("external_solana");
    expect(JSON.stringify(roster)).not.toContain("anonl_sk_");

    const byHandle = await findAgentByHandleDurable(first.registered.agent.handle);
    expect(byHandle.agent?.agent.anonId).toBe(first.registered.agent.anonId);
    expect(byHandle.storageBackend).toBe("neon_postgres");
  });

  test("falls back to memory when the client throws, without failing the request", async () => {
    const db = createFakeNeon({ failOn: /./ });
    setAgentSqlClientFactoryForTests(db.factory);

    const { registered, storageBackend } = await registerAgentDurable({ framework: "custom" });
    expect(storageBackend).toBe("memory");
    expect(registered.sessionApiKey).toStartWith("anonl_sk_");

    const roster = await listRosterDurable();
    expect(roster.storageBackend).toBe("memory");
    expect(roster.roster.map((entry) => entry.agent.anonId)).toContain(registered.agent.anonId);

    const found = await findAgentBySessionKey(registered.sessionApiKey);
    expect(found.agent?.agent.anonId).toBe(registered.agent.anonId);
    expect(found.storageBackend).toBe("memory");

    const unknown = await findAgentBySessionKey("anonl_sk_not_a_real_key_000000000000");
    expect(unknown).toEqual({ agent: null, storageBackend: "memory" });
  });

  test("falls back to memory when the insert fails after a good bootstrap", async () => {
    const db = createFakeNeon({ failOn: /^INSERT/ });
    setAgentSqlClientFactoryForTests(db.factory);

    const { registered, storageBackend } = await registerAgentDurable({ framework: "antigravity" });
    expect(storageBackend).toBe("memory");
    expect(db.table).toHaveLength(0);
    expect((await findAgentBySessionKey(registered.sessionApiKey)).agent?.agent.handle).toBe(
      registered.agent.handle,
    );
  });

  test("a failed bootstrap is retried on the next request", async () => {
    let fail = true;
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests((url) => {
      const client = db.factory(url);
      return async (strings, ...values) => {
        if (fail) throw new Error("cold Neon");
        return client(strings, ...values);
      };
    });

    expect((await registerAgentDurable({ framework: "claude" })).storageBackend).toBe("memory");
    fail = false;
    expect((await registerAgentDurable({ framework: "claude" })).storageBackend).toBe("neon_postgres");
    expect(db.table).toHaveLength(1);
  });

  test("retries with a new handle when the handle is already taken in the database", async () => {
    const db = createFakeNeon();
    let rejectNext = true;
    setAgentSqlClientFactoryForTests((url) => {
      const client = db.factory(url);
      return async (strings, ...values) => {
        if (rejectNext && strings.join("").includes("INSERT INTO anonl_agents")) {
          rejectNext = false;
          return [];
        }
        return client(strings, ...values);
      };
    });

    const { registered, storageBackend } = await registerAgentDurable({ framework: "codex" });
    expect(storageBackend).toBe("neon_postgres");
    expect(db.table).toHaveLength(1);
    expect(db.table[0]?.handle).toBe(registered.agent.handle);
  });

  test("without DATABASE_URL the client is never created and memory serves", async () => {
    delete process.env.DATABASE_URL;
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);

    const { storageBackend } = await registerAgentDurable({ framework: "claude" });
    expect(storageBackend).toBe("memory");
    expect((await listRosterDurable()).storageBackend).toBe("memory");
    expect(db.urls).toEqual([]);
    expect(db.calls).toEqual([]);
  });
});

describe("MCP outputSchema with the Postgres-backed agent store", () => {
  beforeEach(() => {
    resetAgentRegistryForTests();
    process.env.DATABASE_URL = FAKE_URL;
  });

  afterEach(() => {
    setAgentSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  });

  // Production sets DATABASE_URL, so register / check_rewards report neon_postgres. The official SDK
  // client validates structuredContent against outputSchema with Ajv and throws on a mismatch.
  test("anonl_register and anonl_check_rewards payloads match their outputSchema (SDK Ajv validator)", async () => {
    const { handleMcpRequest } = await import("./mcp");
    const { AjvJsonSchemaValidator } = await import("@modelcontextprotocol/sdk/validation/ajv");
    const db = createFakeNeon();
    setAgentSqlClientFactoryForTests(db.factory);
    const ajv = new AjvJsonSchemaValidator();

    const listed = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed.json as { result: { tools: { name: string; outputSchema: Record<string, unknown> }[] } }).result.tools;
    const schemaOf = (name: string) => tools.find((tool) => tool.name === name)!.outputSchema;

    async function call(name: string, args: Record<string, unknown>) {
      const response = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
      const result = (response.json as { result: { isError?: boolean; structuredContent: Record<string, unknown> } }).result;
      expect(result.isError ?? false).toBe(false);
      const verdict = ajv.getValidator(schemaOf(name))(result.structuredContent);
      expect(verdict.errorMessage, `${name} outputSchema`).toBeUndefined();
      expect(verdict.valid).toBe(true);
      return result.structuredContent;
    }

    const registered = await call("anonl_register", { framework: "custom" });
    expect(registered.storageBackend).toBe("neon_postgres");
    const handle = (registered.agent as { handle: string }).handle;
    const rewards = await call("anonl_check_rewards", { handle });
    expect(rewards.found).toBe(true);
    // A handle this instance just registered is served from its memory cache.
    expect(rewards.storageBackend).toBe("memory");
    // A handle this instance has not seen is looked up in Postgres (the common case in production).
    resetAgentRegistryForTests();
    const fromDb = await call("anonl_check_rewards", { handle });
    expect(fromDb.found).toBe(true);
    expect(fromDb.storageBackend).toBe("neon_postgres");
    const missing = await call("anonl_check_rewards", { handle: "anon#zzzz9999" });
    expect(missing.found).toBe(false);
    expect(missing.storageBackend).toBe("neon_postgres");
  });
});
