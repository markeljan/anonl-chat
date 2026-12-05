import { afterEach, describe, expect, jest, test } from "bun:test";
import { scheduleShowModal } from "./ModalDialogShell";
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
