#!/usr/bin/env bun
/**
 * Boot a keyless production server from an existing `next build` and run the
 * deploy verifier in `--read-only --expect-samples` mode.
 *
 * Does not load `.env*` files. Does not pass CoinGecko, database, or gateway keys
 * to the server. Never targets https://anonl.fun.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { runDeployCheck } from "./check-deploy";
import { hasSecret } from "./deploy/checks";

const SMOKE_PORT = 3005;
const SMOKE_HOST = "127.0.0.1";
const READY_PATH = "/robots.txt";
const READY_TIMEOUT_MS = 60_000;

const SECRET_ENV_NAMES = [
  "COINGECKO_API_KEY",
  "COINGECKO_PRO_API_KEY",
  "DATABASE_URL",
  "AI_GATEWAY_API_KEY",
  "VERCEL_OIDC_TOKEN",
  "CDP_API_KEY_ID",
  "CDP_API_KEY_SECRET",
  "PRIVY_APP_SECRET",
  "KEEPER_SOLANA_PRIVATE_KEY",
  "FEE_ADMIN_KEY",
  "BIN_MODERATOR_KEY",
  "RAW_BIN_VAULT_KEY",
  "X402_PAY_TO_SOLANA",
  "X402_PAY_TO",
  "X402_FACILITATOR_URL",
  "JUPITER_API_KEY",
  "PROTOCOL_FEE_TREASURY_WALLET",
] as const;

function keylessEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Empty string wins over Next.js `.env*` loaders (deleted keys get refilled).
  for (const name of SECRET_ENV_NAMES) env[name] = "";
  env.VERCEL = "";
  env.GITHUB_TOKEN = "";
  env.GH_TOKEN = "";
  env.NEXT_TELEMETRY_DISABLED = "1";
  env.PORT = String(SMOKE_PORT);
  env.HOSTNAME = SMOKE_HOST;
  return env;
}

function redact(text: string): string {
  return text.split("\n").map(line => hasSecret(line) ? "[redacted]" : line).join("\n");
}

async function waitForServer(base: string, child: ChildProcess, log: string[]): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`next start exited ${child.exitCode} before becoming ready\n${redact(log.slice(-40).join(""))}`);
    }
    try {
      const response = await fetch(`${base}${READY_PATH}`, { signal: AbortSignal.timeout(2_000) });
      if (response.status > 0) return;
    } catch {
      /* keep polling */
    }
    await Bun.sleep(250);
  }
  throw new Error(`timed out waiting for ${base}${READY_PATH}\n${redact(log.slice(-40).join(""))}`);
}

function stopServer(child: ChildProcess | undefined): Promise<void> {
  return new Promise(resolve => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    const finish = () => resolve();
    child.once("exit", finish);
    child.kill("SIGTERM");
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
    }, 2_000).unref();
  });
}

async function ensureBuild(env: NodeJS.ProcessEnv): Promise<void> {
  const buildId = join(process.cwd(), ".next", "BUILD_ID");
  if (existsSync(buildId)) return;
  console.log("No .next/BUILD_ID; running bun run build (keyless env)");
  const proc = spawn(process.execPath, ["run", "build"], {
    env, stdio: "inherit", cwd: process.cwd(),
  });
  const code: number = await new Promise(resolve => proc.once("exit", code => resolve(code ?? 1)));
  if (code !== 0) throw new Error("bun run build failed");
}

const base = `http://${SMOKE_HOST}:${SMOKE_PORT}`;
const env = keylessEnv();
const log: string[] = [];
let child: ChildProcess | undefined;

try {
  await ensureBuild(env);
  const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  child = spawn(process.execPath, ["--no-env-file", nextBin, "start", "-H", SMOKE_HOST, "-p", String(SMOKE_PORT)], {
    env,
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk: Buffer) => {
    log.push(chunk.toString("utf8"));
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  console.log(`AnOnL.fun keyless production smoke — ${base}`);
  await waitForServer(base, child, log);
  const code = await runDeployCheck(["--base", base, "--read-only", "--expect-samples"]);
  process.exitCode = code;
} catch (error) {
  console.error(error instanceof Error ? error.message : "smoke failed");
  process.exitCode = 1;
} finally {
  await stopServer(child);
}
