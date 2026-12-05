import { expect, test } from "bun:test";
import { checkWrites } from "./writes";

test("one labelled set of writes is followed by fresh identity, roster and quarantine reads", async () => {
  const writes: string[] = [];
  const labels: string[] = [];
  const failures: string[] = [];
  const credential = "anonl_sk_" + "test".repeat(8);
  const agent = { anonId: "fixture-owner", modelTag: "" };
  const item = { id: "fixture-drop", title: "", authorAnonId: agent.anonId, status: "quarantined" };
  let identities = 0;
  let rosters = 0;
  let lists = 0;

  await checkWrites({
    expectPostgres: true,
    async check(label, run) {
      try { labels.push(label + " " + await run()); }
      catch (error) { failures.push(label + " " + (error as Error).message); }
    },
    async request(path, init) {
      const { pathname } = new URL(path, "https://example.test");
      if (init?.method === "POST") {
        writes.push(pathname);
        const input = JSON.parse(String(init.body));
        if (pathname === "/api/agents/register") {
          expect(input.modelTag).toContain("Deploy check demo");
          agent.modelTag = input.modelTag;
          return Response.json({ agent, sessionApiKey: credential, storageBackend: "neon_postgres" });
        }
        expect(new Headers(init.headers).get("authorization")).toBe("Bearer " + credential);
        if (pathname === "/api/bin/submit") {
          expect(input.title).toContain("Deploy check demo");
          item.title = input.title;
          return Response.json({ item, storageBackend: "neon_postgres" }, { status: 201 });
        }
        if (pathname === "/api/board/post") {
          expect(input.text).toContain("Deploy check demo");
          return Response.json({ post: { id: "fixture-post", authorAnonId: agent.anonId,
            text: input.text, verificationStatus: "unranked" }, storageBackend: "neon_postgres" }, { status: 201 });
        }
      }
      expect(init?.cache).toBe("no-store");
      if (pathname === "/api/agents/me") {
        identities++;
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer " + credential);
        return Response.json({ agent, storageBackend: "memory" });
      }
      if (pathname === "/api/agents/register") {
        rosters++;
        // A healthy write receipt must not conceal the public roster falling back to memory.
        return Response.json({ roster: [{ agent }], storageBackend: rosters === 2 ? "memory" : "neon_postgres" });
      }
      if (pathname === "/api/bin/list") {
        lists++;
        // On the independent read, the fixture has a different record with the same title.
        return Response.json({ items: [{ ...item, id: lists === 2 ? "different-drop" : item.id }], storageBackend: "neon_postgres" });
      }
      throw new Error("Unexpected request");
    },
  });

  expect(writes).toEqual(["/api/agents/register", "/api/bin/submit", "/api/board/post"]);
  expect([identities, rosters, lists]).toEqual([2, 2, 2]);
  expect(failures).toHaveLength(2);
  expect(failures.join(" ")).toContain("storageBackend=memory, expected neon_postgres");
  expect(failures.join(" ")).toContain("New drop missing");
  expect(labels.some(line => line.includes("identity") && line.includes("storageBackend=memory"))).toBe(true);
  expect([...labels, ...failures].join(" ")).not.toContain(credential);
});

test("a failed registration is never retried or followed by another write", async () => {
  const paths: string[] = [];
  const failures: string[] = [];
  await checkWrites({
    expectPostgres: false,
    async check(label, run) {
      try { await run(); } catch { failures.push(label); }
    },
    async request(path) {
      paths.push(String(path));
      return Response.json({ error: "limited" }, { status: 429 });
    },
  });
  expect(paths).toEqual(["/api/agents/register"]);
  expect(failures).toHaveLength(1);
});
