#!/usr/bin/env bun
/**
 * Seeded #rwa-stocks card after a room switch: the label above the card and its figures change together.
 *
 * Would have caught PR #86 at 9606c96: switching from #solana-trenches to #rwa-stocks on a keyed
 * server turned the label to "live CoinGecko data" while the card still showed the saved $41.03.
 *
 * Seam: its own production `next start` with a dummy `COINGECKO_API_KEY` (not a secret) so the app
 * believes a key is set and the browser sends GET /api/rwa/circle-internet-group on the switch.
 * The browser side of that GET (and /api/rwa/nvidia, /api/cg-live/**) is stubbed with `page.route`.
 * Server-side CoinGecko calls go to a loopback sink via `COINGECKO_PRO_BASE_URL` (honoured for
 * loopback only), so nothing reaches pro-api.coingecko.com. The keyless `bun run qa` server is untouched.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { captureQaFailure, launch } from "./browser.mjs";
import { allocateLoopbackPort, startKeylessProductionServer } from "../keyless-server.ts";

const STUB_PRICE = 99.97;
const STUB_PRICE_LABEL = "$99.97";
const SAMPLE_PRICE_LABEL = "$41.03";
const NVDA_STUB_PRICE_LABEL = "$123.45";
const LIVE_LABEL = "Seeded room card · live CoinGecko data";
const SAVED_LABEL = "Saved room sample";
const DUMMY_KEY = "qa-dummy-not-a-key";
/** Hold the stubbed answer so the sample is on screen for a while before the live snapshot lands. */
const STUB_DELAY_MS = 700;

function snapshot({ assetId, name, symbol, price, freshness }) {
  const token = {
    id: `${assetId}-xstock`,
    issuer: "xStocks",
    symbol: `${symbol}X`,
    chains: ["solana"],
    solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    marketCapUsd: 90_000_000,
    priceUsd: price,
    dupSymbol: false,
  };
  return {
    assetId,
    name,
    symbol,
    assetClass: "stock",
    issuerCount: 3,
    totalMarketCapUsd: 120_000_000,
    priceUsd: price,
    change24hPct: 1.25,
    nyseSplit: {
      regularSessionReturnPct: 0.4,
      offHoursReturnPct: 0.2,
      totalReturnPct: 0.6,
      regularHoursCount: 10,
      offHoursCount: 20,
      windowDays: 30,
      computedNote: "App-computed from CoinGecko hourly market chart — not a CoinGecko field",
    },
    solTokens: [token],
    solPools: [],
    recentTrades: [],
    chartSeries: [],
    tokens: [token],
    dataFreshness: freshness,
    attribution: { provider: "CoinGecko", url: "https://www.coingecko.com", sourceLabel: "Data by CoinGecko API" },
  };
}

const crcl = (freshness, price = STUB_PRICE) =>
  snapshot({ assetId: "circle-internet-group", name: "Circle Internet Group", symbol: "CRCL", price, freshness });

async function stubRoutes(page, mode) {
  await page.route("**/api/rwa/circle-internet-group", async (route) => {
    await new Promise((r) => setTimeout(r, STUB_DELAY_MS));
    if (mode === "fail") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false }) });
      return;
    }
    const body = mode === "live" ? crcl("live") : crcl("saved_sample", 41.03);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/rwa/nvidia", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(snapshot({ assetId: "nvidia", name: "NVIDIA", symbol: "NVDA", price: 123.45, freshness: "live" })),
    }),
  );
  // Tape idle (no mint, live freshness) so it never relabels the figures.
  await page.route("**/api/cg-live/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ solanaMint: null, trades: [], dataFreshness: "live", tokenListFreshness: "live" }),
    }),
  );
}

