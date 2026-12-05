import { expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { decodePaymentRequiredHeader } from "@x402/core/http";

mock.module("server-only", () => ({}));

const { POST: chat } = await import("@/app/api/chat/route");
const { POST: board } = await import("@/app/api/board/[[...path]]/route");
const { POST: submit } = await import("@/app/api/bin/submit/route");
const { POST: unlock } = await import("@/app/api/bin/[id]/unlock/route");
const { POST: verify } = await import("@/app/api/bin/[id]/verify/route");
const { GET: quote } = await import("@/app/api/x402/unlock/route");
const { GET: rwa } = await import("@/app/api/rwa/[assetId]/route");
const { getFeeConfig } = await import("@/lib/board/instance");
const { updateRewards } = await import("@/lib/rewards/store");

const origin = "http://localhost:3000";
function post(path: string, body: unknown) {
  return new Request(origin + path, { method: "POST", body: JSON.stringify(body) });
}
const missing = { params: Promise.resolve({ id: "missing" }) };
const boardPath = (path: string) => ({ params: Promise.resolve({ path: [path] }) });

test("board and bin reject JSON null with an error response", async () => {
  const responses = await Promise.all([
    board(post("/api/board/post", null), boardPath("post")),
    board(post("/api/board/flag", null), boardPath("flag")),
    submit(post("/api/bin/submit", null)),
    verify(post("/api/bin/missing/verify", null), missing),
    unlock(post("/api/bin/missing/unlock", null), missing),
  ]);
  for (const response of responses) {
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
});

test("chat responds with JSON validation errors before starting a stream", async () => {
  for (const body of [null, {}, { messages: [null] }, { messages: [{ role: "user", parts: [null] }] },
    { messages: [{ role: "user", parts: [{ type: "text", text: "   " }] }] }]) {
    const response = await chat(post("/api/chat", body));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
});

test("missing RWA data yields an error instead of an invented asset and issuer", async () => {
  const response = await rwa(new NextRequest(origin + "/api/rwa/no-such-stock"), {
    params: Promise.resolve({ assetId: "no-such-stock" }),
  });
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ ok: false, error: expect.any(String) });
});

test("bin quotes and unlock challenges use the listed price and a scoped grant delivers the drop", async () => {
  const submission = await submit(post("/api/bin/submit", {
    authorAnonId: "qa", title: "Priced QA drop", payload: "fixture text", unlockPriceUsd: 0.35,
  }));
  expect(submission.status).toBe(201);
  const { item } = await submission.json();
  const ctx = { params: Promise.resolve({ id: item.id as string }) };
  const path = "/api/bin/" + item.id + "/unlock";
  for (const challenge of [
    await unlock(post(path, { rail: "x402" }), ctx),
    await quote(new Request(origin + "/api/x402/unlock?id=" + item.id)),
  ]) {
    expect(challenge.status).toBe(402);
    const body = await challenge.json();
    expect(body.priceUsd).toBe(0.35);
    expect(body.payload).toBeUndefined();
    expect(decodePaymentRequiredHeader(challenge.headers.get("PAYMENT-REQUIRED")!)).toMatchObject({
      x402Version: 2, resource: { url: expect.stringContaining(item.id) },
    });
  }

  // The payment engine has already issued this scoped grant. No wallet or settlement is involved.
  const grantId = crypto.randomUUID();
  const key = "grant:" + grantId;
  await updateRewards(state => {
    state.payments[key] = {
      scope: "unlock:" + item.id, rail: "x402", payer: "test-viewer", grantId,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
  });
  try {
    const response = await unlock(post(path, { grantId }), ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ payload: "fixture text" });
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toContain("Path=" + path + ";");
    expect(setCookie).toContain("HttpOnly");
    const cookie = setCookie.split(";")[0];
    const readWithCookie = (id: string) => unlock(new Request(origin + "/api/bin/" + id + "/unlock", {
      method: "POST", body: "{}", headers: { cookie },
    }), { params: Promise.resolve({ id }) });
    expect(await (await readWithCookie(item.id)).json()).toMatchObject({ payload: "fixture text" });
    expect((await readWithCookie("bin-sample-orderflow")).status).toBe(402);
    // A Board grant includes the fixed demo drop. Privately priced drops retain their own scope.
    await updateRewards(state => { state.payments[key]!.scope = "board"; });
    const boardRequest = (id: string) => unlock(new Request(origin + "/api/bin/" + id + "/unlock", {
      method: "POST", body: "{}", headers: { cookie: "anonl_board_grant=" + grantId },
    }), { params: Promise.resolve({ id }) });
    expect((await boardRequest(item.id)).status).toBe(402);
    expect(await (await boardRequest("bin-sample-orderflow")).json()).toMatchObject({
      payload: expect.stringContaining('"sample":true'),
    });
    await updateRewards(state => { state.payments[key]!.expiresAt = new Date(0).toISOString(); });
    expect((await boardRequest("bin-sample-orderflow")).status).toBe(402);
  } finally {
    await updateRewards(state => { delete state.payments[key]; });
  }
});

test("board quotes its posting fee after the free allowance is used", async () => {
  // Posting now requires an agent session key; the author (and so the free-post gate) is the
  // agent that key belongs to.
  const { registerAgent } = await import("@/lib/agents/registry");
  const { sessionApiKey } = registerAgent({ framework: "custom" });
  const authed = (body: unknown) => new Request(origin + "/api/board/post", {
    method: "POST", body: JSON.stringify(body), headers: { authorization: "Bearer " + sessionApiKey },
  });
  const { promoFreePostLimit, dynamicSpamBaseFeeUsd } = getFeeConfig();
  for (let i = 0; i < promoFreePostLimit; i++) {
    const response = await board(authed({ text: "Test post" }), boardPath("post"));
    expect(response.status).toBe(201);
  }
  const response = await board(authed({ text: "Next post" }), boardPath("post"));
  expect(response.status).toBe(402);
  expect(decodePaymentRequiredHeader(response.headers.get("PAYMENT-REQUIRED")!)).toMatchObject({ x402Version: 2 });
  expect((await response.json()).priceUsd).toBeCloseTo(dynamicSpamBaseFeeUsd * (promoFreePostLimit + 1));
});

test("launch quote validation handles out-of-range and invalid input with a JSON 400", async () => {
  const { GET } = await import("@/app/api/launchpad/route");
  for (const suffix of ["amountUi=1e21", "amountUi=1&raisedUi=1e21", "amountUi=bad", "amountUi=1&feeBps=wrong"]) {
    const response = await GET(new NextRequest(origin + "/api/launchpad?previewQuoteAsset=SOL&" + suffix));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: expect.any(String) });
  }
});

