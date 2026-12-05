import { chromium } from "playwright-core";

export const baseURL = process.env.QA_BASE_URL ?? "http://127.0.0.1:4317";

if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname)) {
  throw new Error("Run the interactive QA suite against a local server.");
}

export function launch() {
  return chromium.launch({
    channel: "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
}
