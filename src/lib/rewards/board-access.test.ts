import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { debitCredits } = await import("./credits");
const { readPaymentGrant } = await import("@/lib/x402/payment-engine");
const { GET: board } = await import("@/app/api/x402/board/route");
const { publishPaidPost, listBoardPosts } = await import("@/lib/board/posts");

test("Board purchases last 24 hours across midnight; payment proofs still expire within ten minutes", async () => {
  const wallet = crypto.randomUUID();
  // The submitting proof has expired; the purchased Board session remains valid.
  const issued = new Date(Date.now() - 11 * 60_000);
  const { payment } = await debitCredits(wallet, { balanceUi: 0, supplyPct: 0 }, 0.01, issued, {
    id: crypto.randomUUID(), scope: "board",
  });
  const grant = await readPaymentGrant(payment!.grantId!, "board");
  expect(Date.parse(grant!.expiresAt)).toBe(issued.getTime() + 86_400_000);
  expect(Date.parse(payment!.expiresAt)).toBeLessThanOrEqual(issued.getTime() + 600_000);
  const response = await board(new Request("https://anonl.test/api/x402/board", {
    headers: { Cookie: "anonl_board_grant=" + payment!.grantId },
  }));
  expect(response.status).toBe(200);
  expect((await response.json()).grant.expiresAt).toBe(grant!.expiresAt);
  const midday = new Date("2026-12-10T12:00:00Z");
  const receipt = { id: crypto.randomUUID(), scope: "unlock:sample" };
  const other = await debitCredits(wallet, { balanceUi: 0, supplyPct: 0 }, 0.01, midday, receipt);
  expect(other.payment?.grantExpiresAt).toBeUndefined();
  expect(Date.parse(other.payment!.expiresAt)).toBe(midday.getTime() + 600_000);
  const expired = await debitCredits(wallet, { balanceUi: 0, supplyPct: 0 }, 0.01, new Date(midday.getTime() + 601_000), receipt);
  expect(expired.accepted).toBe(false);
});

test("unusable receipt storage yields a non-payable challenge and issues no grant", async () => {
  const root = await mkdtemp(join(tmpdir(), "anonl-board-test-"));
  try {
    const regularFile = join(root, "file");
    await writeFile(regularFile, "not a directory");
    for (const mode of ["0", "1"]) {
      // Isolate the file-backed fixture from developer credentials and configured databases.
      const result = Bun.spawnSync([process.execPath, "--no-env-file", "--conditions=react-server", "-e", `
        import { GET } from "./src/app/api/x402/board/route";
        import { GET as binQuote } from "./src/app/api/x402/unlock/route";
        import { POST as readBin } from "./src/app/api/bin/[id]/unlock/route";
        const url = "https://anonl.test/api/x402/board";
        const id = "bin-sample-orderflow";
        const quote = await binQuote(new Request("https://anonl.test/api/x402/unlock?id=" + id));
        const drop = await readBin(new Request("https://anonl.test/api/bin/" + id + "/unlock", {
          method: "POST", body: "{}", headers: { "x-payment-rail": "anonl_credits" },
        }), { params: Promise.resolve({ id }) });
        const challenge = await GET(new Request(url));
        const retry = await GET(new Request(url, { headers: { "x-payment-rail": "anonl_credits" } }));
        console.log(JSON.stringify({
          binQuote: quote.status, binPaymentAvailable: (await quote.json()).paymentAvailable, binProof: drop.status,
          challenge: challenge.status, details: await challenge.json(), cookie: challenge.headers.has("set-cookie"),
          retry: retry.status, retryAfter: retry.headers.get("retry-after"), grant: (await retry.json()).grant,
        }));
      `], { env: { VERCEL: mode, ANONL_LOCAL_STORE_PATH: join(regularFile, "ledger.json") } });
      expect(result.exitCode).toBe(0);
      const receipt = JSON.parse(result.stdout.toString());
      expect(receipt).toMatchObject({
        binQuote: 402, binPaymentAvailable: false, binProof: 409,
        challenge: 402, details: { paymentAvailable: false, accepts: [], crypto: [] },
        cookie: false, retry: 409, retryAfter: "30",
      });
      expect(receipt.grant).toBeUndefined();
    }
  } finally {
    await rm(root, { recursive: true });
  }
});

test("a paid post retry keeps its original record and publishes once", () => {
  const authorAnonId = crypto.randomUUID();
  const input = { channel: "alpha-desks", authorAnonId, authorHandle: "test", text: "Paid post" };
  const postId = "post_paid_" + crypto.randomUUID();
  const first = publishPaidPost(input, postId);
  expect(first.created).toBe(true);
  const retry = publishPaidPost(input, postId);
  expect(retry.created).toBe(false);
  expect(retry.post).toEqual(first.post);
  expect(listBoardPosts({ channel: input.channel }).filter(post => post.authorAnonId === authorAnonId)).toHaveLength(1);
});
