/**
 * The text part the server adds after a model reply must not be glued to the model's last word:
 * the page joins a message's text parts with nothing between them.
 */
import { describe, expect, test } from "bun:test";
import type { UIMessageChunk } from "ai";
import { withAppendedText, withServerText } from "./gateway-reply-text";

const reply = (text: string): UIMessageChunk[] =>
  [
    { type: "start" },
    { type: "start-step" },
    ...(text ? [{ type: "text-start", id: "t1" }, { type: "text-delta", id: "t1", delta: text }, { type: "text-end", id: "t1" }] : []),
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ] as UIMessageChunk[];
const joined = (chunks: readonly UIMessageChunk[]) => chunks.map((chunk) => (chunk.type === "text-delta" ? chunk.delta : "")).join("");
const LINE = "AnOnL.fun shows market and onchain data, not investment advice.";

describe("withAppendedText", () => {
  test.each([
    ["It screens long-tail Solana pools.", `It screens long-tail Solana pools. ${LINE}`],
    ["No full stop at the end", `No full stop at the end ${LINE}`],
    ["Ends with a space. ", `Ends with a space. ${LINE}`],
    ["Ends with a line break.\n", `Ends with a line break.\n${LINE}`],
    ["", LINE],
  ])("%j", (prose, expected) => {
    const out = withAppendedText(reply(prose), LINE);
    expect(joined(out)).toBe(expected);
    // The added part sits inside the last step, before it closes.
    expect(out.at(-1)?.type).toBe("finish");
    expect(out.at(-2)?.type).toBe("finish-step");
    expect(out.at(-3)?.type).toBe("text-end");
  });

  test("text that already starts with white space gets no second separator", () => {
    expect(joined(withAppendedText(reply("One."), ` ${LINE}`))).toBe(`One. ${LINE}`);
  });

  test("prose split over several deltas is read as a whole", () => {
    const chunks = [
      { type: "start" },
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", delta: "Solana " },
      { type: "text-delta", id: "t1", delta: "pools." },
      { type: "text-end", id: "t1" },
      { type: "finish" },
    ] as UIMessageChunk[];
    expect(joined(withAppendedText(chunks, LINE))).toBe(`Solana pools. ${LINE}`);
  });

  test("the server's own replacement text is written as given", () => {
    expect(joined(withServerText(reply("model words."), LINE))).toBe(LINE);
  });
});
