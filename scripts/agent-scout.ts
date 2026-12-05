#!/usr/bin/env bun

import { maskSecrets } from "@/lib/agents/demo-agent";
import { loadScoutMemory, saveScoutMemory } from "@/lib/agents/scout-state-file";
import {
  SCOUT_HELP,
  createScoutState,
  formatCycle,
  parseScoutArgs,
  runScoutCycle,
  type ScoutContext,
} from "@/lib/agents/scout-agent";

let options: ReturnType<typeof parseScoutArgs>;
try {
  options = parseScoutArgs(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`agent:scout: ${err instanceof Error ? err.message : String(err)}\nRun with --help for usage.\n`);
  process.exit(2);
}
if (options.help) {
  process.stdout.write(SCOUT_HELP);
  process.exit(0);
}

const out = (line: string) => process.stdout.write(`${String(maskSecrets(line))}\n`);
const ctx: ScoutContext = {
  base: options.base,
  mode: options.mode,
  post: options.post,
  fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (line) => out(`  ${line}`),
  saveBaseline: options.statePath
    ? (memory) => {
        try {
          saveScoutMemory(options.statePath as string, memory);
        } catch (err) {
          out(`  warning: could not save scout state to ${options.statePath}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    : undefined,
};
// The session key comes only from memory or this env var; it is never printed or saved.
const state = createScoutState(process.env);
if (options.statePath) {
  const loaded = loadScoutMemory(options.statePath, options.mode);
  state.baseline = loaded.memory;
  if (loaded.warning) state.warnings.push(loaded.warning);
}

out(`AnOnL.fun long-tail scout · ${options.post ? "POST mode" : "dry-run"} · mode ${options.mode} · base ${options.base}`);
out("fetch only: no wallet, no signing, no payments");
out(
  options.statePath
    ? `scout state: ${options.statePath} (${state.baseline ? `snapshot from ${state.baseline.updatedAt}` : "no snapshot yet: every row is new"})`
    : "scout state: in memory only (a restart treats every row as new)",
);
for (const warning of state.warnings) out(`warning: ${warning}`);

for (let cycle = 1; ; cycle += 1) {
  out(`\ncycle ${cycle} · ${new Date().toISOString()}`);
  const result = await runScoutCycle(ctx, state);
  process.stdout.write(formatCycle(result, ctx));
  if (options.once) process.exit(result.ok ? 0 : 1);
  out(`next cycle in ${options.intervalMin} min (Ctrl+C to stop)`);
  await ctx.sleep(options.intervalMin * 60_000);
}
