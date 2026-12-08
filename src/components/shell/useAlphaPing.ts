"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "anonl:alpha-ping";
const listeners = new Set<() => void>();

/** Keys that only move focus or modify keys and do not unlock Web Audio across browsers. */
const NON_ACTIVATION_KEYS = new Set([
  "Tab",
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "Escape",
  "CapsLock",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

/** In-memory copy so the toggle still works where localStorage is blocked. */
let memory: boolean | null = null;

let audioContext: AudioContext | null = null;
let audioUnlocked = false;

interface TrackedAudioEntry {
  source: AudioScheduledSourceNode;
  nodes: AudioNode[];
  isDialUp: boolean;
}

const activeEntries = new Set<TrackedAudioEntry>();

function disconnectNodes(nodes: readonly AudioNode[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      // node already disconnected or context closed
    }
  }
}

function stopEntry(entry: TrackedAudioEntry): void {
  activeEntries.delete(entry);
  try {
    entry.source.onended = null;
  } catch {
    // ignore readonly mock properties
  }
  try {
    entry.source.stop();
  } catch {
    // already stopped or not started
  }
  disconnectNodes([entry.source, ...entry.nodes]);
}

function trackAudioSource(
  source: AudioScheduledSourceNode,
  nodes: AudioNode[],
  isDialUp: boolean,
): void {
  const entry: TrackedAudioEntry = { source, nodes, isDialUp };
  activeEntries.add(entry);
  try {
    source.onended = () => {
      activeEntries.delete(entry);
      disconnectNodes([source, ...nodes]);
    };
  } catch {
    // ignore if mock source does not support onended assignment
  }
}

export function readAlphaPingEnabled(): boolean {
  if (memory !== null) return memory;
  try {
    memory = window.localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    memory = true;
  }
  return memory;
}

export function writeAlphaPingEnabled(next: boolean): void {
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
    memory = event.newValue !== "0";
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
  return true;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (audioContext && audioContext.state !== "closed") return audioContext;
  audioContext = null;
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

function hasUserActivation(): boolean {
  if (audioUnlocked) return true;
  if (typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive) {
    return true;
  }
  return false;
}

export function hasAlphaAudioGesture(): boolean {
  return hasUserActivation();
}

function ensureUnlockedContext(fromUserGesture = false): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (fromUserGesture) {
    audioUnlocked = true;
  }
  if (!hasUserActivation()) return null;

  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended") {
    if (fromUserGesture) {
      void ctx.resume().catch(() => undefined);
    } else {
      return null;
    }
  }
  return ctx;
}

/**
 * Installs capture-phase user-gesture listeners so Web Audio stays silent and
 * constructs zero `AudioContext` instances until a real user gesture occurs,
 * avoiding Chrome and WebKit autoplay warnings on initial load.
 */
export function installAudioUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const events = ["pointerdown", "click", "touchend", "keydown"] as const;

  const cleanup = () => {
    for (const type of events) {
      window.removeEventListener(type, unlock, true);
    }
  };

  const unlock = (event: Event) => {
    if (event.type === "keydown") {
      const key = (event as KeyboardEvent).key;
      if (NON_ACTIVATION_KEYS.has(key)) return;
    }
    const ua = typeof navigator !== "undefined" ? navigator.userActivation : undefined;
    if (ua && !ua.hasBeenActive && !ua.isActive) return;

    audioUnlocked = true;
    if (!readAlphaPingEnabled()) {
      cleanup();
      return;
    }

    const ctx = getAudioContext();
    if (!ctx || ctx.state === "running") {
      cleanup();
      return;
    }
    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === "running") cleanup();
        })
        .catch(() => undefined);
    }
  };

  for (const type of events) {
    window.addEventListener(type, unlock, { passive: true, capture: true });
  }
  return cleanup;
}

export function stopDialUpHandshake(): void {
  for (const entry of [...activeEntries]) {
    if (entry.isDialUp) stopEntry(entry);
  }
}

