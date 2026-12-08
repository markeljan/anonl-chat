/**
 * Shared keyless `next start` helper for smoke and browser QA.
 * Empty secret strings beat Next.js `.env*` reloaders. Never targets anonl.fun.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { hasSecret } from "./deploy/checks";

export const KEYLESS_HOST = "127.0.0.1";
export const READY_PATH = "/robots.txt";
export const READY_TIMEOUT_MS = 60_000;

export const SECRET_ENV_NAMES = [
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
  "CRON_SECRET",
  "RAW_BIN_VAULT_KEY",
  "X402_PAY_TO_SOLANA",
  "X402_PAY_TO",
  "X402_FACILITATOR_URL",
  "JUPITER_API_KEY",
  "PROTOCOL_FEE_TREASURY_WALLET",
] as const;

export function keylessEnv(port: number): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of SECRET_ENV_NAMES) env[name] = "";
  env.VERCEL = "";
  env.GITHUB_TOKEN = "";
  env.GH_TOKEN = "";
  env.NEXT_TELEMETRY_DISABLED = "1";
  env.PORT = String(port);
  env.HOSTNAME = KEYLESS_HOST;
  return env;
}

export function redact(text: string): string {
  return text.split("\n").map((line) => (hasSecret(line) ? "[redacted]" : line)).join("\n");
}

export async function waitForServer(base: string, child: ChildProcess, log: string[]): Promise<void> {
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

export function stopServer(child: ChildProcess | undefined): Promise<void> {
  return new Promise((resolve) => {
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

export async function ensureKeylessBuild(env: NodeJS.ProcessEnv): Promise<void> {
  const buildId = join(process.cwd(), ".next", "BUILD_ID");
  if (existsSync(buildId)) return;
  console.log("No .next/BUILD_ID; running bun run build (keyless env)");
  const proc = spawn(process.execPath, ["run", "build"], {
    env,
    stdio: "inherit",
    cwd: process.cwd(),
  });
  const code: number = await new Promise((resolve) => proc.once("exit", (exitCode) => resolve(exitCode ?? 1)));
  if (code !== 0) throw new Error("bun run build failed");
}

export function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, KEYLESS_HOST, () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("could not allocate a loopback port"));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/** `overlayEnv` wins over the keyless blanks. QA may pass a dummy `COINGECKO_API_KEY` with a loopback `COINGECKO_PRO_BASE_URL`; never a real secret. */
export async function startKeylessProductionServer(
  port: number,
  overlayEnv: Record<string, string> = {},
): Promise<{
  child: ChildProcess;
  base: string;
  log: string[];
  env: NodeJS.ProcessEnv;
  stop: () => Promise<void>;
}> {
  const env = { ...keylessEnv(port), ...overlayEnv };
  await ensureKeylessBuild(env);
  const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const log: string[] = [];
  const child = spawn(process.execPath, ["--no-env-file", nextBin, "start", "-H", KEYLESS_HOST, "-p", String(port)], {
    env,
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk: Buffer) => {
    log.push(chunk.toString("utf8"));
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  const base = `http://${KEYLESS_HOST}:${port}`;
  await waitForServer(base, child, log);
  return { child, base, log, env, stop: () => stopServer(child) };
}
