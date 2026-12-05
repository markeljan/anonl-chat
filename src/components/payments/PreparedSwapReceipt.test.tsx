import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PreparedSwapReceipt } from "./PreparedSwapReceipt";

test("a prepared swap receipt presents the exact unsigned transaction for copying", () => {
  const response = { transaction: "cHJlcGFyZWQ=", grant: { grantId: "sample" } };
  const html = renderToStaticMarkup(<PreparedSwapReceipt delivery={response} />);
  expect(html).toContain(response.transaction);
  expect(html).toContain("Copy unsigned transaction");
});

test("a grant without a transaction has no copy transaction control", () => {
  expect(renderToStaticMarkup(<PreparedSwapReceipt delivery={{ grant: {} }} />)).toBe("");
});
