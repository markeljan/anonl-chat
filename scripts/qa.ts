#!/usr/bin/env bun
/**
 * Boot a keyless production server from an existing `next build` and run the
 * deep-links, first-screen, reply-anchor (a tall reply opens on its top), mobile-path (390 px judge path, docs/qa/MOBILE_PATH.md), room-labels, rwa-seeded-switch, chat,
 * dialogs, board-panels, and axe-core browser QA scripts against it.
 * Then run the keyless grounding audit (`bun run qa:grounding`, docs/qa/GROUNDING.md), which boots
 * its own keyless server from the same build.
 *
 * Does not load `.env*` files. Does not pass CoinGecko, database, or gateway keys
 * to the server. Never targets https://anonl.fun.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { allocateLoopbackPort, startKeylessProductionServer } from "./keyless-server";

const QA_SCRIPTS = ["deep-links.mjs", "first-screen.mjs", "reply-anchor.mjs", "mobile-path.mjs", "room-labels.mjs", "rwa-seeded-switch.mjs", "chat.mjs", "dialogs.mjs", "board-panels.mjs", "axe.mjs"] as const;

function runScript(file: string, env: NodeJS.ProcessEnv): Promise<number> {
  return runBun([join("scripts", "qa", file)], env);
}

function runBun(args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      env,
      cwd: process.cwd(),
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

let stop: (() => Promise<void>) | undefined;
try {
  const port = await allocateLoopbackPort();
  const { base, env, stop: stopServer } = await startKeylessProductionServer(port);
  stop = stopServer;
  const childEnv: NodeJS.ProcessEnv = { ...env, QA_BASE_URL: base };
  if (process.env.CHROME_PATH) childEnv.CHROME_PATH = process.env.CHROME_PATH;
  if (process.env.QA_SCREENSHOT_DIR) childEnv.QA_SCREENSHOT_DIR = process.env.QA_SCREENSHOT_DIR;
  console.log(`AnOnL.fun keyless browser QA — ${base}`);
  for (const file of QA_SCRIPTS) {
    console.log(`qa: ${file}`);
    const code = await runScript(file, childEnv);
    if (code !== 0) throw new Error(`${file} exited ${code}`);
  }
  console.log("qa: grounding audit (keyless)");
  const grounding = await runBun(
    ["--no-env-file", "--preload", "./scripts/pg/server-only-shim.ts", join("scripts", "qa-grounding.ts")],
    env,
  );
  if (grounding !== 0) throw new Error(`grounding audit exited ${grounding}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "qa failed");
  process.exitCode = 1;
} finally {
  await stop?.();
}
