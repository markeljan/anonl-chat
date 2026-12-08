// Renders captured CLI output (e.g. agent:scout dry run) as a 1600x900 terminal still.
// Usage: node scripts/social/render-terminal.mjs <output.txt> <out.png> "<window title>"
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const [input, out, title] = process.argv.slice(2);
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const text = esc((await readFile(input, "utf8")).trimEnd())
  .replace(/^(\$ .*)$/m, '<span class="cmd">$1</span>')
  .replace(/(dry-run post \(not sent[^\n]*)/, '<span class="warn">$1</span>')
  .replace(/(Data by CoinGecko API[^\n]*)/, '<span class="attr">$1</span>');
const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#0a0f24;}
.win{box-sizing:border-box;width:960px;height:540px;padding:14px 18px;font:14px/1.34 Menlo,"SF Mono",monospace;color:#d7def5;}
.bar{display:flex;gap:7px;align-items:center;margin-bottom:10px;color:#8b95b8;font:600 13px -apple-system,Helvetica,sans-serif;}
.bar i{width:11px;height:11px;border-radius:50%;background:#3b4468;display:inline-block}
.bar span{margin-left:8px}
pre{margin:0;white-space:pre-wrap;word-break:break-word;font:inherit}
.cmd{color:#7ee0b5}.warn{color:#ffd166}.attr{color:#7fd1ff}
</style><div class="win"><div class="bar"><i></i><i></i><i></i><span>${esc(title)}</span></div><pre>${text}</pre></div>`;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1600 / 960 });
await page.setContent(html);
const overflow = await page.evaluate(() => document.querySelector(".win").scrollHeight > 540);
await page.screenshot({ path: out });
await browser.close();
if (overflow) { console.error("Text overflows the 960x540 frame"); process.exit(1); }
