import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TopModeToggle } from "./TopModeToggle";

describe("quick-action labels", () => {
  const html = renderToStaticMarkup(
    createElement(TopModeToggle, { mode: "aol", onModeChange() {} }),
  );

  test("phone labels stay short and the accessible name stays full", () => {
    expect(html).toContain('aria-label="Onboard Agent"');
    expect(html).toContain('aria-label="$ANONL Launchpad"');
    expect(html).toContain('aria-label="Shielded Vault"');
    expect(html).toContain('aria-label="Universal Pay"');
    expect(html).not.toContain('aria-label="Referrals"');
    expect(html).not.toContain('aria-label="Referrals 25%"');
    expect(html).toContain(">Onboard</span>");
    expect(html).toContain(">Referrals</span>");
    expect(html).toContain(">Launchpad</span>");
    expect(html).toContain(">Vault</span>");
    expect(html).toContain(">Pay</span>");
    expect(html).toContain("25%");
  });

  test("desktop still has the long visible names", () => {
    expect(html).toContain("Onboard Agent");
    expect(html).toContain("$ANONL Launchpad");
    expect(html).toContain("Shielded Vault");
    expect(html).toContain("Universal Pay");
  });
});
