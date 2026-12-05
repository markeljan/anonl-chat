"use client";

import { useSyncExternalStore } from "react";

// The pane choosers disappear at Tailwind's lg breakpoint.
const tabbedLayout = "(width < 64rem)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(tabbedLayout);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const getSnapshot = () => window.matchMedia(tabbedLayout).matches;
const getServerSnapshot = () => false;

export function useTabPanelProps() {
  const tabbed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (id: string) => tabbed
    ? { id, role: "tabpanel" as const, "aria-labelledby": `${id}-tab` }
    : { id };
}
