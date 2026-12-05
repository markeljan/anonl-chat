"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "anonl:alpha-ping";
const listeners = new Set<() => void>();

/** In-memory copy so the toggle still works where localStorage is blocked. */
let memory: boolean | null = null;

function readEnabled(): boolean {
  if (memory !== null) return memory;
  try {
    memory = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    memory = false;
  }
  return memory;
}

function writeEnabled(next: boolean): void {
  memory = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Storage unavailable (private mode, blocked site data): the in-memory value still applies.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    memory = event.newValue === "1";
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getServerSnapshot(): boolean {
  return false;
}

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (audioContext) return audioContext;
  const Ctor =
    window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioContext = new Ctor();
  } catch {
    audioContext = null;
  }
  return audioContext;
}

/**
 * Three-note synth chime (E5 · G#5 · B5). Synthesised, so there is no audio
 * asset to ship. Browsers keep the context suspended until a user gesture, so
 * the first audible chime is the one fired by switching the ping on.
 */
export function playAlphaChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);

  const start = ctx.currentTime + 0.01;
  [659.25, 830.61, 987.77].forEach((frequency, index) => {
    const at = start + index * 0.11;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.45);
  });
}

export interface AlphaPing {
  /** Whether the "You've Got Alpha" ping is on. Persisted per browser, off by default. */
  enabled: boolean;
  /** Turns the ping on or off. Turning it on plays a preview chime. */
  setEnabled: (next: boolean) => void;
  /** Plays the chime if the ping is enabled. Safe to call from effects. */
  ping: () => void;
}

export function useAlphaPing(): AlphaPing {
  const enabled = useSyncExternalStore(subscribe, readEnabled, getServerSnapshot);

  const setEnabled = useCallback((next: boolean) => {
    writeEnabled(next);
    if (next) playAlphaChime();
  }, []);

  const ping = useCallback(() => {
    if (readEnabled()) playAlphaChime();
  }, []);

  return { enabled, setEnabled, ping };
}
