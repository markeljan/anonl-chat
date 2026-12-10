import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANSI, executeTerminalCommand, GUEST_EXIT_LINE, GUEST_UNLOCK_LINE } from "./terminal-commands";

const strip = (lines: string[]) =>
  lines.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).join("\n");

const fakeApi = (payload: unknown, ok = true) =>
  async () => new Response(JSON.stringify(payload), { status: ok ? 200 : 500 });

describe("terminal commands", () => {
  it("help lists the command set", async () => {
    const { lines } = await executeTerminalCommand("help");
    const text = strip(lines);
    for (const cmd of [
      "streams",
      "cg <symbol|mint>",
      "rwa <assetId>",
      "bin list",
      "bin unlock <id>",
      "blink list",
      "rewards",
      "credits",
      "ref",
      "tail on|off",
      "clear",
    ]) {
      expect(text).toContain(cmd);
    }
  });

  it("streams shows all 7 data feeds", async () => {
    const { lines } = await executeTerminalCommand("streams");
    const text = strip(lines);
    for (const id of [
      "coingecko_pro",
      "coingecko_rwa",
      "x4o2_fomo",
      "x4o2_pump",
      "x4o2_stonkfun",
      "x_alpha",
      "solana_ct",
    ]) {
      expect(text).toContain(id);
    }
    expect(text).toContain("ticks/min");
  });

  it("rwa defaults to circle-internet-group and carries CoinGecko attribution", async () => {
    const { lines } = await executeTerminalCommand(
      "rwa circle-internet-group",
      { api: fakeApi(null, false) },
    );
    const text = strip(lines);
    expect(text).toContain("circle-internet-group");
    expect(text).toContain("Circle");
    expect(text).toContain("Data by CoinGecko API");
  });

  it("displays a USD price and its freshness for a SOL ticker lookup", async () => {
    const { lines } = await executeTerminalCommand("cg SOL", {
      api: async (path) => path === "/api/coingecko/simple/price?ids=solana&vs_currencies=usd"
        ? Response.json({ data: { solana: { usd: 198.75 } }, dataFreshness: "saved_sample" })
        : new Response(null, { status: 404 }),
    });
    expect(strip(lines)).toContain("$198.75");
    expect(strip(lines)).toContain("saved_sample");
  });

  for (const [command, source] of [["fomo", "fomo"], ["pump", "pump"], ["stonk", "stonkfun"]]) {
    it(`prints ${source} entries from the unified feed`, async () => {
      const { lines } = await executeTerminalCommand(command, {
        api: async (path) => path === `/api/feeds/unified?source=${source}&limit=8`
          ? Response.json({ items: [{ symbol: "SOL", title: "Fresh entry" }] })
          : new Response(null, { status: 404 }),
      });
      expect(strip(lines)).toContain("SOL Fresh entry");
    });
  }

  it("bin list renders queue entries", async () => {
    const api = fakeApi({
      items: [
        {
          id: "bin_1",
          status: "quarantined",
          promptInjectionRisk: "high",
          title: "sketchy drop",
        },
      ],
    });
    const { lines } = await executeTerminalCommand("bin list", { api });
    const text = strip(lines);
    expect(text).toContain("bin_1");
    expect(text).toContain("quarantined");
    expect(text).toContain("high");
  });

  it("reads a purchased drop using the current browser session", async () => {
    const { lines } = await executeTerminalCommand("bin unlock paid-drop", {
      api: async (path, init) => {
        expect(path).toBe("/api/bin/paid-drop/unlock");
        expect(init?.method).toBe("POST");
        expect(init?.credentials).toBe("same-origin");
        expect(JSON.parse(init?.body as string)).toEqual({});
        return Response.json({ payload: "purchased content" });
      },
    });
    expect(strip(lines)).toContain("purchased content");
  });

  for (const [unlocked, message] of [[false, "Unlock the Board first"], [true, "Unlock this drop in the Raw Bin panel"]] as const) {
    it("explains a missing drop grant when Board access is " + unlocked, async () => {
      const { lines } = await executeTerminalCommand("bin unlock paid-drop", {
        api: async path => path === "/api/board/access" ? Response.json({ unlocked })
          : Response.json({ error: "Payment Required" }, { status: 402 }),
      });
      expect(strip(lines)).toContain(message);
    });
  }

  it("tail toggles SSE mirroring", async () => {
    const on = await executeTerminalCommand("tail on");
    expect(on.effect).toEqual({ type: "tail", on: true });
    const off = await executeTerminalCommand("tail off");
    expect(off.effect).toEqual({ type: "tail", on: false });
  });

  it("clear requests a buffer wipe", async () => {
    const { effect } = await executeTerminalCommand("clear");
    expect(effect).toEqual({ type: "clear" });
  });

  it("rewards prints the 1.0/0.5/0.5 fee split", async () => {
    const { lines } = await executeTerminalCommand("rewards");
    const text = strip(lines);
    expect(text).toContain("2.00%");
    expect(text).toContain("1.00%");
    expect(text).toContain("0.50%");
  });

  it("unknown command errors helpfully", async () => {
    const { lines } = await executeTerminalCommand("xyzzy");
    const text = strip(lines);
    expect(text).toContain("unknown command: xyzzy");
    expect(text).toContain("help");
  });

  it("ansi codes are emitted for coloring", async () => {
    const { lines } = await executeTerminalCommand("help");
    expect(lines[0]).toContain(ANSI.bold);
  });

  it("streams reads live health from /api/board/health when available and carries the app-computed disclaimer", async () => {
    const { lines } = await executeTerminalCommand("streams", {
      api: async (path, init) => {
        expect(path).toBe("/api/board/health");
        expect(init?.credentials).toBe("same-origin");
        return Response.json({
          streams: [
            {
              id: "coingecko_pro",
              label: "CoinGecko Pro",
              status: "live",
              ticksPerMin: 18,
              lastEventAt: "2026-12-08T00:00:00Z",
              endpoint: "/api/coingecko/solana/trending",
            },
          ],
        });
      },
    });
    const text = strip(lines);
    expect(text).toContain("coingecko_pro");
    expect(text).toContain("live");
    expect(text).toContain("total 18 ticks/min");
    expect(text).toContain("App-computed — not a CoinGecko field.");
  });

  it("rwa distinguishes an unknown asset (404) from an upstream outage (500) and formats large mcap cleanly", async () => {
    const notFound = await executeTerminalCommand("rwa bogus-asset", {
      api: async () => Response.json({ ok: false, error: "Unknown tracked RWA asset" }, { status: 404 }),
    });
    const notFoundText = strip(notFound.lines);
    expect(notFoundText).toContain('unknown tracked RWA asset "bogus-asset"');
    expect(notFoundText).not.toContain("upstream unavailable");
    expect(notFoundText).toContain("circle-internet-group");
    expect(notFoundText).toContain("Data by CoinGecko API");
    expect(notFoundText).toContain("App-computed — not a CoinGecko field.");

    const ok = await executeTerminalCommand("rwa circle-internet-group", {
      api: async () => Response.json({
        totalMarketCapUsd: 288409909.081462,
        priceUsd: 45.766307,
        issuerCount: 11,
        dataFreshness: "live",
      }),
    });
    const okText = strip(ok.lines);
    expect(okText).toContain("mcap $288,409,909");
    expect(okText).not.toContain("288,409,909.081462");
    expect(okText).toContain("price $45.77");
  });

  it("fomo/pump/stonk surface data freshness and app-computed disclaimer", async () => {
    const { lines } = await executeTerminalCommand("fomo", {
      api: async () => Response.json({
        items: [{ symbol: "CRCLX", title: "Sample FOMO entry" }],
        dataFreshness: "saved_sample",
      }),
    });
    const text = strip(lines);
    expect(text).toContain("[saved_sample]");
    expect(text).toContain("CRCLX Sample FOMO entry");
    expect(text).toContain("Data by CoinGecko API");
    expect(text).toContain("App-computed — not a CoinGecko field.");
  });

  it("bin list and blink list report unavailability on API error and blink list is case-insensitive", async () => {
    const binErr = await executeTerminalCommand("bin list", { api: fakeApi({ error: "down" }, false) });
    expect(strip(binErr.lines)).toContain("unavailable");
    expect(strip(binErr.lines)).not.toContain("(empty)");

    const blinkErr = await executeTerminalCommand("BLINK LIST", { api: fakeApi({ error: "down" }, false) });
    expect(strip(blinkErr.lines)).toContain("unavailable");

    const blinkOk = await executeTerminalCommand("BLINK LIST", {
      api: async (path, init) => {
        expect(path).toBe("/api/board/feed?verifiedOnly=true&limit=8");
        expect(init?.credentials).toBe("same-origin");
        return Response.json({ messages: [{ id: "post_1", text: "Verified alpha source" }] });
      },
    });
    const blinkText = strip(blinkOk.lines);
    expect(blinkText).toContain("blinks (verified sources)");
    expect(blinkText).toContain("post_1 Verified alpha source");
  });
});

