import {
  ANONL_CREDIT_SCHEDULE,
  DEFAULT_FEE_CONFIG,
  RWA_TRACKED_ASSETS,
  type DataSourceHealth,
  type RoomSlug,
} from "@/contracts";
import { publicBoardPreview } from "./public-preview";
import { getStreamHealth } from "./event-bus";
import { cleanLine } from "@/lib/http/text";

/* ANSI helpers */
export const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  red: "\x1b[31m",
  gray: "\x1b[90m",
};

const c = (color: keyof typeof ANSI, s: string) => `${ANSI[color]}${s}${ANSI.reset}`;

export interface TerminalCommandResult {
  lines: string[];
  /** "clear" wipes the visible buffer; "tail" toggles SSE mirroring. */
  effect?: { type: "clear" } | { type: "tail"; on: boolean };
}

export interface TerminalDeps {
  previewRoom?: RoomSlug;
  /** Fetch against the app's own API. Defaults to global fetch (client uses relative paths). */
  api?: (path: string, init?: RequestInit) => Promise<Response>;
}

const defaultApi: NonNullable<TerminalDeps["api"]> = (path, init) =>
  fetch(path, init);

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

const HELP_LINES = [
  c("bold", "AnOnL board terminal — commands"),
  "",
  `  ${c("cyan", "streams")}                 live health of the 7 data feeds`,
  `  ${c("cyan", "cg <symbol|mint>")}        CoinGecko Pro quote (e.g. cg sol)`,
  `  ${c("cyan", "rwa <assetId>")}           RWA snapshot (default circle-internet-group)`,
  `  ${c("cyan", "fomo")} / ${c("cyan", "pump")} / ${c("cyan", "stonk")}   x4o2 feed snapshots`,
  `  ${c("cyan", "bin list")}                Raw Bin encrypted queue`,
  `  ${c("cyan", "bin unlock <id>")}         unlock a Raw Bin drop`,
  `  ${c("cyan", "blink list")}              generated Blinks`,
  `  ${c("cyan", "rewards")}                 fee split & payouts`,
  `  ${c("cyan", "credits")}                 $ANONL daily credit tiers`,
  `  ${c("cyan", "ref")}                     referral program terms`,
  `  ${c("cyan", "tail on|off")}             mirror the live SSE bus here`,
  `  ${c("cyan", "clear")} / ${c("cyan", "help")}`,
];

export function previewFeedLines(room: RoomSlug, firstHeadline = false) {
  const messages = publicBoardPreview.feed.filter(entry => entry.room === room);
  return [
    c("bold", `#${room} · saved sample feed`),
    ...(firstHeadline ? messages.slice(0, 1) : messages).map(entry => {
      const text = firstHeadline ? entry.text.split(/(?<=\.)\s/)[0] : entry.text;
      return `  ${entry.handle} [sample · ${entry.status}] ${text}`;
    }),
  ];
}

/** Mirrors the Board banner (BoardConsoleChrome.tsx): its button label, default price and payment options. */
export const GUEST_UNLOCK_LINE =
  "To unlock the live Board, press Unlock Board Access on the banner above: $0.01, paid in SOL or USDC, by x402, or from $ANONL daily credits. Nothing is charged from this terminal.";
export const GUEST_EXIT_LINE =
  "This terminal stays open: there is nothing to exit. Use the mode switch at the top (AOL Chatroom Mode / Vercel Board + Terminal Mode) to leave the Board, or type clear.";
const BIN_USAGE = "usage: bin list | bin unlock <id>";
const BLINK_USAGE = "usage: blink list";

