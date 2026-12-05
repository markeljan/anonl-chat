import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

export const baseURL = process.env.QA_BASE_URL ?? "http://127.0.0.1:4317";

if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname)) {
  throw new Error("Run the interactive QA suite against a local server.");
}

const tracked = [];

function trackPage(page) {
  tracked.push(page);
  page.on("close", () => {
    const index = tracked.indexOf(page);
    if (index >= 0) tracked.splice(index, 1);
  });
  return page;
}

function trackBrowser(browser) {
  const origPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => trackPage(await origPage(...args));
  const origContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await origContext(...args);
    const orig = context.newPage.bind(context);
    context.newPage = async (...pageArgs) => trackPage(await orig(...pageArgs));
    return context;
  };
  return browser;
}

export function launch() {
  return chromium.launch({
    channel: "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  }).then(trackBrowser);
}

/** Writes open pages when QA_SCREENSHOT_DIR is set. Used on failure only. */
export async function captureQaFailure(label) {
  const dir = process.env.QA_SCREENSHOT_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  let index = 0;
  for (const page of [...tracked]) {
    if (page.isClosed()) continue;
    try {
      await page.screenshot({ path: join(dir, `${label}-${index}.png`), fullPage: true });
      index += 1;
    } catch {
      /* page may already be tearing down */
    }
  }
}