describe("read-only guest terminal", () => {
  it("rejects live commands without issuing requests or returning terminal effects", async () => {
    const paths: string[] = [];
    const guest = {
      previewRoom: "whale-tape" as const,
      api: async (path: string) => {
        paths.push(path);
        return Response.json({});
      },
    };
    for (const command of ["tail on", "tail off", "bin unlock test-drop", "cg SOL", "rwa circle-internet-group", "fomo", "pump", "stonk", "rewards"]) {
      const result = await executeTerminalCommand(command, guest);
      expect(strip(result.lines)).toContain("Unlock the Board first");
      expect(result.effect).toBeUndefined();
    }
    expect(paths).toEqual([]);
  });

  it("lists the public example from the selected room and switches rooms", async () => {
    const first = strip((await executeTerminalCommand("feed", { previewRoom: "rwa-stocks" })).lines);
    const second = strip((await executeTerminalCommand("list", { previewRoom: "solana-trenches" })).lines);
    expect(first).toContain("#rwa-stocks");
    expect(first).toContain("Issuer Desk [sample · verified]");
    expect(first).not.toContain("Pool Scout");
    expect(first).not.toContain("#solana-trenches");
    expect(second).toContain("#solana-trenches");
    expect(second).toContain("Pool Scout [sample · verified]");
    expect(second).not.toContain("Issuer Desk");
    expect(second).not.toContain("#rwa-stocks");
  });

  it("lists sample Blinks from public provenance without opening a route", async () => {
    const requested: string[] = [];
    const preview = {
      previewRoom: "alpha-desks" as const,
      api: async (path: string) => {
        requested.push(path);
        return Response.json({});
      },
    };
    const result = await executeTerminalCommand(" BLINK   LIST ", preview);
    const output = strip(result.lines);
    expect(output).toContain("[sample] Context Desk linked the issuer comparison to a sample Blink.");
    expect(output).not.toContain("Issuer notes submitted for review.");
    expect(output).not.toMatch(/https?:\/\/|solana-action:|[1-9A-HJ-NP-Za-km-z]{64,}/i);
    expect(result.effect).toBeUndefined();
    expect(strip((await executeTerminalCommand("help", preview)).lines)).toContain("blink list");
    expect(requested).toEqual([]);
  });

  it("directs unknown commands to guest help without offering paid access", async () => {
    for (const command of ["bleenk list", "blink missing", "bin mystery", "tail upside-down"]) {
      const result = await executeTerminalCommand(command, { previewRoom: "raw-bin" });
      const output = strip(result.lines);
      expect(output).toMatch(/unknown command/i);
      expect(output).toContain("help");
      expect(output).not.toMatch(/unlock|pay/i);
      expect(result.effect).toBeUndefined();
    }
  });

  it("prints the saved queue and telemetry without opening a live stream or calling the API", async () => {
    const requested: string[] = [];
    const preview = {
      previewRoom: "raw-bin" as const,
      api: async (path: string) => {
        requested.push(path);
        return Response.json({});
      },
    };
    const queue = await executeTerminalCommand("bin list", preview);
    expect(strip(queue.lines)).toContain("[sample · pass] Circle issuer notes");
    expect(strip(queue.lines)).toContain("[sample · fail] Pool volume comparison");
    for (const command of ["streams", "telemetry"]) {
      const telemetry = await executeTerminalCommand(command, preview);
      expect(strip(telemetry.lines)).toContain("[sample] Trade tape: 24 fills");
      expect(telemetry.effect).toBeUndefined();
    }
    const help = await executeTerminalCommand("help", preview);
    expect(strip(help.lines)).toContain("read-only saved sample");
    expect(strip(help.lines)).toContain("feed / list");
    expect((await executeTerminalCommand("clear", preview)).effect).toEqual({ type: "clear" });
    expect(requested).toEqual([]);
  });
});