function previewCommand(command: string, room: RoomSlug): TerminalCommandResult {
  // "unlock", "how do i unlock", "pay": how to unlock. "bin unlock <id>" keeps its live-command line.
  if (command === "pay" || command === "payment" || (/\bunlock\b/.test(command) && !/^bin unlock \S+$/.test(command))) {
    return { lines: [GUEST_UNLOCK_LINE] };
  }
  switch (command) {
    case "":
      return { lines: [] };
    case "clear":
      return { lines: [], effect: { type: "clear" } };
    case "exit":
    case "quit":
      return { lines: [GUEST_EXIT_LINE] };
    case "bin":
      return { lines: [c("yellow", BIN_USAGE)] };
    case "blink":
      return { lines: [c("yellow", BLINK_USAGE)] };
    case "?":
    case "help":
      return { lines: [
        c("bold", "Guest terminal · read-only saved sample"),
        "  feed / list    sample messages in this room",
        "  bin list       sample moderation queue",
        "  blink list     sample Blinks",
        "  streams        sample telemetry",
        "  clear          clear the terminal",
        "  Unlock the Board first for live commands.",
      ] };
    case "feed":
    case "feed list":
    case "list":
      return { lines: previewFeedLines(room) };
    case "bin list":
      return { lines: [
        c("bold", "Raw Bin · saved sample queue"),
        ...publicBoardPreview.queue.map(item => `  [sample · ${item.review}] ${item.title} (${item.format}) — ${item.summary}`),
      ] };
    case "blink list":
      return { lines: [
        c("bold", "Blinks · saved sample"),
        ...publicBoardPreview.provenance
          .filter(item => item.kind === "blink_created")
          .map(item => `  [sample] ${item.label}`),
      ] };
    case "streams":
    case "telemetry":
      return { lines: [
        c("bold", "Board telemetry · saved sample"),
        ...publicBoardPreview.telemetry.map(item => `  [sample] ${item.label}: ${item.value} ${item.unit}`),
      ] };
    default:
      if (["fomo", "pump", "stonk", "rewards", "credits", "ref", "tail", "tail on", "tail off"].includes(command)
          || /^(cg|rwa)( \S+)?$/.test(command)
          || /^bin unlock \S+$/.test(command)) {
        return { lines: ["Unlock the Board first to run live commands. Type help for sample commands."] };
      }
      return { lines: [c("yellow", "Unknown command. Type help for sample commands.")] };
  }
}

