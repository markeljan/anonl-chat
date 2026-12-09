import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { defaultBase, newCapturePage, openCaptureBrowser } from "./browser.mjs";
import { playStory } from "./story.mjs";

const { values } = parseArgs({ options: {
  base: { type: "string", default: defaultBase },
  out: { type: "string", default: join(tmpdir(), "anonl-demo") },
  gif: { type: "string" },
  live: { type: "boolean", default: false },
  // Required for any server that is not local (the hosted app). The take then makes no
  // write: see the read-only notes below.
  "read-only": { type: "boolean", default: false },
} });
const base = new URL(values.base).origin;
const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname);
const readOnly = values["read-only"];
if (!local && !readOnly) throw new Error("Pass --read-only to record against a server that is not local");
// A hosted take sends at most this many free-text chat messages (they use the model budget).
const freeTextLimit = 2;
const out = resolve(values.out);
await mkdir(out, { recursive: true });
const work = await mkdtemp(join(out, ".recording-"));
const root = fileURLToPath(new URL("../../", import.meta.url));
const screen = { width: 1280, height: 720 };
const fps = 20;
const shots = [];
let duration = 0;

function ffmpeg(args) {
  execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", ...args], { cwd: work });
}
function timecode(t) {
  return new Date(t * 1000).toISOString().slice(11, 23);
}
function clipDuration(path) {
  return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", path], { encoding: "utf8" }).trim());
}

// The subtitle strip sits outside the recorded screen so it cannot cover a card's
// attribution, sample label, controls or a native dialog in the top layer.
async function captionStrip(page, label, caption, path) {
  await page.evaluate(({ label, caption }) => {
    document.querySelector("#label").textContent = label;
    document.querySelector("#caption").textContent = caption;
    const box = document.querySelector("#caption").getBoundingClientRect();
    if (box.top < 2 || box.bottom > innerHeight - 2) throw new Error("Caption does not fit the strip");
  }, { label, caption });
  await page.screenshot({ path });
}

// Runs a fetch-only agent against the recording server and shows its real output.
// The child gets PATH only, so no key or session from the operator's shell reaches it.
async function showAgentOutput(page, title, script, args, fontSize = 24) {
  const output = execFileSync("bun", ["--no-env-file", "run", script, ...args], {
    encoding: "utf8", cwd: root, env: { PATH: process.env.PATH }, timeout: 90_000, stdio: ["ignore", "pipe", "pipe"],
  });
  await page.goto("about:blank");
  await page.setContent(`<style>
    *{box-sizing:border-box}body{margin:0;background:#0c1118;color:#d6dfec;font:${fontSize}px/1.45 ui-monospace,monospace;
    min-height:100vh;display:grid;place-items:center}main{width:94%;padding:28px 36px;background:#101821;
    border:1px solid #314153;border-radius:12px}h1{margin:0 0 14px;font:600 22px system-ui;color:#78f1c6}
    pre{margin:12px 0 0;white-space:pre-wrap}code{font:19px ui-monospace,monospace;color:#a5c5f0}
    </style><main><h1></h1><code></code><pre></pre></main>`);
  await page.locator("h1").evaluate((el, text) => { el.textContent = text; }, title);
  await page.locator("code").evaluate((el, command) => { el.textContent = command; }, ["$ bun run", script, ...args].join(" "));
  await page.locator("pre").evaluate((el, text) => { el.textContent = text.trimEnd(); }, output);
  return output;
}

