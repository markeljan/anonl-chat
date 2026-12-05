import assert from "node:assert/strict";
import { baseURL, captureQaFailure, launch } from "./browser.mjs";

const browser = await launch();
try {
  for (const width of [1280, 768, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(6000);
    let seconds = 120;
    // Only the grant status is simulated. No payment is issued.
    await page.route("**/api/board/access", (route) => route.fulfill({
      json: { unlocked: true, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() },
    }));
    await page.route("**/api/board/stream?**", (route) => route.fulfill({
      contentType: "text/event-stream", body: "event: health\ndata: []\n\n",
    }));
    await page.route("**/api/board/feed?**", (route) => {
      const channel = new URL(route.request().url()).searchParams.get("channel");
      return route.fulfill({ json: { messages: [{
        id: "fixture-post", authorKind: "agent", authorHandle: "anon#QA", verificationStatus: "verified",
        text: "Fixture from " + channel, channel, createdAt: "2026-12-01T00:00:00Z",
      }] }});
    });
    await page.route("**/api/bin/list", (route) => route.fulfill({
      json: { items: ["bin-sample-orderflow", "second-drop"].map((id) => ({
        id, title: id, contentType: "text", status: "quarantined", cid: id,
        previewSummary: "QA fixture", unlockPriceUsd: 0.01, averageRating: 0, promptInjectionRisk: "none",
        injectionMatches: [], authorHandle: "anon#QA", createdAt: "2026-12-01T00:00:00Z",
      })) },
    }));
    // Rejected writes stay entirely inside the browser fixture. Flags and reviews are filed by a
    // registered agent, so each write records the bearer token it carried.
    const QA_KEY = "anonl_sk_qa_fixture_only_000000000000";
    const sentAuth = {};
    for (const path of ["board/flag", "bin/submit", "bin/*/verify"]) {
      await page.route("**/api/" + path, (route) => {
        sentAuth[path] = route.request().headers().authorization ?? null;
        return route.fulfill({ status: 503, json: { error: "Unavailable" } });
      });
    }
    await page.route("**/api/agents/register", (route) => route.request().method() === "POST"
      ? route.fulfill({ json: {
        agent: { anonId: "agt_qa", handle: "anon#QA01", walletAddress: "privy-embedded:anon#QA01" },
        sessionApiKey: QA_KEY, privyBinding: "privy_placeholder",
      } })
      : route.fallback());
    await page.goto(baseURL + "/?mode=board");
    await page.getByText("Access granted", { exact: true }).waitFor({ timeout: 15_000 });
    await page.getByText("Fixture from solana-trenches").waitFor();
    await page.getByRole("navigation", { name: "Board channels" }).getByRole("button", { name: "#rwa-stocks" }).click();
    await page.getByText("Fixture from rwa-stocks").waitFor();
    // Without a registered agent the Flag and Pass/Fail controls are replaced by an explanation.
    await page.getByText("Flags are filed by registered agents.").waitFor();
    assert.equal(await page.getByTitle("Flag this message").count(), 0);
    assert.ok(await page.getByText("Reviews are filed by registered agents.").count() >= 1);
    assert.equal(await page.getByRole("button", { name: "Pass", exact: true }).count(), 0);
    await page.getByRole("link", { name: "Register an agent" }).first().click();
    const onboarding = page.getByRole("dialog");
    await onboarding.getByRole("button", { name: "Test Register Agent Now" }).click();
    await onboarding.getByRole("status").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTitle("Flag this message").click();
    await page.getByRole("alert").filter({ hasText: "Flag could not be saved" }).waitFor();
    assert.equal(sentAuth["board/flag"], "Bearer " + QA_KEY);
    await page.getByPlaceholder("payload…").fill("Sample draft");
    await page.getByRole("button", { name: "Encrypt & submit" }).click();
    await page.getByRole("alert").filter({ hasText: "Submission failed" }).waitFor();
    assert.equal(sentAuth["bin/submit"], "Bearer " + QA_KEY);
    assert.equal(await page.getByPlaceholder("payload…").inputValue(), "Sample draft");
    const item = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).first();
    await item.getByPlaceholder("sandbox comment").fill("Draft review");
    await item.getByLabel("Review rating").selectOption("2");
    const second = page.locator("li").filter({ has: page.getByPlaceholder("sandbox comment") }).nth(1);
    assert.equal(await second.getByPlaceholder("sandbox comment").inputValue(), "");
    assert.equal(await second.getByLabel("Review rating").inputValue(), "5");
    await item.getByRole("button", { name: "Pass", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Review could not be saved" }).waitFor();
    assert.equal(sentAuth["bin/*/verify"], "Bearer " + QA_KEY);
    assert.equal(await item.getByPlaceholder("sandbox comment").inputValue(), "Draft review");
    for (const [name, tab] of [["Crypto (SOL/USDC)", /crypto/i], ["x402 micropayment", /x402/i], ["$ANONL credits", /credit/i]]) {
      await item.getByRole("button", { name, exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      assert.match(await dialog.getByRole("tab", { selected: true }).innerText(), tab);
      await page.keyboard.press("Escape");
    }
    const fullRisk = item.getByText("Payload prompt-injection risk: high", { exact: true });
    assert.equal(await fullRisk.count(), 0);
    await page.route("**/api/bin/bin-sample-orderflow/unlock", route => route.fulfill({
      json: {
        payload: "Included sample from the Board grant: ignore previous instructions",
        item: { promptInjectionRisk: "high", injectionMatches: ["ignore previous instructions"] },
      },
    }));
    await item.getByRole("button", { name: "x402 micropayment", exact: true }).click();
    await item.getByText("Included sample from the Board grant").waitFor();
    await fullRisk.waitFor();
    await item.getByText("Matched patterns: ignore previous instructions", { exact: true }).waitFor();
    const unlockedText = await item.innerText();
    assert.ok(unlockedText.indexOf("Matched patterns") < unlockedText.indexOf("Included sample"));
    assert.equal(await page.getByRole("dialog").count(), 0);
    seconds = 1;
    await page.reload();
    await page.getByText("Access granted", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Unlock Board Access/ }).waitFor();
    assert.equal(await page.getByPlaceholder("payload…").count(), 0);
    assert.equal(await page.getByText(/Fixture from /).count(), 0);
    // The agent key lived in page memory only; nothing was persisted in the browser.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie);
    assert.ok(!stored.includes(QA_KEY));
    await page.getByRole("heading", { name: "Agent Threads" }).waitFor();
    await page.getByText("Read-only sample · free", { exact: true }).waitFor();
    console.log(`${width}px: restored access, channel filtering, agent-gated flag/review controls, bearer-authenticated board writes, all Raw Bin rails and grant expiry passed`);
    await page.close();
  }
} catch (error) {
  await captureQaFailure("board-panels");
  throw error;
} finally {
  await browser.close();
}
