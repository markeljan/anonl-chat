import { chromium } from "playwright-core";

export const defaultBase = "http://127.0.0.1:4392";

export function openCaptureBrowser() {
  return chromium.launch({ channel: "chrome", executablePath: process.env.CHROME_PATH || undefined });
}

export async function newCapturePage(browser, base, { width, height }) {
  const origin = new URL(base).origin;
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: "block",
    locale: "en-US", timezoneId: "UTC", colorScheme: "dark",
  });
  // Chat generation is the only POST used by either capture. Leave wallet and
  // registration flows untouched even when rerunning against the hosted app.
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (["GET", "HEAD"].includes(request.method()) ||
        (request.method() === "POST" && url.origin === origin && url.pathname === "/api/chat")) {
      await route.continue();
    } else {
      await route.abort();
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  return page;
}
