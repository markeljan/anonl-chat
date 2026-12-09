import { describe, expect, test } from "bun:test";
import { chatErrorText } from "./chat-error-text";

describe("chatErrorText", () => {
  test("a 429 body reads as a sentence with the wait", () => {
    expect(chatErrorText('{"error":"rate_limited","retryAfterSeconds":3}')).toBe(
      "Too many messages in a minute. Try again in 3 s.",
    );
  });
  test("a 429 body without a usable wait still reads as a sentence", () => {
    expect(chatErrorText('{"error":"rate_limited"}')).toBe("Too many messages in a minute. Try again shortly.");
  });
  test("a network failure names the connection", () => {
    expect(chatErrorText("Failed to fetch")).toContain("Connection problem");
  });
  test("no raw body, JSON or not, reaches the banner", () => {
    for (const raw of ['{"error":"internal","detail":"postgres://u:p@h/db"}', "<html>502</html>", "", undefined]) {
      const text = chatErrorText(raw);
      expect(text).toBe("The desk could not answer that one. Try again in a moment.");
    }
  });
});
