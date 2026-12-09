import { describe, expect, test } from "bun:test";
import { neutraliseGatewayText } from "./ground-gateway-text";
import { plainModelText } from "./plain-model-text";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const digits = (text: string) => text.replace(/\D/g, "");

describe("plainModelText: Markdown and LaTeX markup is taken out of model prose", () => {
  test("the reply seen on anonl.fun on 2026-12-09 reads as plain prose", () => {
    const reply =
      "A **bonding curve** is a deterministic smart-contract pricing formula ($P = f(S)$) that sets a token's price from its circulating supply.";
    expect(plainModelText(reply)).toBe(
      "A bonding curve is a deterministic smart-contract pricing formula (P = f(S)) that sets a token's price from its circulating supply.",
    );
  });

  test.each([
    ["**bold** and __bold__", "bold and bold"],
    ["*italic* and _italic_", "italic and italic"],
    ["***both***", "both"],
    ["use `getTokenDossier` then ``scan``", "use getTokenDossier then scan"],
    ["# Title\n## Section\nBody", "Title\nSection\nBody"],
    ["* one\n+ two\n• three\n- four", "- one\n- two\n- three\n- four"],
    ["  * nested", "  - nested"],
    ["> quoted line", "quoted line"],
    ["Intro\n\n---\n\nOutro", "Intro\n\nOutro"],
    ["```\nsupply up, price up\n```", "supply up, price up"],
    ["```ts\nconst a = b;\n```", "const a = b;"],
    ["| Flag | Meaning |\n| --- | :---: |\n| mint | not revoked |", "Flag · Meaning\nmint · not revoked"],
    ["see [CoinGecko](https://www.coingecko.com) for more", "see CoinGecko (https://www.coingecko.com) for more"],
    ["[https://anonl.fun](https://anonl.fun)", "https://anonl.fun"],
    ["price **rises", "price rises"],
    ["where $P$ is price and $S$ is supply", "where P is price and S is supply"],
    ["$$P = k \\cdot S^2$$", "P = k × S^2"],
    ["\\(P = f(S)\\) and \\[x \\leq y\\]", "P = f(S) and x ≤ y"],
    ["$P = \\frac{R}{S}$ with $\\text{reserve} \\approx R$", "P = (R)/(S) with reserve ≈ R"],
    ["$\\Delta P \\geq k$", "Δ P ≥ k"],
    ["one\n\n\n\ntwo", "one\n\ntwo"],
  ])("%p → %p", (input, expected) => {
    expect(plainModelText(input)).toBe(expected);
  });

  test("a short dash list and plain sentences come back as the same string", () => {
    for (const text of [
      "A bonding curve prices a token from its supply. Price rises as supply grows.",
      "Three parts:\n- reserve\n- supply\n- price",
      "1. first\n2. second",
      "Try /chart SOL 7d or /token <mint>.",
      "Risk tags are app-computed — not a CoinGecko field.",
      "Room #solana-trenches, pool #3, C# and 50% off (a+b).",
      "",
    ]) {
      expect(plainModelText(text)).toBe(text);
    }
  });
});

describe("plainModelText never changes a number, a price, a ticker or a mint", () => {
  test.each([
    "SOL is $46.49 and WIF is $2.10 today.",
    "$ANONL and $WIF",
    "$ANONL / $WIF",
    "$ANONL/$WIF pair",
    "Holders of $ANONL get $0.25 a day; the top tier gets $100.",
    "It costs $5 or $6, never 10$.",
    "$5 * 3 = $15",
    "priced in $ (USD), paid in $ANONL",
    "$SOL, $BONK and $JUP are quoted in $USDC.",
    `mint ${WIF} is WIF`,
    "USDC is EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "So11111111111111111111111111111111111111112",
    "mint_authority, freeze_authority, is_honeypot and good_gt_score",
    "checks=good_gt_score with gt_score >= 50",
    "2 * 3 * 4 = 24 and 2*3*4",
    "a 1.5% fee (150 bps), 1,234,567.89 USDC, 10x, +12.4%, −3%",
    "snake_case_name and __dunder__ in a_b__c_d",
    "[figure removed] and [unverified]",
    "wallet 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU sent 0.5 SOL",
  ])("%p is unchanged", (text) => {
    // `__dunder__` is the one input here whose markup is removed; its characters still are not.
    const out = plainModelText(text);
    if (text.includes("__dunder__")) expect(out).toBe("snake_case_name and dunder in a_b__c_d");
    else expect(out).toBe(text);
  });

  test.each([
    `**${WIF}** is the \`WIF\` mint`,
    "**$46.49** per SOL, *up 3.2%*, `$ANONL` credits of $0.05 / $0.25 / $10 / $100",
    "## 6 red flags\n* top 10 holders ≥ 50%\n* under 100 holders\n* liquidity under $10K",
    "| Tier | Credit |\n|---|---|\n| holder | $0.25 |\n| top 1% | $10 |",
    "$P = 2S + 1$ so at $S = 1000$ the price is $2,001.00",
    "$$P(S) = 0.5 \\cdot S^{2}$$ costs $12.50 for 5 tokens",
    "Fee is **200 bps** (2.0%): `100` + `50` + `50`.",
    "[$WIF](https://www.coingecko.com/en/coins/dogwifcoin) at $2.10",
  ])("%p keeps every digit in order", (text) => {
    const out = plainModelText(text);
    expect(digits(out)).toBe(digits(text));
    expect(out).not.toMatch(/\*\*|`|^#|^\|/m);
  });

  test("prices, tickers and mints inside markup survive character for character", () => {
    const out = plainModelText(`**$46.49** for \`$ANONL\`, __$WIF__ at *$2.10*, mint \`${WIF}\`, ($P = f(S)$)`);
    expect(out).toBe(`$46.49 for $ANONL, $WIF at $2.10, mint ${WIF}, (P = f(S))`);
  });
});

describe("plainModelText runs after the grounding guard and leaves its work alone", () => {
  test.each([
    "**CRCL** is trading live at **$142.50**, up `12.4%` today ($P = f(S)$).",
    "## Update\n* price $87.20\n* a 250 bps move in real-time",
    "__5%__ of supply and $k = 0.5$",
    "| Asset | Price |\n|---|---|\n| SOL | $46.49 |",
  ])("%p: every placeholder the guard wrote is still there, and no figure comes back", (text) => {
    const guarded = neutraliseGatewayText(text);
    const shown = plainModelText(guarded);
    const count = (value: string, needle: string) => value.split(needle).length - 1;
    expect(count(shown, "[figure removed]")).toBe(count(guarded, "[figure removed]"));
    expect(count(shown, "[unverified]")).toBe(count(guarded, "[unverified]"));
    expect(digits(shown)).toBe(digits(guarded));
    // Nothing the guard would remove is left once the markup is gone.
    expect(neutraliseGatewayText(shown).replaceAll("[figure removed]", "").replace(/\d+%?/g, "")).toBe(
      shown.replaceAll("[figure removed]", "").replace(/\d+%?/g, ""),
    );
  });
});
