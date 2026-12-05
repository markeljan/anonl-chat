/**
 * A throwaway local Postgres cluster: `initdb` in a fresh temp directory, started on a free
 * loopback port with trust auth and no Unix socket, stopped and deleted afterwards. Needs the
 * Postgres server binaries (Homebrew: `brew install postgresql`), not Docker.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allocateLoopbackPort } from "../keyless-server";

function bin(name: string): string {
  for (const dir of [process.env.PG_BIN, "/opt/homebrew/bin", "/usr/local/bin", "/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"]) {
    if (dir && existsSync(join(dir, name))) return join(dir, name);
  }
  return name; // On PATH.
}

export interface ThrowawayCluster {
  url: string;
  port: number;
  dir: string;
  stop: () => void;
}

export async function startThrowawayCluster(): Promise<ThrowawayCluster> {
  const dir = mkdtempSync(join(tmpdir(), "anonl-pg-"));
  const data = join(dir, "data");
  const port = await allocateLoopbackPort();
  const quiet = { stdio: ["ignore", "ignore", "pipe"] as ("ignore" | "pipe")[] };
  try {
    execFileSync(bin("initdb"), ["-D", data, "-U", "anonl", "--auth=trust", "-E", "UTF8", "--no-locale"], quiet);
    execFileSync(
      bin("pg_ctl"),
      ["-D", data, "-l", join(dir, "postgres.log"), "-w", "-o", `-p ${port} -c listen_addresses=localhost -c unix_socket_directories=''`, "start"],
      quiet,
    );
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  let stopped = false;
  return {
    url: `postgres://anonl@localhost:${port}/postgres`,
    port,
    dir,
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        execFileSync(bin("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], quiet);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
