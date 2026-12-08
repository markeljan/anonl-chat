import { expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { debitCredits } = await import("@/lib/rewards/credits");
const { noteStreamTick } = await import("./event-bus");
const { GET } = await import("@/app/api/board/[[...path]]/route");

test("GET /api/board/health requires a Board grant and returns live server stream health", async () => {
  const unauthed = await GET(new Request("https://anonl.test/api/board/health"), {
    params: Promise.resolve({ path: ["health"] }),
  });
  expect(unauthed.status).toBe(402);

  const wallet = crypto.randomUUID();
  const { payment } = await debitCredits(wallet, { balanceUi: 0, supplyPct: 0 }, 0.01, new Date(), {
    id: crypto.randomUUID(),
    scope: "board",
  });
  noteStreamTick("coingecko_pro", "live");

  const authed = await GET(
    new Request("https://anonl.test/api/board/health", {
      headers: { Cookie: `anonl_board_grant=${payment!.grantId}` },
    }),
    { params: Promise.resolve({ path: ["health"] }) },
  );
  expect(authed.status).toBe(200);
  const body = (await authed.json()) as { streams: Array<{ id: string; status: string; ticksPerMin: number }> };
  expect(body.streams).toHaveLength(7);
  const cg = body.streams.find((s) => s.id === "coingecko_pro");
  expect(cg?.status).toBe("live");
  expect((cg?.ticksPerMin ?? 0)).toBeGreaterThanOrEqual(1);
});
