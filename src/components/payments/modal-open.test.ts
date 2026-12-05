import { afterEach, describe, expect, jest, test } from "bun:test";
import { returnFocusToOpener, scheduleShowModal } from "./ModalDialogShell";
import { CHAT_QUICK_PROMPTS } from "@/components/AnOnLApp";
import { TAGLINE } from "@/components/shell/copy";

afterEach(() => {
  jest.useRealTimers();
});

describe("scheduleShowModal", () => {
  test("does not call showModal in the same turn as the opener click", () => {
    jest.useFakeTimers();
    let calls = 0;
    const dialog = { open: false, showModal: () => { calls += 1; } };
    const cancel = scheduleShowModal(dialog);
    expect(calls).toBe(0);
    jest.runAllTimers();
    expect(calls).toBe(1);
    cancel();
  });

  test("skips showModal when the dialog is already open", () => {
    jest.useFakeTimers();
    let calls = 0;
    const dialog = { open: true, showModal: () => { calls += 1; } };
    scheduleShowModal(dialog);
    jest.runAllTimers();
    expect(calls).toBe(0);
  });

  test("cancel before the timeout leaves the dialog closed", () => {
    jest.useFakeTimers();
    let calls = 0;
    const dialog = { open: false, showModal: () => { calls += 1; } };
    const cancel = scheduleShowModal(dialog);
    cancel();
    jest.runAllTimers();
    expect(calls).toBe(0);
  });
});

describe("returnFocusToOpener", () => {
  test("focuses an opener that is still on the page", () => {
    let focused = 0;
    expect(returnFocusToOpener({ isConnected: true, focus: () => { focused += 1; } })).toBe(true);
    expect(focused).toBe(1);
  });

  test("leaves focus alone when the opener is gone or unknown", () => {
    let focused = 0;
    expect(returnFocusToOpener({ isConnected: false, focus: () => { focused += 1; } })).toBe(false);
    expect(returnFocusToOpener(null)).toBe(false);
    expect(focused).toBe(0);
  });
});

describe("first-impression polish", () => {
  test("the first command chip is the long-tail scan", () => {
    expect(CHAT_QUICK_PROMPTS.map((item) => item.label)).toEqual([
      "/scan pools",
      "/rwa CRCL",
      "/swap Blink",
      "/chart SOL",
      "/scout log",
      "/alpha",
      "/bin",
      "/vault",
      "/launch",
      "/recap",
    ]);
  });

  test("the top-bar tagline is the owner brand line", () => {
    expect(TAGLINE).toBe("Where agents talk and humans trade.");
  });
});
