// Renders the pitch deck to a PDF and one PNG per slide.
//
//   node scripts/deck/build.mjs
//
// Source: docs/submission/deck/deck.html (self-contained; fonts and images sit next to it).
// Output: docs/submission/media/anonl-fun-deck.pdf and docs/submission/media/deck/slide-NN.png.
// Uses playwright-core with the installed Chrome, like scripts/qa (set CHROME_PATH to override).
// Fails if the page makes any non-file request or if any slide's content overflows its frame.
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const ROOT = join(import.meta.dirname, "../..");
const SRC = join(ROOT, "docs/submission/deck/deck.html");
const MEDIA = join(ROOT, "docs/submission/media");
const PNG_DIR = join(MEDIA, "deck");
const PDF = join(MEDIA, "anonl-fun-deck.pdf");

const browser = await chromium.launch({
  channel: "chrome",
  executablePath: process.env.CHROME_PATH || undefined,
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const external = [];
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("file:") || url.startsWith("data:")) return route.continue();
    external.push(url);
    return route.abort();
  });
  const failed = [];
  page.on("requestfailed", (req) => {
    if (req.url().startsWith("file:")) failed.push(req.url());
  });

  await page.goto(pathToFileURL(SRC).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  for (const family of ["Space Grotesk", "IBM Plex Mono", "Pixelify Sans"]) {
    if (!fonts.some((f) => f.replaceAll('"', "") === family)) throw new Error(`Font not loaded: ${family}`);
  }
  if (external.length) throw new Error(`Deck made network requests: ${external.join(", ")}`);
  if (failed.length) throw new Error(`Missing local files: ${failed.join(", ")}`);

  // Overflow check: nothing inside a slide may spill past its window or the slide.
  const problems = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("section.slide").forEach((slide, i) => {
      const n = i + 1;
      const sb = slide.getBoundingClientRect();
      if (slide.scrollHeight > slide.clientHeight + 1 || slide.scrollWidth > slide.clientWidth + 1) out.push(`slide ${n}: slide overflows`);
      slide.querySelectorAll(".body, .frame, .card").forEach((el) => {
        if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflow !== "hidden") out.push(`slide ${n}: ${el.className} overflows vertically`);
        if (el.scrollWidth > el.clientWidth + 1) out.push(`slide ${n}: ${el.className} overflows horizontally`);
      });
      slide.querySelectorAll("img").forEach((img) => {
        if (!img.complete || img.naturalWidth === 0) out.push(`slide ${n}: image ${img.getAttribute("src")} did not load`);
      });
      slide.querySelectorAll("h1, h2, h3, p, li, .cap, .tag, .chip, .v").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.bottom > sb.bottom - 40 || r.right > sb.right - 56)) out.push(`slide ${n}: "${el.textContent.trim().slice(0, 40)}" is outside the safe area`);
      });
    });
    return out;
  });
  if (problems.length) throw new Error(`Layout problems:\n${problems.join("\n")}`);

  await rm(PNG_DIR, { recursive: true, force: true });
  await mkdir(PNG_DIR, { recursive: true });
  const slides = page.locator("section.slide");
  const count = await slides.count();
  for (let i = 0; i < count; i++) {
    await slides.nth(i).screenshot({ path: join(PNG_DIR, `slide-${String(i + 1).padStart(2, "0")}.png`) });
  }

  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: PDF, width: "1920px", height: "1080px", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } });
  const pngs = (await readdir(PNG_DIR)).filter((f) => f.endsWith(".png"));
  const { size } = await stat(PDF);
  console.log(`${count} slides · ${pngs.length} PNGs in ${PNG_DIR.slice(ROOT.length + 1)} · ${PDF.slice(ROOT.length + 1)} ${(size / 1024 / 1024).toFixed(2)} MB`);
} finally {
  await browser.close();
}