/** Records (label, price) on every DOM mutation and every animation frame from the moment it starts. */
function installSampler() {
  window.__rwaSamples = [];
  window.__startRwaSampling = () => {
    const read = (via) => {
      const label = document.querySelector('[data-testid="seeded-card-label"]');
      const price = label?.parentElement?.querySelector('[data-testid="rwa-spot-price"]');
      window.__rwaSamples.push({ via, label: label?.textContent?.trim() ?? null, price: price?.textContent?.trim() ?? null });
    };
    new MutationObserver(() => read("mutation")).observe(document.body, { subtree: true, childList: true, characterData: true });
    const frame = () => {
      read("frame");
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  };
}

async function openRwaStocks(page, width) {
  if (width < 1024) await page.getByRole("tab", { name: /^Rooms/ }).click();
  await page.getByRole("button", { name: /#rwa-stocks/ }).click();
  if (width < 1024 && (await page.getByRole("tab", { name: /^Chat/ }).getAttribute("aria-selected")) !== "true") {
    await page.getByRole("tab", { name: /^Chat/ }).click();
  }
}

async function readCard(page) {
  return page.evaluate(() => {
    const label = document.querySelector('[data-testid="seeded-card-label"]');
    const holder = label?.parentElement;
    return {
      label: label?.textContent?.trim() ?? "",
      price: holder?.querySelector('[data-testid="rwa-spot-price"]')?.textContent?.trim() ?? "",
      card: holder?.textContent ?? "",
    };
  });
}

function startSink() {
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(503, { "content-type": "application/json" });
    res.end("{}");
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({ hits, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }),
    ),
  );
}

const CASES = [1280, 390].flatMap((width) =>
  ["live", "fail", "saved_sample"].map((mode) => ({ width, height: width === 390 ? 844 : 800, mode })),
);

let server;
const sink = await startSink();
const browser = await launch();
try {
  const port = await allocateLoopbackPort();
  server = await startKeylessProductionServer(port, {
    COINGECKO_API_KEY: DUMMY_KEY,
    COINGECKO_PRO_BASE_URL: `${sink.origin}/api/v3`,
  });

  for (const { width, height, mode } of CASES) {
    const where = `${width}px ${mode}`;
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    const consoleErrors = [];
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
    page.on("pageerror", (e) => consoleErrors.push(String(e)));
    await page.addInitScript(installSampler);
    await stubRoutes(page, mode);
    await page.goto(server.base);
    await page.getByRole("textbox", { name: /slash command/ }).waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});

    let rwaRequests = 0;
    page.on("request", (r) => r.url().includes("/api/rwa/circle-internet-group") && rwaRequests++);
    const rwa = page.waitForResponse((r) => r.url().includes("/api/rwa/circle-internet-group"));
    await page.evaluate(() => window.__startRwaSampling());
    const errorsBeforeSwitch = consoleErrors.length;
    await openRwaStocks(page, width);
    const res = await rwa;
    assert.equal(res.status(), mode === "fail" ? 500 : 200, `${where}: stub status`);

    if (mode === "live") {
      await page.getByTestId("seeded-card-label").filter({ hasText: LIVE_LABEL }).waitFor({ timeout: 8_000 });
    }
    await page.waitForTimeout(1_000);
    const end = await readCard(page);
    const samples = await page.evaluate(() => window.__rwaSamples);
    const rwaSamples = samples.filter((s) => s.price);
    assert.ok(rwaSamples.length > 10, `${where}: sampled the RWA card (${rwaSamples.length} samples)`);
    assert.ok(rwaSamples.some((s) => s.price === SAMPLE_PRICE_LABEL), `${where}: the sample was on screen before the stub answered`);
    const liar = rwaSamples.find((s) => /live/i.test(s.label) && s.price === SAMPLE_PRICE_LABEL);
    assert.equal(liar, undefined, `${where}: label said live while the card still showed the sample ${SAMPLE_PRICE_LABEL}`);
    const notes = [];

    if (mode === "live") {
      assert.equal(end.label, LIVE_LABEL, `${where}: label ends live`);
      assert.equal(end.price, STUB_PRICE_LABEL, `${where}: card ends on the live price`);
      assert.doesNotMatch(end.card, /\$41\.03/, `${where}: sample price is gone from the card`);
      // A visitor's NVDA tab inside the card still works and the label follows the card.
      await page.getByRole("tab", { name: "NVDA" }).click();
      await page.getByTestId("seeded-card-label").locator("..").getByTestId("rwa-spot-price").filter({ hasText: NVDA_STUB_PRICE_LABEL }).waitFor();
      const nvda = await readCard(page);
      assert.equal(nvda.label, LIVE_LABEL, `${where}: NVDA tab keeps a truthful live label`);
      assert.match(nvda.card, /NVIDIA \(NVDA\)/, `${where}: NVDA tab shows NVIDIA`);
      notes.push(`NVDA ${nvda.price}`);
    } else {
      assert.equal(end.label, SAVED_LABEL, `${where}: label stays saved`);
      assert.equal(end.price, SAMPLE_PRICE_LABEL, `${where}: card keeps the sample price`);
      assert.ok(rwaSamples.every((s) => !/live/i.test(s.label)), `${where}: label never says live`);
      assert.doesNotMatch(end.card, /could not load|try again|error/i, `${where}: no error on the card`);
    }
    assert.equal(rwaRequests, 1, `${where}: exactly one GET /api/rwa/circle-internet-group`);
    const switchErrors = consoleErrors.slice(errorsBeforeSwitch);
    const unexpected = switchErrors.filter(
      (t) => !(mode === "fail" && /Failed to load resource: the server responded with a status of 500/.test(t)),
    );
    assert.deepEqual(unexpected, [], `${where}: no console errors beyond the failed request`);
    if (mode === "fail") assert.equal(switchErrors.length, 1, `${where}: the 500 logs exactly one failed-resource line`);
    console.log(`PASS rwa seeded switch ${where}: "${end.label}" ${end.price} · ${rwaSamples.length} samples${notes.length ? ` · ${notes.join(" · ")}` : ""}`);
    await ctx.close();
  }
  console.log(`PASS rwa seeded switch: server-side CoinGecko calls stayed on loopback (${sink.hits.length} to the local sink)`);
} catch (error) {
  await captureQaFailure("rwa-seeded-switch");
  throw error;
} finally {
  await browser.close();
  await server?.stop();
  await sink.close();
}