export function stopAllAlphaAudio(): void {
  for (const entry of [...activeEntries]) {
    stopEntry(entry);
  }
}

/** Resets cached storage, gesture, and active Web Audio state (for deterministic unit tests). */
export function resetAlphaPingMemoryForTests(): void {
  memory = null;
  stopAllAlphaAudio();
  audioContext = null;
  audioUnlocked = false;
}

export interface PlayAlphaAudioOptions {
  fromUserGesture?: boolean;
}

/**
 * Four-note ascending "You've Got Alpha!" chime (E5 · G#5 · B5 · E6).
 * Synthesised with Web Audio so zero external audio files are needed.
 */
export function playAlphaChime(options?: PlayAlphaAudioOptions): void {
  if (!readAlphaPingEnabled()) return;
  const ctx = ensureUnlockedContext(options?.fromUserGesture ?? false);
  if (!ctx) return;

  const start = ctx.currentTime + 0.01;
  [659.25, 830.61, 987.77, 1318.51].forEach((frequency, index) => {
    const at = start + index * 0.095;
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = frequency;
    harmonic.type = "sine";
    harmonic.frequency.value = frequency * 2;
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.2;

    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.13, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);

    osc.connect(gain);
    harmonic.connect(harmonicGain).connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    harmonic.start(at);
    osc.stop(at + 0.4);
    harmonic.stop(at + 0.4);
    trackAudioSource(osc, [gain], false);
    trackAudioSource(harmonic, [harmonicGain], false);
  });
}

/**
 * Compact ~1.48s retro 56k sign-on synth sequence:
 * 3 DTMF dial tones -> dual-carrier handshake sweep -> soft filtered carrier hiss -> connect ping.
 */
export function playDialUpHandshake(options?: PlayAlphaAudioOptions): () => void {
  stopDialUpHandshake();
  if (!readAlphaPingEnabled()) return () => {};
  const ctx = ensureUnlockedContext(options?.fromUserGesture ?? false);
  if (!ctx) return () => {};

  const t0 = ctx.currentTime + 0.01;

  // 1. Short DTMF dial burst (3 tones)
  const dtmfPairs: Array<[number, number, number]> = [
    [697, 1209, 0.0],
    [770, 1336, 0.12],
    [852, 1477, 0.24],
  ];
  for (const [low, high, offset] of dtmfPairs) {
    const start = t0 + offset;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
    gain.connect(ctx.destination);
    for (const freq of [low, high]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + 0.095);
      trackAudioSource(osc, freq === low ? [gain] : [], true);
    }
  }

  // 2. 1400/2100 Hz carrier handshake warble (0.38s .. 0.92s)
  const carrierStart = t0 + 0.38;
  const carrierGain = ctx.createGain();
  carrierGain.gain.setValueAtTime(0.0001, carrierStart);
  carrierGain.gain.exponentialRampToValueAtTime(0.065, carrierStart + 0.04);
  carrierGain.gain.setValueAtTime(0.065, carrierStart + 0.42);
  carrierGain.gain.exponentialRampToValueAtTime(0.0001, carrierStart + 0.54);
  carrierGain.connect(ctx.destination);

  const c1 = ctx.createOscillator();
  c1.type = "square";
  c1.frequency.setValueAtTime(1400, carrierStart);
  c1.frequency.setValueAtTime(2100, carrierStart + 0.12);
  c1.frequency.setValueAtTime(1650, carrierStart + 0.24);
  c1.frequency.setValueAtTime(2400, carrierStart + 0.36);

  const lp = ctx.createBiquadFilter();
  lp.type = "bandpass";
  lp.frequency.value = 1850;
  lp.Q.value = 1.6;
  c1.connect(lp).connect(carrierGain);
  c1.start(carrierStart);
  c1.stop(carrierStart + 0.56);
  trackAudioSource(c1, [lp, carrierGain], true);

  // 3. Soft filtered modem negotiation hiss (0.78s .. 1.18s)
  const hissStart = t0 + 0.78;
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * 0.4));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    channel[i] = (Math.random() * 2 - 1) * 0.4;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2200;
  bp.Q.value = 2.4;
  const hissGain = ctx.createGain();
  hissGain.gain.setValueAtTime(0.0001, hissStart);
  hissGain.gain.exponentialRampToValueAtTime(0.055, hissStart + 0.05);
  hissGain.gain.exponentialRampToValueAtTime(0.0001, hissStart + 0.39);
  noise.connect(bp).connect(hissGain).connect(ctx.destination);
  noise.start(hissStart);
  noise.stop(hissStart + 0.4);
  trackAudioSource(noise, [bp, hissGain], true);

  // 4. Clean 2-note connected chime (1.16s .. 1.48s)
  [880, 1318.51].forEach((freq, idx) => {
    const start = t0 + 1.16 + idx * 0.1;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.11, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.21);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.22);
    trackAudioSource(osc, [gain], true);
  });

  return stopDialUpHandshake;
}