describe("guest terminal: unlock, help, usage and exit words (run 82)", () => {
  const requested: string[] = [];
  const guest = {
    previewRoom: "solana-trenches" as const,
    api: async (path: string) => {
      requested.push(path);
      return Response.json({});
    },
  };
  const run = async (command: string) => {
    const result = await executeTerminalCommand(command, guest);
    expect(result.effect).toBeUndefined();
    return strip(result.lines);
  };

  it("says how to unlock for 'unlock', 'pay' and any line containing 'unlock'", async () => {
    for (const command of ["unlock", "how do i unlock", "pay", "Unlock the board", "unlock please", "payment"]) {
      expect(await run(command)).toBe(GUEST_UNLOCK_LINE);
    }
    expect(GUEST_UNLOCK_LINE).toContain("Unlock Board Access");
    expect(GUEST_UNLOCK_LINE).toContain("$0.01");
    expect(requested).toEqual([]);
  });

  it("drift: the unlock line matches the Board banner, the exit line the mode labels", () => {
    const banner = readFileSync(join(process.cwd(), "src/components/shell/BoardConsoleChrome.tsx"), "utf8");
    expect(banner).toContain("`Unlock Board Access · $${priceUsd.toFixed(2)}`");
    expect(banner).toContain("priceUsd = 0.01,");
    expect(banner).toContain("SOL or USDC · x402 HTTP 402 micropayment, built for agents · $ANONL daily credits");
    for (const word of ["SOL or USDC", "x402", "$ANONL daily credits"]) expect(GUEST_UNLOCK_LINE).toContain(word);
    const modes = readFileSync(join(process.cwd(), "src/design/modes.ts"), "utf8");
    for (const label of ["AOL Chatroom Mode", "Vercel Board + Terminal Mode"]) {
      expect(modes).toContain(`label: "${label}"`);
      expect(GUEST_EXIT_LINE).toContain(label);
    }
  });

  it("'bin unlock <id>' keeps its live-command line", async () => {
    expect(await run("bin unlock test-drop")).toContain("Unlock the Board first to run live commands.");
  });

  it("'?' is help; bare 'bin' and 'blink' print the live terminal's usage lines", async () => {
    expect(await run("?")).toBe(await run("help"));
    expect(await run("bin")).toBe(strip((await executeTerminalCommand("bin")).lines));
    expect(await run("blink")).toBe(strip((await executeTerminalCommand("blink")).lines));
    expect(await run("bin")).toBe("usage: bin list | bin unlock <id>");
    expect(await run("blink")).toBe("usage: blink list");
  });

  it("'exit' and 'quit' say the terminal stays open", async () => {
    for (const command of ["exit", "quit", " EXIT "]) expect(await run(command)).toBe(GUEST_EXIT_LINE);
  });

  it("the live terminal is unchanged: these words are still unknown commands there", async () => {
    for (const command of ["unlock", "pay", "exit", "?"]) {
      expect(strip((await executeTerminalCommand(command)).lines)).toContain(`unknown command: ${command}`);
    }
  });
});
