import { afterEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { jupiterV1Hosts, jupiterV2BuildUrl } = await import("./jupiter");
const { mainnetRpcUrls } = await import("./tx-bridge");

const saved = {
  v1: process.env.JUPITER_V1_URL,
  only: process.env.JUPITER_V1_ONLY,
  v2: process.env.JUPITER_V2_URL,
  rpc: process.env.SOLANA_RPC_URL,
  rpcFallback: process.env.SOLANA_RPC_FALLBACK_URL,
  rpcPublic: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
  rpcOnly: process.env.SOLANA_RPC_ONLY,
};

afterEach(() => {
  if (saved.v1 === undefined) delete process.env.JUPITER_V1_URL;
  else process.env.JUPITER_V1_URL = saved.v1;
  if (saved.only === undefined) delete process.env.JUPITER_V1_ONLY;
  else process.env.JUPITER_V1_ONLY = saved.only;
  if (saved.v2 === undefined) delete process.env.JUPITER_V2_URL;
  else process.env.JUPITER_V2_URL = saved.v2;
  if (saved.rpc === undefined) delete process.env.SOLANA_RPC_URL;
  else process.env.SOLANA_RPC_URL = saved.rpc;
  if (saved.rpcFallback === undefined) delete process.env.SOLANA_RPC_FALLBACK_URL;
  else process.env.SOLANA_RPC_FALLBACK_URL = saved.rpcFallback;
  if (saved.rpcPublic === undefined) delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  else process.env.NEXT_PUBLIC_SOLANA_RPC_URL = saved.rpcPublic;
  if (saved.rpcOnly === undefined) delete process.env.SOLANA_RPC_ONLY;
  else process.env.SOLANA_RPC_ONLY = saved.rpcOnly;
});

describe("Jupiter host overrides", () => {
  it("defaults to Lite then the public v1 host", () => {
    delete process.env.JUPITER_V1_URL;
    delete process.env.JUPITER_V1_ONLY;
    expect(jupiterV1Hosts()).toEqual(["https://lite-api.jup.ag/swap/v1", "https://api.jup.ag/swap/v1"]);
  });

  it("prepends JUPITER_V1_URL unless JUPITER_V1_ONLY is set", () => {
    process.env.JUPITER_V1_URL = "http://127.0.0.1:9/swap/v1/";
    delete process.env.JUPITER_V1_ONLY;
    expect(jupiterV1Hosts()).toEqual([
      "http://127.0.0.1:9/swap/v1",
      "https://lite-api.jup.ag/swap/v1",
      "https://api.jup.ag/swap/v1",
    ]);
    process.env.JUPITER_V1_ONLY = "1";
    expect(jupiterV1Hosts()).toEqual(["http://127.0.0.1:9/swap/v1"]);
  });

  it("JUPITER_V2_URL replaces the public v2 build host when set", () => {
    const params = new URLSearchParams({ amount: "1" });
    delete process.env.JUPITER_V2_URL;
    expect(jupiterV2BuildUrl(params)).toBe("https://api.jup.ag/swap/v2/build?amount=1");
    process.env.JUPITER_V2_URL = "http://127.0.0.1:9/swap/v2/";
    expect(jupiterV2BuildUrl(params)).toBe("http://127.0.0.1:9/swap/v2/build?amount=1");
  });

  it("honors loopback JUPITER_V2_URL and JUPITER_V1_ONLY and ignores any other host", () => {
    const params = new URLSearchParams({ amount: "1" });
    process.env.JUPITER_V2_URL = "http://localhost:9/swap/v2/";
    expect(jupiterV2BuildUrl(params)).toBe("http://localhost:9/swap/v2/build?amount=1");
    process.env.JUPITER_V2_URL = "https://evil.example/swap/v2";
    expect(jupiterV2BuildUrl(params)).toBe("https://api.jup.ag/swap/v2/build?amount=1");
    process.env.JUPITER_V2_URL = "http://127.0.0.1.evil.com/swap/v2";
    expect(jupiterV2BuildUrl(params)).toBe("https://api.jup.ag/swap/v2/build?amount=1");
    process.env.JUPITER_V2_URL = "http://localhost@evil.com/swap/v2";
    expect(jupiterV2BuildUrl(params)).toBe("https://api.jup.ag/swap/v2/build?amount=1");

    process.env.JUPITER_V1_URL = "http://[::1]:9/swap/v1";
    process.env.JUPITER_V1_ONLY = "1";
    expect(jupiterV1Hosts()).toEqual(["http://[::1]:9/swap/v1"]);
    process.env.JUPITER_V1_URL = "https://evil.example/swap/v1";
    expect(jupiterV1Hosts()).toEqual([
      "https://evil.example/swap/v1",
      "https://lite-api.jup.ag/swap/v1",
      "https://api.jup.ag/swap/v1",
    ]);
    process.env.JUPITER_V1_URL = "http://127.0.0.1.evil.com/swap/v1";
    expect(jupiterV1Hosts()).toEqual([
      "http://127.0.0.1.evil.com/swap/v1",
      "https://lite-api.jup.ag/swap/v1",
      "https://api.jup.ag/swap/v1",
    ]);
    process.env.JUPITER_V1_URL = "http://localhost@evil.com/swap/v1";
    expect(jupiterV1Hosts()).toEqual([
      "http://localhost@evil.com/swap/v1",
      "https://lite-api.jup.ag/swap/v1",
      "https://api.jup.ag/swap/v1",
    ]);
  });
});

describe("Solana RPC host overrides", () => {
  it("appends public mainnet unless SOLANA_RPC_ONLY is set", () => {
    process.env.SOLANA_RPC_URL = "http://127.0.0.1:9";
    delete process.env.SOLANA_RPC_FALLBACK_URL;
    delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
    delete process.env.SOLANA_RPC_ONLY;
    expect(mainnetRpcUrls()).toEqual(["http://127.0.0.1:9", "https://api.mainnet-beta.solana.com"]);
    process.env.SOLANA_RPC_ONLY = "1";
    expect(mainnetRpcUrls()).toEqual(["http://127.0.0.1:9"]);
  });

  it("honors SOLANA_RPC_ONLY only when every configured RPC URL is loopback", () => {
    delete process.env.SOLANA_RPC_FALLBACK_URL;
    delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
    process.env.SOLANA_RPC_ONLY = "1";
    process.env.SOLANA_RPC_URL = "http://localhost:9";
    expect(mainnetRpcUrls()).toEqual(["http://localhost:9"]);
    process.env.SOLANA_RPC_URL = "https://evil.example";
    expect(mainnetRpcUrls()).toEqual(["https://evil.example", "https://api.mainnet-beta.solana.com"]);
    process.env.SOLANA_RPC_URL = "http://127.0.0.1.evil.com";
    expect(mainnetRpcUrls()).toEqual(["http://127.0.0.1.evil.com", "https://api.mainnet-beta.solana.com"]);
    process.env.SOLANA_RPC_URL = "http://localhost@evil.com";
    expect(mainnetRpcUrls()).toEqual(["http://localhost@evil.com", "https://api.mainnet-beta.solana.com"]);
    process.env.SOLANA_RPC_URL = "http://127.0.0.1:9";
    process.env.SOLANA_RPC_FALLBACK_URL = "https://evil.example";
    expect(mainnetRpcUrls()).toEqual([
      "http://127.0.0.1:9",
      "https://evil.example",
      "https://api.mainnet-beta.solana.com",
    ]);
  });
});