test("launch Blinks show the requested pair and decline trading preview mints", async () => {
  const { GET, POST } = await import("@/app/api/actions/swap/route");
  const path = "/api/actions/swap?launchId=launch-crcl-gap";
  const metadata = await GET(new Request(origin + path));
  expect(metadata.status).toBe(200);
  expect(await metadata.json()).toMatchObject({ type: "action", title: "CRCL → CRCLGAP", disabled: true });
  expect((await POST(post(path, {}))).status).toBe(409);
  const missing = await GET(new Request(origin + "/api/actions/swap?launchId=missing"));
  expect(missing.status).toBe(404);
  expect(missing.headers.get("x-action-version")).toBe("2.2.1");
});

test("private Board feed and stream require a valid Board grant and stop streaming at expiry", async () => {
  const { GET: stream } = await import("@/app/api/board/stream/route");
  const feedRequest = (headers?: HeadersInit) => new Request(origin + "/api/board/feed", { headers });
  const ctx = boardPath("feed");
  expect((await board(feedRequest(), ctx)).status).toBe(402);
  expect((await stream(new Request(origin + "/api/board/stream"))).status).toBe(402);

  const grantId = crypto.randomUUID();
  const key = "grant:" + grantId;
  const headers = { cookie: "anonl_board_grant=" + grantId };
  for (const [scope, expiresAt] of [
    ["board", "unparseable"],
    ["unlock:another-entry", new Date(Date.now() + 60_000).toISOString()],
  ]) {
    await updateRewards(state => {
      state.payments[key] = { scope, rail: "x402", payer: "qa-test", grantId, expiresAt };
    });
    expect((await stream(new Request(origin + "/api/board/stream", { headers }))).status).toBe(402);
  }
  await updateRewards(state => {
    state.payments[key] = { scope: "board", rail: "x402", payer: "qa-test", grantId,
      expiresAt: new Date(Date.now() + 500).toISOString() };
  });
  try {
    const feed = await board(feedRequest(headers), ctx);
    expect(feed.status).toBe(200);
    expect((await feed.json()).messages.length).toBeGreaterThan(0);
    const response = await stream(new Request(origin + "/api/board/stream?replay=0", { headers }));
    expect(response.status).toBe(200);
    const events = await response.text();
    expect(events).toContain("event: health");
    expect(events).not.toContain("event: board");
    expect((await board(feedRequest(headers), ctx)).status).toBe(402);
  } finally {
    await updateRewards(state => { delete state.payments[key]; });
  }
});