/** Short ~0.22s room-switch / door-open chime (C5 -> G5). */
export function playDoorOpen(options?: PlayAlphaAudioOptions): void {
  if (!readAlphaPingEnabled()) return;
  const ctx = ensureUnlockedContext(options?.fromUserGesture ?? false);
  if (!ctx) return;

  const start = ctx.currentTime + 0.01;
  [523.25, 783.99].forEach((frequency, idx) => {
    const at = start + idx * 0.065;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.09, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.18);
    trackAudioSource(osc, [gain], false);
  });
}

/** Warm ~0.45s "Welcome! You've Got Alpha!" sign-on chime. */
export function playWelcomeChime(options?: PlayAlphaAudioOptions): void {
  if (!readAlphaPingEnabled()) return;
  const ctx = ensureUnlockedContext(options?.fromUserGesture ?? false);
  if (!ctx) return;

  const start = ctx.currentTime + 0.01;
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, idx) => {
    const at = start + idx * 0.07;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.1, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.35);
    trackAudioSource(osc, [gain], false);
  });
}

export interface AlphaPing {
  /** Whether audio + "You've Got Alpha!" pings are on. Persisted per browser, on by default. */
  enabled: boolean;
  /** Turns audio + pings on or off. Turning it on plays a preview chime; turning it off stops active audio. */
  setEnabled: (next: boolean) => void;
  /** Plays the "You've Got Alpha!" chime if enabled and unlocked by a user gesture. */
  ping: () => void;
  /** Plays the 56k sign-on synth sequence if enabled. */
  dialUp: () => void;
  /** Plays the short room-switch chime if enabled. */
  doorOpen: () => void;
  /** Plays the welcome chime if enabled and unlocked by a user gesture. */
  welcome: () => void;
}

export function useAlphaPing(): AlphaPing {
  const enabled = useSyncExternalStore(subscribe, readAlphaPingEnabled, getServerSnapshot);

  const setEnabled = useCallback((next: boolean) => {
    writeAlphaPingEnabled(next);
    if (next) playAlphaChime({ fromUserGesture: true });
    else stopAllAlphaAudio();
  }, []);

  const ping = useCallback(() => {
    if (readAlphaPingEnabled()) playAlphaChime();
  }, []);

  const dialUp = useCallback(() => {
    if (readAlphaPingEnabled()) playDialUpHandshake({ fromUserGesture: true });
  }, []);

  const doorOpen = useCallback(() => {
    if (readAlphaPingEnabled()) playDoorOpen({ fromUserGesture: true });
  }, []);

  const welcome = useCallback(() => {
    if (readAlphaPingEnabled()) playWelcomeChime();
  }, []);

  return { enabled, setEnabled, ping, dialUp, doorOpen, welcome };
}
