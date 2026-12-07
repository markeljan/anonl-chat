#!/usr/bin/env bun
/**
 * Local stand-in for CoinGecko Pro, Jupiter Swap, and Solana JSON-RPC.
 *
 * Modes (global or per pathname): ok, 429, 500, hang, reset, malformed, empty, 401, 403.
 *
 *   bun --no-env-file scripts/qa/fault-upstream.mjs [--port 0]
 *   PUT /_control  { "mode": "429" } or { "mode": "hang", "path": "/api/v3/onchain/pools/megafilter" }
 *   GET /_control
 *   GET /_stats
 *   DELETE /_stats
 *   GET /_health
 *
 * Never talks to the public CoinGecko, Jupiter, or Solana hosts. Never prints API keys.
 */
import { createServer } from "node:http";

export const FAULT_MODES = ["ok", "429", "500", "hang", "reset", "malformed", "empty", "401", "403"];
export const HANG_MS = 20_000;
export const RETRY_AFTER_SECONDS = 12;

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WIF_POOL = "EP2ib6dYdEeqD8MfE2asahJsxyN6jo37RpwLHtgPEfm";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp111111111111";

function nowIso() {
  return new Date().toISOString();
}

function json(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    ...extraHeaders,
  });
  res.end(payload);
}

function wifPool() {
  return {
    id: `solana_${WIF_POOL}`,
    type: "pool",
    attributes: {
      address: WIF_POOL,
      name: "WIF / SOL",
      pool_created_at: "2026-12-01T12:00:00Z",
      base_token_price_usd: "0.11209",
      quote_token_price_usd: "55.51",
      fdv_usd: "112000000",
      market_cap_usd: "111500000",
      reserve_in_usd: "84000.00",
      volume_usd: { h1: "12000", h24: "50000" },
      price_change_percentage: { h1: "1.2", h24: "-17.92" },
    },
    relationships: {
      base_token: { data: { id: `solana_${WIF}`, type: "token" } },
      quote_token: { data: { id: `solana_${SOL}`, type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  };
}

function includedTokens() {
  return [
    { id: `solana_${WIF}`, type: "token", attributes: { address: WIF, symbol: "WIF", name: "dogwifhat" } },
    { id: `solana_${SOL}`, type: "token", attributes: { address: SOL, symbol: "SOL", name: "Wrapped SOL" } },
    { id: `solana_${USDC}`, type: "token", attributes: { address: USDC, symbol: "USDC", name: "USD Coin" } },
    { id: "raydium", type: "dex", attributes: { name: "Raydium" } },
  ];
}

function tokenInfo(mint) {
  const known = mint === WIF;
  return {
    data: {
      id: `solana_${mint}`,
      type: "token",
      attributes: {
        address: mint,
        name: known ? "dogwifhat" : "Fault Drill Token",
        symbol: known ? "WIF" : "DRILL",
        decimals: 6,
        gt_score: 72.4,
        mint_authority: "no",
        freeze_authority: "no",
        holders: { count: 12345, distribution_percentage: { top_10: "22.5" } },
      },
    },
  };
}

function marketChart() {
  const now = Date.now();
  const prices = [];
  for (let i = 0; i < 24; i++) {
    prices.push([now - (23 - i) * 3600_000, 55.51 * (1 + (i - 12) * 0.002)]);
  }
  return { prices, market_caps: [], total_volumes: [] };
}

function rwaId(id) {
  return {
    id,
    name: id.replace(/-/g, " "),
    symbol: id.slice(0, 4).toUpperCase(),
    asset_type: "stock",
    tokens: [],
    tokenized_market_data: {
      current_price: 41.03,
      price_change_percentage_24h: -9.07,
      market_cap: 260468491,
      total_volume: 12000000,
    },
  };
}

function rwaMarkets() {
  return [
    {
      id: "circle-internet-group",
      name: "Circle Internet Group",
      symbol: "crcl",
      asset_type: "stock",
      image: "",
      tokenized_market_data: {
        current_price: 41.03,
        price_change_percentage_24h: -9.07,
        market_cap: 260468491,
        total_volume: 12000000,
      },
    },
  ];
}

function news() {
  return [
    {
      author: "Fault drill",
      image: "",
      posted_at: nowIso(),
      related_coin_ids: ["solana"],
      source_name: "CoinGecko News",
      title: "Fault-injected live news item",
      type: "news",
      url: "https://www.coingecko.com/en/news",
    },
  ];
}

function trending() {
  return {
    categories: [],
    nfts: [],
    coins: [
      {
        item: {
          id: "solana",
          coin_id: 4128,
          name: "Solana",
          symbol: "sol",
          score: 0,
          slug: "solana",
          data: { price_change_percentage_24h: { usd: -1.2 }, market_cap: "32B", total_volume: "2B" },
        },
      },
    ],
  };
}

function coinMarkets() {
  return [
    {
      id: "solana",
      symbol: "sol",
      name: "Solana",
      image: "",
      current_price: 55.51,
      market_cap: 32896200767,
      total_volume: 412890340,
      price_change_percentage_24h: -14.13,
    },
  ];
}

function okCoinGecko(pathname, search) {
  const path = pathname.replace(/^\/api\/v3\/?/, "/").replace(/\/+$/, "") || "/";
  if (path === "/ping") return { gecko_says: "ok" };
  if (path === "/news") return news();
  if (path === "/search/trending") return trending();
  if (path === "/coins/top_gainers_losers") return { top_gainers: [], top_losers: [] };
  if (path === "/coins/markets") return coinMarkets();
  if (path === "/onchain/pools/megafilter") return { data: [wifPool()], included: includedTokens() };
  if (path === "/rwas/issuers" || path === "/rwas/issuers/list") return [{ id: "circle", name: "Circle" }];
  if (path === "/rwas/markets") return rwaMarkets();

  const tokenInfoMatch = path.match(/^\/onchain\/networks\/solana\/tokens\/([^/]+)\/info$/);
  if (tokenInfoMatch) return tokenInfo(tokenInfoMatch[1]);

  const tokenPoolsMatch = path.match(/^\/onchain\/networks\/solana\/tokens\/([^/]+)\/pools$/);
  if (tokenPoolsMatch) return { data: [wifPool()], included: includedTokens() };

  const tokenTradesMatch = path.match(/^\/onchain\/networks\/solana\/tokens\/([^/]+)\/trades$/);
  if (tokenTradesMatch) {
    return {
      data: [
        {
          id: "solana_trade_1",
          type: "trade",
          attributes: {
            block_timestamp: nowIso(),
            tx_hash: "5FaultDrillTrade111111111111111111111111111111111111111111111",
            kind: "buy",
            volume_in_usd: "120.5",
            from_token_amount: "2.1",
            to_token_amount: "18.4",
          },
        },
      ],
    };
  }

  const ohlcvMatch = path.match(/^\/onchain\/networks\/solana\/pools\/[^/]+\/ohlcv\//);
  if (ohlcvMatch) {
    const now = Date.now() / 1000;
    return { data: { attributes: { ohlcv_list: [[now - 3600, 0.11, 0.12, 0.10, 0.112, 1000]] } } };
  }

  const marketChartMatch = path.match(/^\/coins\/[^/]+\/market_chart$/);
  if (marketChartMatch) return marketChart();

  const coinMatch = path.match(/^\/coins\/([^/]+)$/);
  if (coinMatch) {
    return {
      id: coinMatch[1],
      name: coinMatch[1],
      symbol: coinMatch[1].slice(0, 4),
      market_data: { current_price: { usd: 55.51 }, price_change_percentage_24h: -1.2 },
    };
  }

  const rwaChart = path.match(/^\/rwas\/([^/]+)\/market_chart$/);
  if (rwaChart) return marketChart();

  const rwaTickers = path.match(/^\/rwas\/([^/]+)\/tickers$/);
  if (rwaTickers) return { tickers: [] };

  const rwaIdMatch = path.match(/^\/rwas\/([^/]+)$/);
  if (rwaIdMatch) return rwaId(rwaIdMatch[1]);

  if (path.startsWith("/onchain/")) return { data: [], included: [] };
  return { data: [], query: search };
}

function okJupiter(url) {
  const inputMint = url.searchParams.get("inputMint") || SOL;
  const outputMint = url.searchParams.get("outputMint") || USDC;
  const inAmount = url.searchParams.get("amount") || "500000000";
  if (url.pathname.endsWith("/quote") || url.pathname.includes("/quote")) {
    return {
      inputMint,
      outputMint,
      inAmount,
      outAmount: "41234567",
      priceImpactPct: "0.0002745875815112629",
      routePlan: [{ swapInfo: { label: "FaultDrill" } }],
    };
  }
  return { ok: true };
}

function okRpc(body) {
  const id = body && typeof body === "object" ? body.id ?? 1 : 1;
  const method = body && typeof body === "object" ? body.method : "";
  let result = null;
  if (method === "getGenesisHash") result = MAINNET_GENESIS;
  else if (method === "getLatestBlockhash") {
    result = { value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 } };
  } else if (method === "getTokenSupply") {
    result = { value: { amount: "0", decimals: 9, uiAmount: 0, uiAmountString: "0" } };
  } else if (method === "getAccountInfo") {
    result = { value: { owner: TOKEN_PROGRAM, data: ["", "base64"] } };
  } else {
    result = null;
  }
  return { jsonrpc: "2.0", id, result };
}

export function createFaultUpstream(options = {}) {
  const hangMs = options.hangMs ?? HANG_MS;
  let globalMode = "ok";
  const pathModes = new Map();
  const stats = { total: 0, byPath: {}, byMode: {}, hits: [] };
  const pendingHangs = new Set();

  function record(pathname, mode) {
    stats.total += 1;
    stats.byPath[pathname] = (stats.byPath[pathname] ?? 0) + 1;
    stats.byMode[mode] = (stats.byMode[mode] ?? 0) + 1;
    if (stats.hits.length < 400) stats.hits.push({ path: pathname, mode, at: Date.now() });
  }

  function modeFor(pathname) {
    return pathModes.get(pathname) || globalMode;
  }

  function applyFault(req, res, mode, pathname, sendOk) {
    record(pathname, mode);
    if (mode === "reset") {
      req.socket.destroy();
      return;
    }
    if (mode === "hang") {
      const timer = setTimeout(() => {
        pendingHangs.delete(timer);
        if (!res.writableEnded) json(res, 200, { data: [] });
      }, hangMs);
      pendingHangs.add(timer);
      req.on("close", () => {
        clearTimeout(timer);
        pendingHangs.delete(timer);
      });
      return;
    }
    if (mode === "malformed") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"data":[');
      return;
    }
    if (mode === "empty") {
      json(res, 200, { data: [] });
      return;
    }
    if (mode === "429") {
      json(res, 429, { error: "rate limited" }, { "retry-after": String(RETRY_AFTER_SECONDS) });
      return;
    }
    if (mode === "500") {
      json(res, 500, { error: "upstream" });
      return;
    }
    if (mode === "401" || mode === "403") {
      json(res, Number(mode), { error: "not on plan" });
      return;
    }
    sendOk();
  }

  function readBody(req) {
    return new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", () => resolve(""));
    });
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,PUT,DELETE,POST,OPTIONS",
        "access-control-allow-headers": "content-type,x-cg-pro-api-key,x-api-key",
      });
      res.end();
      return;
    }

    if (pathname === "/_health") {
      json(res, 200, { ok: true, mode: globalMode, paths: Object.fromEntries(pathModes) });
      return;
    }
    if (pathname === "/_control") {
      if (req.method === "GET") {
        json(res, 200, { mode: globalMode, paths: Object.fromEntries(pathModes) });
        return;
      }
      if (req.method === "PUT" || req.method === "POST") {
        const raw = await readBody(req);
        let body = {};
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          json(res, 400, { error: "invalid json" });
          return;
        }
        const mode = typeof body.mode === "string" ? body.mode : "";
        if (!FAULT_MODES.includes(mode)) {
          json(res, 400, { error: "unknown mode", modes: FAULT_MODES });
          return;
        }
        if (typeof body.path === "string" && body.path.trim()) {
          pathModes.set(body.path.trim(), mode);
        } else {
          globalMode = mode;
          pathModes.clear();
        }
        json(res, 200, { mode: globalMode, paths: Object.fromEntries(pathModes) });
        return;
      }
    }
    if (pathname === "/_stats") {
      if (req.method === "DELETE") {
        stats.total = 0;
        stats.byPath = {};
        stats.byMode = {};
        stats.hits = [];
        json(res, 200, { ok: true });
        return;
      }
      json(res, 200, stats);
      return;
    }

    const mode = modeFor(pathname);
    const isSwap = pathname.startsWith("/swap");
    const isCoinGecko = pathname.startsWith("/api/v3");
    const isRpc = req.method === "POST" && !isSwap && !isCoinGecko && pathname === "/";

    if (isCoinGecko || isSwap) {
      applyFault(req, res, mode, pathname, () => {
        if (isSwap) json(res, 200, okJupiter(url));
        else json(res, 200, okCoinGecko(pathname, url.search));
      });
      return;
    }

    if (isRpc || req.method === "POST") {
      const raw = await readBody(req);
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      applyFault(req, res, mode, pathname, () => json(res, 200, okRpc(body)));
      return;
    }

    applyFault(req, res, mode, pathname, () => json(res, 200, okCoinGecko(pathname, url.search)));
  });

  function listen(port = 0, host = "127.0.0.1") {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          reject(new Error("fault upstream has no port"));
          return;
        }
        resolve({
          port: addr.port,
          origin: `http://${host}:${addr.port}`,
          host,
        });
      });
    });
  }

  function close() {
    for (const timer of pendingHangs) clearTimeout(timer);
    pendingHangs.clear();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, listen, close, stats };
}

const isMain = import.meta.main === true
  || (typeof process !== "undefined" && process.argv[1] && process.argv[1].endsWith("fault-upstream.mjs"));

if (isMain) {
  const portFlag = process.argv.indexOf("--port");
  const port = portFlag >= 0 ? Number(process.argv[portFlag + 1] || 0) : 0;
  const upstream = createFaultUpstream();
  const { origin } = await upstream.listen(Number.isFinite(port) ? port : 0);
  console.log(`fault-upstream listening on ${origin}`);
}
