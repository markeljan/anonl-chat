/**
 * HTTP verifier for a running AnOnL.fun origin.
 *
 *   bun run check:deploy -- --base https://anonl.fun --read-only
 *   bun run check:deploy -- --base http://127.0.0.1:3005 --read-only --expect-samples
 *
 * `--expect-samples` / `--no-live` is for a keyless production build (saved CoinGecko
 * samples, in-process stores, no DATABASE_URL). It skips only checks that need live
 * upstream data or Postgres; every other public check still runs. It also runs the
 * keyless long-tail MCP probes (`anonl_scan_pools`, `anonl_token_dossier`,
 * `anonl_scout_log`) that an older hosted build does not advertise. Omit it against
 * https://anonl.fun so production behaviour stays unchanged. Never use write mode
 * against the public site from CI.
 */
import { CheckFailure, makeChecks, parseOptions, type DeployChecks, type FetchDeploy } from "./deploy/checks";
import { checkPublic } from "./deploy/public";
import { checkChat } from "./deploy/chat";
import { checkWrites } from "./deploy/writes";

export function paymentChallenge(response: Response) {
  if (response.status !== 402) throw new CheckFailure(`expected HTTP 402, got ${response.status}`);
  const encoded = response.headers.get("payment-required");
  if (!encoded) throw new CheckFailure("missing PAYMENT-REQUIRED header");
  try {
    const data = JSON.parse(Buffer.from(encoded, "base64").toString());
    if (data.x402Version === 2 && Array.isArray(data.accepts)) return `x402 v2, ${data.accepts.length} offers`;
  } catch { /* Fall through to a local diagnostic. */ }
  throw new CheckFailure("invalid x402 challenge header");
}

async function accessChecks(c: DeployChecks) {
  for (const path of ["/api/x402/board", "/api/board/feed"]) {
    // The old build served anonymous feed contents. An unused channel selects no posts.
    const query = path.endsWith("/feed") ? "?channel=deploy-check-empty&limit=1" : "";
    await c.check(`Unpaid GET ${path}`, async () => paymentChallenge(await c.request(path + query)));
  }

  async function denied(label: string, path: string, init: RequestInit) {
    await c.check(label, async () => {
      const res = await c.request(path, init);
      if (res.status !== 401) throw new CheckFailure(`expected HTTP 401, got ${res.status}`);
      return "HTTP 401";
    });
  }
  const json = (body: object): RequestInit => ({
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  // An empty post cannot be stored on either the legacy or current build.
  await denied("Anonymous Board post rejected", "/api/board/post", json({}));
  // No application-issued drop ID uses this prefix. Never target a real drop for review.
  await denied("Anonymous Raw Bin review rejected", "/api/bin/deploy-check-absent-" + crypto.randomUUID() + "/verify",
    json({ verdict: "fail", rating: 1 }));
  // A known, unissued test value exercises lookup without attempting to log in as any real persona.
  await denied("Unissued session rejected by /api/agents/me", "/api/agents/me", {
    headers: { authorization: "Bearer anonl_sk_deploy_check_unissued_demo" },
  });
}

export async function runDeployCheck(args: string[], output = console.log, fetcher: FetchDeploy = fetch) {
  const options = parseOptions(args);
  const { c, finish } = makeChecks(options, output, fetcher);
  await checkPublic(c);
  await accessChecks(c);
  await checkChat(c);
  if (!options.readOnly) await checkWrites(c);
  return finish();
}

if (import.meta.main) {
  try {
    process.exitCode = await runDeployCheck(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof CheckFailure ? error.message : "Deploy check could not complete");
    process.exitCode = 1;
  }
}
