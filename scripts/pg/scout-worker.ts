/**
 * One "instance" of the app for the cross-process scout store test: a separate process that runs
 * the real fetchScoutLog (or a bare store read, or the tick's claimed follow-up) against TEST_DATABASE_URL through the `pg` driver,
 * then prints one JSON line. Started by src/lib/ai/scout-feed-store.pg.test.ts with:
 *   bun --no-env-file --preload ./scripts/pg/server-only-shim.ts scripts/pg/scout-worker.ts
 * Env: TEST_DATABASE_URL, WORKER_ACTION (tick | read | read-advance | followup), WORKER_MODE, WORKER_AS_OF (ms),
 * WORKER_POOLS (JSON FakePool[]), WORKER_START_AT (ms, a shared start barrier), WORKER_DELAY_MS.
 */
import { assertLoopbackPostgresUrl } from "./loopback";
import { createPgSqlClient } from "./sql-client";
import { fakeCalls, fakeCoinGecko, type FakePool } from "./fake-coingecko";

const url = assertLoopbackPostgresUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = url;

const { setSqlClientFactoryForTests } = await import("../../src/lib/db/neon");
const { readScoutFeed } = await import("../../src/lib/ai/scout-feed-store");
const { fetchScoutLog, lastReadFollowUp } = await import("../../src/lib/ai/scout-log-props");
const { followUpScoutPools } = await import("../../src/lib/ai/scout-follow-up");

const pg = createPgSqlClient(url);
setSqlClientFactoryForTests(() => pg.sql);

const mode = process.env.WORKER_MODE === "trending" ? "trending" : "new";
const startAt = Number(process.env.WORKER_START_AT ?? 0);
if (startAt > Date.now()) await new Promise((resolve) => setTimeout(resolve, startAt - Date.now()));

try {
  if (process.env.WORKER_ACTION === "read") {
    const read = await readScoutFeed(mode);
    console.log(JSON.stringify({ backend: read.backend, version: read.version }));
  } else if (process.env.WORKER_ACTION === "followup") {
    // Exactly the tick's follow-up call (runScoutTick passes claim: true).
    const asOf = Number(process.env.WORKER_AS_OF);
    const pools = JSON.parse(process.env.WORKER_POOLS ?? "[]") as FakePool[];
    const out = await followUpScoutPools({ mode: "new", now: () => asOf, client: fakeCoinGecko(() => pools, Number(process.env.WORKER_DELAY_MS ?? 0)), claim: true });
    console.log(JSON.stringify({ followUp: out.status, followUpCalls: out.coingeckoCalls, multiCalls: fakeCalls.multi }));
  } else if (process.env.WORKER_ACTION === "read-advance") {
    // A reader: the read-through path, then wait for its background follow-up (if it started one).
    const asOf = Number(process.env.WORKER_AS_OF);
    const pools = JSON.parse(process.env.WORKER_POOLS ?? "[]") as FakePool[];
    const result = await fetchScoutLog({ mode, now: () => asOf, client: fakeCoinGecko(() => pools, Number(process.env.WORKER_DELAY_MS ?? 0)) });
    const out = await lastReadFollowUp();
    console.log(JSON.stringify({ status: result.props.status, storageBackend: result.storageBackend, followUp: out?.status ?? null, followUpCalls: out?.coingeckoCalls ?? 0, multiCalls: fakeCalls.multi }));
  } else {
    const asOf = Number(process.env.WORKER_AS_OF);
    const pools = JSON.parse(process.env.WORKER_POOLS ?? "[]") as FakePool[];
    const result = await fetchScoutLog({
      mode,
      now: () => asOf,
      client: fakeCoinGecko(() => pools, Number(process.env.WORKER_DELAY_MS ?? 0)),
      // The scan step only (as in runScoutTick); read-advance covers the read-through follow-up.
      followUp: false,
    });
    console.log(
      JSON.stringify({
        storageBackend: result.storageBackend,
        status: result.props.status,
        added: result.added,
        scansCompared: result.props.scansCompared,
        watchingSince: result.props.watchingSince,
        lastScanAt: result.props.lastScanAt,
        events: result.props.events.map((e) => `${e.kind}:${e.mint}:${e.at}`),
      }),
    );
  }
} finally {
  await pg.end();
}
