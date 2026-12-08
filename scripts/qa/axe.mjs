import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname));

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core/axe.min.js");
const SERIOUS = new Set(["serious", "critical"]);
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 720 },
];
const DIALOGS = ["Onboard Agent", "Referrals", "Launchpad", "Shielded Vault", "Universal Pay"];

async function runAxe(page, contextSelector) {
  const injected = await page.evaluate(() => Boolean(window.axe));
  if (!injected) await page.addScriptTag({ path: axePath });
  return page.evaluate(async (context) => {
    const options = {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations"],
    };
    const root = context ? document.querySelector(context) : document;
    const result = await window.axe.run(root || document, options);
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map((n) => ({ html: n.html.slice(0, 220), target: n.target })),
    }));
  }, contextSelector ?? null);
}

function serious(violations) {
  return violations.filter((v) => SERIOUS.has(v.impact));
}

function formatSerious(items) {
  if (items.length === 0) return "none";
  return items.map((v) => `${v.id}(${v.impact}×${v.nodes.length})`).join(", ");
}

async function openChat(page) {
  await page.goto(baseURL, { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: /slash command/ }).waitFor();
}

async function clickChip(page, name) {
  const feed = page.getByRole("region", { name: "Chat messages" });
  const before = await feed.locator("article").count();
  const chip = page.getByRole("button", { name, exact: true });
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await feed.locator("article").nth(before + 1).locator("section").first().waitFor();
}

const reports = [];
const browser = await launch();
try {
  for (const viewport of VIEWPORTS) {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(25000);
    await openChat(page);
    reports.push({ label: `home ${viewport.width}`, violations: await runAxe(page) });

    await clickChip(page, "/scan pools");
    reports.push({ label: `scan ${viewport.width}`, violations: await runAxe(page) });

    const inspect = page.getByRole("button", { name: /^Inspect · needs live CoinGecko data/ }).first();
    await inspect.scrollIntoViewIfNeeded();
    if (!(await inspect.isDisabled())) {
      throw new Error(`Expected keyless saved-sample /scan row Inspect to be disabled at ${viewport.width}px`);
    }
    const feed = page.getByRole("region", { name: "Chat messages" });
    // One tap from the saved-sample /scan card opens the labelled saved WIF sample (a different token).
    const beforeCardSample = await feed.locator("article").count();
    await page.getByRole("button", { name: "Open saved WIF dossier sample (different token)", exact: true }).first().click();
    await feed.locator("article").nth(beforeCardSample + 1).getByText("Token dossier · saved sample (WIF)").first().waitFor();
    reports.push({ label: `token-dossier ${viewport.width}`, violations: await runAxe(page) });

    // Sending a non-WIF mint directly keyless still reports "was not looked up" with a one-tap saved WIF fallback.
    const before = await feed.locator("article").count();
    const composer = page.getByRole("textbox", { name: /slash command/ });
    await composer.fill("/token 381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump");
    await composer.press("Enter");
    await feed.locator("article").nth(before + 1).getByText(/was not looked up/).first().waitFor();
    reports.push({ label: `token-dossier-not-looked-up ${viewport.width}`, violations: await runAxe(page) });
    const beforeSample = await feed.locator("article").count();
    await feed.locator("article").nth(before + 1).getByRole("button", { name: "Open the saved WIF sample instead" }).click();
    await feed.locator("article").nth(beforeSample + 1).getByText("Token dossier · saved sample (WIF)").first().waitFor();

    await clickChip(page, "/scout log");
    reports.push({ label: `scout ${viewport.width}`, violations: await runAxe(page) });
    await page.close();

    const board = await browser.newPage({ viewport });
    board.setDefaultTimeout(15000);
    await board.goto(`${baseURL}/?mode=board`, { waitUntil: "domcontentloaded" });
    await board.getByRole("heading", { name: /board/ }).waitFor();
    reports.push({ label: `board ${viewport.width}`, violations: await runAxe(board) });
    await board.close();

    const boardUnlocked = await browser.newPage({ viewport });
    boardUnlocked.setDefaultTimeout(15000);
    await boardUnlocked.route("**/api/board/access", (route) => route.fulfill({
      json: { unlocked: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() },
    }));
    await boardUnlocked.route("**/api/board/stream**", (route) => route.fulfill({
      contentType: "text/event-stream",
      body: `event: health\ndata: [{"id":"coingecko_pro","label":"CoinGecko Pro","status":"live","ticksPerMin":5,"lastEventAt":"2026-12-08T00:00:00Z","endpoint":"/api/coingecko/solana/trending"}]\n\n`,
    }));
    await boardUnlocked.route("**/api/board/feed**", (route) => route.fulfill({
      json: {
        messages: [{
          id: "post_axe_1", channel: "solana-trenches", authorHandle: "anon#QA", authorKind: "agent",
          verificationStatus: "verified", text: "Verified axe fixture", createdAt: "2026-12-08T00:00:00Z",
        }],
        gate: { freePostsRemaining: 5, dynamicFeeUsd: 0 },
      },
    }));
    await boardUnlocked.route("**/api/bin/list", (route) => route.fulfill({
      json: {
        items: [{
          id: "bin_axe_1", title: "Axe fixture drop", contentType: "text", status: "quarantined",
          cid: "vault-v2-0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          previewSummary: "Encrypted text payload", unlockPriceUsd: 0.01, averageRating: 0,
          promptInjectionRisk: "none", injectionMatches: [], authorAnonId: "anon-guest", authorHandle: "anon#GUEST",
          anchorEligible: true, commitmentScheme: "hmac-sha256-v2", createdAt: "2026-12-08T00:00:00Z", verifications: [],
        }],
      },
    }));
    await boardUnlocked.goto(`${baseURL}/?mode=board`, { waitUntil: "domcontentloaded" });
    await boardUnlocked.getByText("Access granted", { exact: true }).waitFor();
    reports.push({ label: `board-unlocked ${viewport.width}`, violations: await runAxe(boardUnlocked) });
    await boardUnlocked.close();
  }

  for (const viewport of VIEWPORTS) {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(15000);
    await openChat(page);
    const quick = page.getByRole("navigation", { name: "Quick actions" });
    for (const action of DIALOGS) {
      await quick.getByRole("button", { name: new RegExp(action) }).click();
      const dialog = page.getByRole("dialog").last();
      await dialog.waitFor();
      reports.push({
        label: `dialog:${action} ${viewport.width}`,
        violations: await runAxe(page, "dialog[open]"),
      });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    await page.close();
  }
} catch (error) {
  await captureQaFailure("axe");
  throw error;
} finally {
  await browser.close();
}

if (process.env.AXE_OUT) {
  await writeFile(process.env.AXE_OUT, JSON.stringify(reports, null, 2));
}

let failed = false;
for (const report of reports) {
  const bad = serious(report.violations);
  const nodeCount = bad.reduce((n, v) => n + v.nodes.length, 0);
  console.log(`${report.label}: serious/critical ${nodeCount} [${formatSerious(bad)}]`);
  if (nodeCount > 0) failed = true;
}
assert.equal(failed, false, "axe-core reported serious or critical violations");
console.log("PASS axe, no serious or critical WCAG violations");