function fmtUsd(n: number | null | undefined, compactWhole = false): string {
  if (n == null || Number.isNaN(n)) return "n/a";
  const maxFrac = compactWhole && Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 1 ? 2 : 6;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: maxFrac })}`;
}

function streamLines(health: readonly DataSourceHealth[]): string[] {
  const total = health.reduce((a, h) => a + h.ticksPerMin, 0);
  const lines = [
    c("bold", "data streams"),
    c("gray", `${"source".padEnd(16)} ${"status".padEnd(9)} ${"ticks/min".padEnd(9)} endpoint`),
  ];
  for (const h of health) {
    const color = h.status === "live" ? "green" : h.status === "cached" ? "yellow" : "red";
    lines.push(
      `${h.id.padEnd(16)} ${c(color, h.status.padEnd(9))} ${String(h.ticksPerMin).padEnd(9)} ${c("dim", h.endpoint)}`,
    );
  }
  lines.push(c("gray", `total ${total} ticks/min · App-computed — not a CoinGecko field.`));
  return lines;
}

export async function executeTerminalCommand(
  raw: string,
  deps: TerminalDeps = {},
): Promise<TerminalCommandResult> {
  const input = raw.trim();
  if (deps.previewRoom) return previewCommand(input.toLowerCase().replace(/\s+/g, " "), deps.previewRoom);
  const api = deps.api ?? defaultApi;
  const [cmd = "", ...args] = input.split(/\s+/);
  const lines: string[] = [];

  switch (cmd.toLowerCase()) {
    case "":
      return { lines: [] };
    case "help":
      return { lines: HELP_LINES };
    case "clear":
      return { lines: [], effect: { type: "clear" } };
    case "tail": {
      const on = args[0]?.toLowerCase() !== "off";
      return {
        lines: [
          on
            ? c("green", "live tail ON — SSE events from /api/board/stream will print here")
            : c("yellow", "live tail OFF"),
        ],
        effect: { type: "tail", on },
      };
    }
    case "streams": {
      const res = await api("/api/board/health", { credentials: "same-origin" }).catch(() => null);
      const json = res && res.ok ? await readJson(res) : null;
      const remote = (json as { streams?: DataSourceHealth[] } | null)?.streams;
      const health = Array.isArray(remote) && remote.length > 0 ? remote : getStreamHealth();
      return { lines: streamLines(health) };
    }
    case "rwa": {
      const assetId = args[0] ?? "circle-internet-group";
      const known = RWA_TRACKED_ASSETS.find((a) => a.id === assetId);
      lines.push(c("bold", `rwa ${assetId}`));
      if (known) {
        lines.push(`  ${known.name} (${known.ticker}) — tracked RWA asset`);
      }
      const res = await api(`/api/rwa/${encodeURIComponent(assetId)}`).catch(
        () => null,
      );
      const json = res && res.ok ? (await readJson(res)) as Record<string, unknown> : null;
      if (json && typeof json === "object") {
        lines.push(
          `  mcap ${c("green", fmtUsd(json.totalMarketCapUsd as number, true))}  price ${fmtUsd(json.priceUsd as number | null)}  issuers ${String(json.issuerCount ?? "n/a")}  freshness ${String(json.dataFreshness ?? "n/a")}`,
        );
      } else {
        const reason = res?.status === 404
          ? `  unknown tracked RWA asset "${cleanLine(assetId, 48)}" — tracked assets:`
          : "  upstream unavailable — showing tracked asset registry only";
        lines.push(c(res?.status === 404 ? "yellow" : "dim", reason));
        for (const a of RWA_TRACKED_ASSETS) {
          lines.push(`    ${a.id.padEnd(26)} ${a.name.padEnd(10)} ${a.ticker}`);
        }
      }
      lines.push(c("gray", "  Data by CoinGecko API · App-computed — not a CoinGecko field."));
      return { lines };
    }
    case "cg": {
      const q = args[0] ?? "solana";
      const coinIds: Record<string, string> = { sol: "solana", btc: "bitcoin", eth: "ethereum", usdc: "usd-coin" };
      const mint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q);
      const coin = coinIds[q.toLowerCase()] ?? q.toLowerCase();
      const path = mint
        ? `simple/token_price/solana?contract_addresses=${encodeURIComponent(q)}`
        : `simple/price?ids=${encodeURIComponent(coin)}`;
      lines.push(c("bold", `cg ${q}`));
      const res = await api(`/api/coingecko/${path}&vs_currencies=usd`).catch(
        () => null,
      );
      const json = res && res.ok ? await readJson(res) : null;
      const quote = json as { data?: Record<string, { usd?: number }>; dataFreshness?: string } | null;
      const price = quote?.data?.[mint ? q : coin]?.usd;
      if (typeof price === "number") {
        lines.push(`  ${c("green", fmtUsd(price))} · ${quote?.dataFreshness ?? "unknown freshness"}`);
      } else {
        lines.push(c("dim", `  no quote for "${q}" (upstream unavailable or unknown symbol/mint)`));
      }
      lines.push(c("gray", "  Data by CoinGecko API"));
      return { lines };
    }
    case "fomo":
    case "pump":
    case "stonk": {
      const feed = cmd.toLowerCase() === "stonk" ? "stonkfun" : cmd.toLowerCase();
      const res = await api(`/api/feeds/unified?source=${feed}&limit=8`).catch(() => null);
      const json = res && res.ok ? (await readJson(res)) as { items?: Record<string, unknown>[]; dataFreshness?: string } | null : null;
      const freshness = typeof json?.dataFreshness === "string" ? ` [${json.dataFreshness}]` : "";
      lines.push(c("bold", `x4o2 ${feed} snapshot${freshness}`));
      const items = json?.items;
      if (Array.isArray(items)) {
        if (!items.length) lines.push(c("dim", "  no matching entries"));
        for (const item of items.slice(0, 8)) {
          const label = cleanLine(item.symbol ?? item.handle ?? "?", 24) || "?";
          const headline = cleanLine(item.title ?? item.summary ?? "", 80);
          lines.push(`  ${c("cyan", label)} ${headline}`);
        }
      } else {
        lines.push(c("dim", `  ${feed}.x4o2 feed unavailable right now`));
      }
      lines.push(c("gray", "  Data by CoinGecko API · App-computed — not a CoinGecko field."));
      return { lines };
    }
    case "bin": {
      const sub = args[0]?.toLowerCase();
      if (sub === "list") {
        const res = await api("/api/bin/list").catch(() => null);
        const json = res && res.ok ? await readJson(res) : null;
        lines.push(c("bold", "raw bin queue"));
        if (!res?.ok || json === null) {
          lines.push(c("dim", "  raw bin queue unavailable right now"));
          return { lines };
        }
        const items = (json as { items?: Record<string, unknown>[] })?.items ??
          (Array.isArray(json) ? json : []);
        if (!items.length) lines.push(c("dim", "  (empty)"));
        for (const b of items.slice(0, 12)) {
          const risk = String(b.promptInjectionRisk ?? "none");
          const scanLabel = b.commitmentScheme === "hmac-sha256-v2" ? "public metadata risk" : "risk";
          const riskColor = risk === "high" ? "red" : risk === "medium" ? "yellow" : "green";
          lines.push(
            `  ${c("cyan", cleanLine(b.id, 64))} ${cleanLine(b.status, 16).padEnd(11)} ${scanLabel}:${c(riskColor as keyof typeof ANSI, risk)} ${cleanLine(b.title, 60)}`,
          );
        }
        return { lines };
      }
      if (sub === "unlock" && args[1]) {
        const res = await api(`/api/bin/${encodeURIComponent(args[1])}/unlock`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({}),
        }).catch(() => null);
        const json = res ? await readJson(res) : null;
        if (res?.ok && json && typeof json === "object" && "payload" in json && typeof json.payload === "string") {
          const payload = json.payload;
          lines.push(c("green", `unlocked ${args[1]}`));
          for (const l of payload.split("\n").slice(0, 10)) {
            lines.push(`  ${l}`);
          }
        } else if (res?.status === 402) {
          const access = await api("/api/board/access", { credentials: "same-origin" }).catch(() => null);
          const session = access?.ok ? await readJson(access) as { unlocked?: boolean } | null : null;
          const message = session?.unlocked === true
            ? "Unlock this drop in the Raw Bin panel, then run the command again."
            : session?.unlocked === false
              ? "Unlock the Board first to read the included sample. Other drops need their own grant."
              : "Unable to check your Board grant. Try again shortly.";
          lines.push(c("yellow", message));
        } else {
          lines.push(
            c("red", `unlock failed (${res?.status ?? "network"}): ${JSON.stringify(json)?.slice(0, 140) ?? "no response"}`),
          );
        }
        return { lines };
      }
      return { lines: [c("yellow", BIN_USAGE)] };
    }
    case "blink": {
      if (args[0]?.toLowerCase() === "list") {
        const res = await api("/api/board/feed?verifiedOnly=true&limit=8", { credentials: "same-origin" }).catch(() => null);
        const json = res && res.ok ? await readJson(res) : null;
        lines.push(c("bold", "blinks (verified sources)"));
        if (!res?.ok || json === null) {
          lines.push(c("dim", "  verified blink sources unavailable right now"));
          return { lines };
        }
        const msgs = (json as { messages?: { id: string; text: string }[] })?.messages ?? [];
        if (!msgs.length) lines.push(c("dim", "  no verified blink sources yet"));
        for (const m of msgs) {
          lines.push(`  ${c("magenta", cleanLine(m.id, 64))} ${cleanLine(m.text, 70)}`);
        }
        return { lines };
      }
      return { lines: [c("yellow", BLINK_USAGE)] };
    }
    case "rewards": {
      const f = DEFAULT_FEE_CONFIG;
      return {
        lines: [
          c("bold", "fee split (per swap)"),
          `  total ${c("green", `${(f.totalFeeBps / 100).toFixed(2)}%`)}  protocol ${(f.protocolShareBps / 100).toFixed(2)}%  creator ${(f.creatorShareBps / 100).toFixed(2)}%  alpha ${(f.alphaShareBps / 100).toFixed(2)}%`,
          `  referrer gets ${f.referrerShareOfFeePct}% of fees · invitee ${f.inviteeDiscountPct}% off`,
          c("gray", "  arithmetic in BigInt base units — protocol+creator+alpha+referrer === totalFee"),
          c("gray", "  App-computed — not a CoinGecko field."),
        ],
      };
    }
    case "credits": {
      lines.push(c("bold", "$ANONL daily sponsored credits (use-it-or-lose-it, UTC)"));
      for (const t of ANONL_CREDIT_SCHEDULE) {
        lines.push(
          `  ${t.tier.padEnd(10)} ${c("green", `$${t.dailyCreditUsd.toFixed(2)}`).padEnd(20)} ${t.label}`,
        );
      }
      return { lines };
    }
    case "ref": {
      const f = DEFAULT_FEE_CONFIG;
      return {
        lines: [
          c("bold", "referrals"),
          `  share ?ref=<code> — referrer earns ${c("green", `${f.referrerShareOfFeePct}%`)} of collected trade fees`,
          `  invitee gets ${c("green", `${f.inviteeDiscountPct}%`)} off trade fees + bonus board credits`,
        ],
      };
    }
    default:
      return {
        lines: [
          c("red", `unknown command: ${cmd}`),
          c("dim", `type ${c("cyan", "help")} for the command list`),
        ],
      };
  }
}
