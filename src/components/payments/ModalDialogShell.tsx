"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Open `<dialog>` on the next task. `closedby="any"` treats the opener click as a
 * light-dismiss if showModal runs in the same turn as that click.
 */
export function scheduleShowModal(dialog: { open: boolean; showModal: () => void }): () => void {
  if (dialog.open) return () => {};
  const id = setTimeout(() => {
    try {
      dialog.showModal();
    } catch {
      // already open or not connected (jsdom / bun tests)
    }
  }, 0);
  return () => clearTimeout(id);
}

/** Give focus back to the control that opened a dialog, if that control is still on the page. */
export function returnFocusToOpener(opener: Pick<HTMLElement, "focus" | "isConnected"> | null): boolean {
  if (!opener?.isConnected) return false;
  opener.focus();
  return true;
}

/**
 * Native `<dialog>.showModal()` renders in the browser top layer above every `z-index`, trapping
 * third-party portalled modals (such as Privy wallet login) behind the dialog and its inert
 * backdrop. Close the native dialog first so wallet sign-in opens visibly and interactively on top.
 */
export function closeDialogThenConnect(
  dialog: Pick<HTMLDialogElement, "open" | "close"> | null | undefined,
  onClose: (() => void) | undefined,
  connect: () => void,
): void {
  if (dialog?.open) {
    dialog.close();
  } else {
    onClose?.();
  }
  connect();
}

export function useModalDialog(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        const active = document.activeElement;
        openerRef.current = active instanceof HTMLElement ? active : null;
        return scheduleShowModal(dialog);
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      const opener = openerRef.current;
      openerRef.current = null;
      onCloseRef.current();
      returnFocusToOpener(opener);
    };

    dialog.addEventListener("close", handleClose);

    // Safari fallback for <dialog closedby="any">
    let cleanupOutside: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
      // Unmounted while open (a parent that re-keys or drops the modal when it closes): no
      // "close" event fires, so focus would fall to <body>. Return it to the opener here.
      const opener = openerRef.current;
      openerRef.current = null;
      returnFocusToOpener(opener);
    };
  }, []);

  return dialogRef;
}

export function useCopyToClipboard(resetDelayMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [copyError, setCopyError] = useState("");

  const copyText = useCallback(
    async (text: string, key = "default") => {
      try {
        setCopyError("");
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, resetDelayMs);
        return true;
      } catch {
        setCopiedKey(null);
        setCopyError("Clipboard unavailable. Select and copy the displayed text manually.");
        return false;
      }
    },
    [resetDelayMs],
  );

  return { copiedKey, copyText, copyError };
}

export const DIALOG_CLOSEDBY_ANY = {
  closedby: "any",
} as Record<string, string>;

export function handleTablistKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  tabs: readonly string[],
  currentTab: string,
  onSelect: (tab: string) => void,
) {
  const idx = tabs.indexOf(currentTab);
  if (idx === -1) return;
  let nextIdx: number | null = null;
  if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
  else if (event.key === "ArrowLeft")
    nextIdx = (idx - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") nextIdx = 0;
  else if (event.key === "End") nextIdx = tabs.length - 1;

  if (nextIdx !== null) {
    event.preventDefault();
    const nextTab = tabs[nextIdx];
    onSelect(nextTab);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]',
    );
    buttons[nextIdx]?.focus();
  }
}
