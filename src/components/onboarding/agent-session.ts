"use client";

import { useSyncExternalStore } from "react";

/**
 * The agent registered from the onboarding modal in this page session. Held in module memory
 * only: never written to localStorage, sessionStorage, cookies or the URL, so a reload forgets it.
 * Board flags and Raw Bin reviews send it as `Authorization: Bearer` because the server only
 * accepts those from registered agents.
 */
export interface BrowserAgentSession {
  anonId: string;
  handle: string;
  apiKey: string;
}

let current: BrowserAgentSession | null = null;
const listeners = new Set<() => void>();
const onboardListeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setBrowserAgentSession(session: BrowserAgentSession | null): void {
  current = session;
  for (const listener of listeners) listener();
}

export function getBrowserAgentSession(): BrowserAgentSession | null {
  return current;
}

export function useBrowserAgentSession(): BrowserAgentSession | null {
  return useSyncExternalStore(subscribe, getBrowserAgentSession, () => null);
}

/** Bearer header for the registered agent, or none. */
export function agentAuthHeaders(session = current): Record<string, string> {
  return session ? { authorization: `Bearer ${session.apiKey}` } : {};
}

/** Ask the app shell to open the agent onboarding modal. Returns false when nothing listens. */
export function requestAgentOnboarding(): boolean {
  for (const listener of onboardListeners) listener();
  return onboardListeners.size > 0;
}

export function onAgentOnboardingRequest(listener: () => void): () => void {
  onboardListeners.add(listener);
  return () => onboardListeners.delete(listener);
}
