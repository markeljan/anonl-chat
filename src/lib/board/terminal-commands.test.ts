import { describe, expect, it } from "bun:test";
import { ANSI, executeTerminalCommand } from "./terminal-commands";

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
});
