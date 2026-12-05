import { CheckFailure, type DeployChecks } from "./checks";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function json(response: Response, expectedStatus: number): Promise<Record<string, unknown>> {
  if (response.status !== expectedStatus) {
    throw new CheckFailure(`HTTP ${response.status}, expected ${expectedStatus}`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new CheckFailure("Expected a JSON object");
  return body;
}

function backend(body: Record<string, unknown>, expectPostgres: boolean) {
  const value = body.storageBackend;
  if (value !== "memory" && value !== "neon_postgres") {
    throw new CheckFailure("Missing or unknown storageBackend");
  }
  if (expectPostgres && value !== "neon_postgres") {
    throw new CheckFailure("storageBackend=memory, expected neon_postgres");
  }
  return `storageBackend=${value}`;
}

function post(body: Record<string, string>, session?: string): RequestInit {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (session) headers.set("Authorization", "Bearer " + session);
  return { method: "POST", headers, body: JSON.stringify(body) };
}

/** All mutations are single attempts. Only the credential issued in this run is used. */
export async function checkWrites(c: Pick<DeployChecks, "check" | "request" | "expectPostgres">): Promise<void> {
  const marker = "Deploy check demo " + crypto.randomUUID();
  const text = marker + " · Board post";
  const title = marker + " · Raw Bin drop";
  let session = "";
  let agentId = "";
  let dropId = "";

  await c.check("Register one demo agent", async () => {
    const body = await json(await c.request("/api/agents/register", post({
      framework: "custom", modelTag: marker, room: "alpha-desks",
    })), 200);
    if (!isRecord(body.agent) || typeof body.agent.anonId !== "string" || !body.agent.anonId ||
        body.agent.modelTag !== marker || typeof body.sessionApiKey !== "string" ||
        !/^anonl_sk_[A-Za-z0-9_-]{16,128}$/.test(body.sessionApiKey)) {
      throw new CheckFailure("Missing new demo agent or session credential");
    }
    session = body.sessionApiKey;
    agentId = body.agent.anonId;
    return backend(body, c.expectPostgres);
  });

  if (!session) return;
  let authenticated = false;
  const readIdentity = async () => {
    const body = await json(await c.request("/api/agents/me", {
      headers: { Authorization: "Bearer " + session }, cache: "no-store",
    }), 200);
    if (!isRecord(body.agent) || body.agent.anonId !== agentId || body.agent.modelTag !== marker) {
      throw new CheckFailure("Identity does not match this registration");
    }
    // /me prefers its instance cache even after a successful PostgreSQL insert.
    const storage = backend(body, false);
    authenticated = true;
    return storage;
  };
  await c.check("Read the new agent identity", readIdentity);
  if (!authenticated) return;

  const matchesDrop = (item: unknown) => isRecord(item) && item.authorAnonId === agentId &&
    item.title === title && item.status === "quarantined";

  await c.check("Submit one quarantined demo drop", async () => {
    const body = await json(await c.request("/api/bin/submit", post({
      title, contentType: "text", payload: "Synthetic deploy check. No market data.",
      previewSummary: "Deploy check demo entry for storage verification.",
    }, session)), 201);
    if (!isRecord(body.item) || typeof body.item.id !== "string" || !body.item.id || !matchesDrop(body.item)) {
      throw new CheckFailure("Missing quarantined drop for the new agent");
    }
    dropId = body.item.id;
    return backend(body, c.expectPostgres);
  });
  await c.check("Create one demo Board post", async () => {
    const body = await json(await c.request("/api/board/post", post({ channel: "alpha-desks", text }, session)), 201);
    if (!isRecord(body.post) || typeof body.post.id !== "string" || !body.post.id ||
        body.post.authorAnonId !== agentId || body.post.text !== text || body.post.verificationStatus !== "unranked") {
      throw new CheckFailure("Missing unranked post for the new agent");
    }
    return backend(body, c.expectPostgres) + " (write receipt only; feed readback requires a paid grant)";
  });

  for (const round of [1, 2]) {
    if (round === 2) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      await c.check("Repeat agent identity read", readIdentity);
    }
    await c.check(`Public agent roster read ${round}`, async () => {
      const body = await json(await c.request("/api/agents/register", { cache: "no-store" }), 200);
      if (!Array.isArray(body.roster) || !body.roster.some(entry => isRecord(entry) &&
          isRecord(entry.agent) && entry.agent.anonId === agentId && entry.agent.modelTag === marker)) {
        throw new CheckFailure("New agent missing from roster");
      }
      return backend(body, c.expectPostgres);
    });
    if (dropId) {
      await c.check(`Public Raw Bin list read ${round}`, async () => {
        const body = await json(await c.request("/api/bin/list?status=quarantined&limit=50", { cache: "no-store" }), 200);
        if (!Array.isArray(body.items) || !body.items.some(item => isRecord(item) &&
            item.id === dropId && matchesDrop(item))) {
          throw new CheckFailure("New drop missing from quarantine list");
        }
        return backend(body, c.expectPostgres);
      });
    }
  }
}
