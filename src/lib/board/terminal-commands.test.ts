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