const browser = await openCaptureBrowser();
try {
  const page = await newCapturePage(browser, base, screen);
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.name));
  // Read-only takes: the capture context already aborts every request that is not a GET
  // or a chat POST, and both agents below run without --post (the reference agent with
  // --read-only), so nothing registers, posts, drops, pays or signs. This counts the chat
  // messages that are not slash commands and, on a read-only take, refuses to send one
  // past the limit, so the story cannot overspend the hosted model budget.
  const freeText = [];
  // What the take spent: chat replies the model wrote, and Jupiter quote requests from the page.
  const modelReplies = [];
  const quoteRequests = [];
  const quotePreviewLimit = 1;
  let quotePreviews = 0;
  await page.route("**/api/agents/quote-preview**", route => {
    if (readOnly && quotePreviews >= quotePreviewLimit) return route.abort();
    quotePreviews += 1;
    return route.fallback();
  });
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (/quote/i.test(path)) quoteRequests.push(path);
  });
  page.on("response", async response => {
    if (new URL(response.url()).pathname !== "/api/chat" || response.request().method() !== "POST") return;
    const body = await response.text().catch(() => "");
    if (/"type":"data-chat-source","data":"gateway"/.test(body)) modelReplies.push(response.url());
  });
  await page.route("**/api/chat", async route => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const last = (request.postDataJSON()?.messages ?? []).findLast(message => message.role === "user");
    const text = (last?.parts ?? []).map(part => part.text ?? "").join("").trim();
    if (text.startsWith("/")) return route.fallback();
    if (readOnly && freeText.length >= freeTextLimit) return route.abort();
    freeText.push(text);
    return route.fallback();
  });
  const strip = await browser.newPage({ viewport: { width: 1280, height: 72 } });
  await strip.setContent(`<style>
    *{box-sizing:border-box}body{margin:0;display:flex;align-items:center;gap:22px;padding:0 36px;height:72px;
    border-top:2px solid #355248;background:#0c1118;color:#f8fafc;font-family:Arial,sans-serif}
    #label{flex:none;font-size:13px;letter-spacing:1.5px;color:#97f2ca;font-weight:700;
    border:1px solid #446a5c;border-radius:5px;padding:7px 9px}#caption{font-size:23px;line-height:1.2;font-weight:600}
    </style><span id="label"></span><span id="caption"></span>`);
  const snapshot = await page.request.get(base + "/api/rwa/circle-internet-group");
  if (!snapshot.ok()) throw new Error("Could not check snapshot freshness before recording");
  const freshness = (await snapshot.json()).dataFreshness;
  // The story's captions call the scan, tape, quote and scout output live, so only
  // record against a local server whose CoinGecko data is live.
  if (!values.live || freshness !== "live") {
    throw new Error("Pass --live and a server with live CoinGecko data (Circle snapshot: " + freshness + ")");
  }
  // The strip names the server in frame: the hosted app by its host name, anything else as a local build.
  const where = local ? "LOCAL BUILD" : new URL(base).hostname.toUpperCase();
  // The strip's tag names the data in frame, so a sample shot is never tagged live.
  const badges = {
    live: where + " · LIVE COINGECKO DATA",
    sample: where + " · SAVED SAMPLE DATA",
    static: where + " · FIXED UI, NO MARKET DATA",
    // A Jupiter quote is live on any server, keyed or not, and is not CoinGecko data.
    jupiter: where + " · LIVE JUPITER QUOTE, NOT COINGECKO",
    // The opening frame: the room's sample swap card (live Jupiter quote) and the stored scout scan.
    firstScreen: where + " · LIVE JUPITER QUOTE · STORED SCOUT SCAN",
  };

  async function shot({ id, caption, seconds, data }, prepare) {
    if (!Number.isInteger(seconds) || seconds < 4 || !/^[a-z0-9-]+$/.test(id) || shots.some(s => s.id === id) || !badges[data]) {
      throw new Error("Invalid shot: " + id);
    }
    const badge = badges[data];
    console.log(timecode(duration).slice(3, 8), id);
    const raw = join(work, id + ".webm");
    await captionStrip(strip, badge, caption, join(work, id + ".png"));
    await page.screencast.start({ path: raw, size: screen, fps, quality: 94 });
    const start = performance.now();
    try {
      await prepare();
      // Keep a few seconds of real navigation/typing and dwell on the resulting
      // view. A slow network request never takes time away from the final frame.
      const waitedMs = performance.now() - start;
      // Printed so a slow reply is noticed: the film keeps only the last moments of a wait.
      console.log("      ready after " + (waitedMs / 1000).toFixed(1) + " s");
      const actionMs = Math.min(waitedMs, 2600);
      await delay(seconds * 1000 - actionMs + 100);
    } finally {
      await page.screencast.stop();
    }
    shots.push({ id, caption, seconds, data, start: duration });
    duration += seconds;
  }

  await playStory(page, base, shot);
  console.log("Free-text chat messages sent:", freeText.length, JSON.stringify(freeText));
  console.log("Chat replies written by the model:", modelReplies.length);
  console.log("Quote requests from the page:", quoteRequests.length, JSON.stringify(quoteRequests));
  if (readOnly && modelReplies.length) throw new Error("A chat reply came from the model path; the story expects none");
  if (pageErrors.length) throw new Error("Uncaught browser errors during the story: " + pageErrors.join(", "));
  await shot({ id: "reference-agent", seconds: 10, data: "live",
    caption: "A read-only agent discovers the tools and checks the Circle snapshot." },
  () => showAgentOutput(page, "Reference agent", "demo:agent", ["--read-only", "--base", base]));
  await shot({ id: "scout-dry-run", seconds: 12, data: "live",
    caption: "Scout agent dry run: the live scan becomes a draft Board note, not sent." },
  async () => {
    const output = await showAgentOutput(page, "Long-tail scout agent · dry run", "agent:scout", ["--base", base, "--once", "--no-state"], 17);
    if (!/dry-run post \(not sent/.test(output) || !/ · live · /.test(output) || /POST mode/.test(output) || !/\b9 tools\b/.test(output)) {
      throw new Error("The scout did not produce a live dry-run note");
    }
  });
  // The submission form caps the film at 3:00 (hard stop); the target is 2:35-2:55.
  if (duration > 180) throw new Error("Film exceeds the 3:00 submission cap: " + duration + "s");
  if (duration < 155 || duration > 175) throw new Error("Duration outside the 2:35-2:55 target: " + duration + "s");

  for (const {id, seconds} of shots) {
    const raw = join(work, id + ".webm");
    const trim = Math.max(0, clipDuration(raw) - seconds);
    ffmpeg(["-ss", trim.toFixed(3), "-i", raw, "-i", id + ".png", "-filter_complex",
      `[0:v]fps=${fps},scale=1152:648:flags=lanczos,pad=1280:720:64:0:color=0x0c1118,setsar=1,tpad=stop_mode=clone:stop_duration=1[v];[v][1:v]overlay=0:648`,
      "-t", String(seconds), "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", id + ".mp4"]);
  }
  await writeFile(join(work, "clips.txt"), shots.map(s => "file '" + s.id + ".mp4'").join("\n"));
  const film = join(work, "anonl-fun-demo.mp4");
  ffmpeg(["-f", "concat", "-safe", "1", "-i", "clips.txt", "-c", "copy", "-movflags", "+faststart", film]);
  if (Math.abs(clipDuration(film) - duration) > 0.1) throw new Error("Encoded timeline differs from the captions");
  const vtt = shots.map(s => `${timecode(s.start)} --> ${timecode(s.start + s.seconds)}\n${s.caption}`);
  await writeFile(join(out, "anonl-fun-demo.vtt"), "WEBVTT\n\n" + vtt.join("\n\n") + "\n");
  if (values.gif) {
    const board = shots.find(s => s.id === "board");
    const gif = join(work, "chat-to-board.gif");
    ffmpeg(["-ss", String(board.start - 2), "-t", "6", "-i", film, "-filter_complex",
      "fps=8,scale=800:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=bayer",
      "-loop", "0", gif]);
    const bytes = await readFile(gif);
    if (bytes.length >= 4_000_000) throw new Error("README loop exceeds 4 MB");
    await writeFile(resolve(values.gif), bytes);
  }
  await rename(film, join(out, "anonl-fun-demo.mp4"));
  console.log("Finished", duration + "s", join(out, "anonl-fun-demo.mp4"));
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}
