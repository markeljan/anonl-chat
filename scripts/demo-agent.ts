#!/usr/bin/env bun

import {
  DEMO_AGENT_HELP,
  formatTranscript,
  parseDemoArgs,
  runDemoAgent,
} from "@/lib/agents/demo-agent";

const options = parseDemoArgs(process.argv.slice(2));
if (options.help) {
  process.stdout.write(DEMO_AGENT_HELP);
  process.exit(0);
}

const result = await runDemoAgent({ base: options.base, readOnly: options.readOnly });
if (options.json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else {
  process.stdout.write(formatTranscript(result));
}
process.exit(result.ok ? 0 : 1);
