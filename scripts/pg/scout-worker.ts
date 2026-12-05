/**
 * One "instance" of the app for the cross-process scout store test: a separate process that runs
 * the real fetchScoutLog (or a bare store read) against TEST_DATABASE_URL through the `pg` driver,
 * then prints one JSON line. Started by src/lib/ai/scout-feed-store.pg.test.ts with:
 *   bun --no-env-file --preload ./scripts/pg/server-only-shim.ts scripts/pg/scout-worker.ts
 * Env: TEST_DATABASE_URL, WORKER_ACTION (tick | read), WORKER_MODE, WORKER_AS_OF (ms),
 * WORKER_POOLS (JSON FakePool[]), WORKER_START_AT (ms, a shared start barrier), WORKER_DELAY_MS.
 */
import { assertLoopbackPostgresUrl } from "./loopback";
import { createPgSqlClient } from "./sql-client";
import { fakeCoinGecko, type FakePool } from "./fake-coingecko";

const url = assertLoopbackPostgresUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = url;

const { setSqlClientFactoryForTests } = await import("../../src/lib/db/neon");
const { readScoutFeed } = await import("../../src/lib/ai/scout-feed-store");
const { fetchScoutLog } = await import("../../src/lib/ai/scout-log-props");

const pg = createPgSqlClient(url);
setSqlClientFactoryForTests(() => pg.sql);

const mode = process.env.WORKER_MODE === "trending" ? "trending" : "new";
const startAt = Number(process.env.WORKER_START_AT ?? 0);
if (startAt > Date.now()) await new Promise((resolve) => setTimeout(resolve, startAt - Date.now()));

try {
  if (process.env.WORKER_ACTION === "read") {
    const read = await readScoutFeed(mode);
    console.log(JSON.stringify({ backend: read.backend, version: read.version }));
  } else {
    const asOf = Number(process.env.WORKER_AS_OF);
    const pools = JSON.parse(process.env.WORKER_POOLS ?? "[]") as FakePool[];
    const result = await fetchScoutLog({
      mode,
      now: () => asOf,
      client: fakeCoinGecko(() => pools, Number(process.env.WORKER_DELAY_MS ?? 0)),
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
