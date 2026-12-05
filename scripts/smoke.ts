#!/usr/bin/env bun
/**
 * Boot a keyless production server from an existing `next build` and run the
 * deploy verifier in `--read-only --expect-samples` mode.
 *
 * Does not load `.env*` files. Does not pass CoinGecko, database, or gateway keys
 * to the server. Never targets https://anonl.fun.
 */
import { runDeployCheck } from "./check-deploy";
import { startKeylessProductionServer } from "./keyless-server";

const SMOKE_PORT = 3005;

let stop: (() => Promise<void>) | undefined;
try {
  const { base, stop: stopServer } = await startKeylessProductionServer(SMOKE_PORT);
  stop = stopServer;
  console.log(`AnOnL.fun keyless production smoke — ${base}`);
  const code = await runDeployCheck(["--base", base, "--read-only", "--expect-samples"]);
  process.exitCode = code;
} catch (error) {
  console.error(error instanceof Error ? error.message : "smoke failed");
  process.exitCode = 1;
} finally {
  await stop?.();
}
