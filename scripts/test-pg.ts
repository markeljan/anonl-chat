#!/usr/bin/env bun
/**
 * Run the real-Postgres integration tests. Uses TEST_DATABASE_URL when it is a loopback URL;
 * otherwise creates a throwaway cluster (initdb in a temp dir, free port), runs the tests and
 * deletes the cluster. Never reads .env files and never uses DATABASE_URL.
 */
import { spawnSync } from "node:child_process";
import { isLoopbackPostgresUrl } from "./pg/loopback";
import { startThrowawayCluster, type ThrowawayCluster } from "./pg/throwaway-cluster";

const TEST_FILES = ["src/lib/ai/scout-feed-store.pg.test.ts"];

let cluster: ThrowawayCluster | undefined;
let url = process.env.TEST_DATABASE_URL;
if (url && !isLoopbackPostgresUrl(url)) {
  console.error("TEST_DATABASE_URL must point at localhost (a throwaway database).");
  process.exit(2);
}
if (!url) {
  cluster = await startThrowawayCluster();
  url = cluster.url;
  console.log(`test:pg — throwaway Postgres cluster on localhost:${cluster.port}`);
}
let status = 1;
try {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TEST_DATABASE_URL: url } as unknown as NodeJS.ProcessEnv;
  const result = spawnSync(process.execPath, ["--no-env-file", "test", ...TEST_FILES, ...process.argv.slice(2)], { env, stdio: "inherit" });
  status = result.status ?? 1;
} finally {
  cluster?.stop();
  if (cluster) console.log("test:pg — cluster stopped and deleted");
}
process.exit(status);
