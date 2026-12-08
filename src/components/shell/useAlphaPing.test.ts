import { afterEach, describe, expect, test } from "bun:test";
import {
  hasAlphaAudioGesture,
  installAudioUnlock,
  playAlphaChime,
  playDialUpHandshake,
  playDoorOpen,
  playWelcomeChime,
  readAlphaPingEnabled,
  resetAlphaPingMemoryForTests,
  stopAllAlphaAudio,
  stopDialUpHandshake,
  writeAlphaPingEnabled,
} from "./useAlphaPing";

const originalWindow = globalThis.window;
const originalNavigator = globalThis.navigator;

interface MockAudioStats {
  contextsCreated: number;
  resumeCalls: number;
  oscillatorsStarted: number;
  oscillatorsStopped: number;
  bufferSourcesStarted: number;
  bufferSourcesStopped: number;
  disconnectedNodes: number;
  sources: Array<{
    stop: () => void;
    onended: (() => void) | null;
    stopped: boolean;
  }>;
}

function installMockWindow(
  initial: Record<string, string> = {},
  options: { withAudio?: boolean; initialAudioState?: "running" | "suspended"; userActivation?: { hasBeenActive: boolean; isActive: boolean } } = {},
) {
  const store = new Map<string, string>(Object.entries(initial));
  const eventListeners = new Map<string, Set<(event: Event) => void>>();
  const stats: MockAudioStats = {
    contextsCreated: 0,
    resumeCalls: 0,
    oscillatorsStarted: 0,
    oscillatorsStopped: 0,
    bufferSourcesStarted: 0,
    bufferSourcesStopped: 0,
    disconnectedNodes: 0,
    sources: [],
  };

  class MockAudioNode {
    connect(target: unknown) {
      return target;
    }
    disconnect() {
      stats.disconnectedNodes += 1;
    }
  }

  class MockAudioParam {
    value = 0;
    setValueAtTime(val: number) {
      this.value = val;
    }
    exponentialRampToValueAtTime(val: number) {
      this.value = val;
    }
  }

  class MockGainNode extends MockAudioNode {
    gain = new MockAudioParam();
  }

  class MockBiquadFilterNode extends MockAudioNode {
    type = "bandpass";
    frequency = new MockAudioParam();
    Q = new MockAudioParam();
  }

  class MockOscillatorNode extends MockAudioNode {
    type = "sine";
    frequency = new MockAudioParam();
    onended: (() => void) | null = null;
    stopped = false;
    start() {
      stats.oscillatorsStarted += 1;
    }
    stop() {
      if (this.stopped) return;
      this.stopped = true;
      stats.oscillatorsStopped += 1;
    }
  }

  class MockBufferSourceNode extends MockAudioNode {
    buffer: unknown = null;
    onended: (() => void) | null = null;
    stopped = false;
    start() {
      stats.bufferSourcesStarted += 1;
    }
    stop() {
      if (this.stopped) return;
      this.stopped = true;
      stats.bufferSourcesStopped += 1;
    }
  }

  class MockAudioContext {
    currentTime = 0;
    sampleRate = 44100;
    state: "running" | "suspended" | "closed" = options.initialAudioState ?? "running";
    destination = new MockAudioNode();
    constructor() {
      stats.contextsCreated += 1;
    }
    resume() {
      stats.resumeCalls += 1;
      this.state = "running";
      return Promise.resolve();
    }
    createOscillator() {
      const node = new MockOscillatorNode();
      stats.sources.push(node);
      return node;
    }
    createGain() {
      return new MockGainNode();
    }
    createBiquadFilter() {
      return new MockBiquadFilterNode();
    }
    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }
    createBufferSource() {
      const node = new MockBufferSourceNode();
      stats.sources.push(node);
      return node;
    }
  }

  const mockWindow: Record<string, unknown> = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
    addEventListener: (type: string, fn: (event: Event) => void) => {
      let set = eventListeners.get(type);
      if (!set) {
        set = new Set();
        eventListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: (event: Event) => void) => {
      eventListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (type: string, event: Event) => {
      for (const fn of [...(eventListeners.get(type) ?? [])]) {
        fn(event);
      }
    },
  };

  if (options.withAudio) {
    mockWindow.AudioContext = MockAudioContext;
  }
  if (options.userActivation) {
    (globalThis as unknown as { navigator: unknown }).navigator = {
      userActivation: options.userActivation,
    };
  }

  (globalThis as unknown as { window: unknown }).window = mockWindow;
  return {
    store,
    stats,
    eventListeners,
    dispatch: (type: string, event: Record<string, unknown> = {}) => {
      (mockWindow.dispatchEvent as (t: string, e: Event) => void)(type, { type, ...event } as unknown as Event);
    },
  };
}

afterEach(() => {
  resetAlphaPingMemoryForTests();
  if (originalWindow === undefined) {
    delete (globalThis as unknown as { window?: unknown }).window;
  } else {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  }
  if (originalNavigator === undefined) {
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  } else {
    (globalThis as unknown as { navigator: unknown }).navigator = originalNavigator;
  }
});

describe("useAlphaPing defaults and persistence", () => {
  test("defaults to enabled when localStorage has no prior mute preference", () => {
    installMockWindow({});
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(true);
  });

  test("stays muted when localStorage holds '0' and re-enables cleanly", () => {
    const { store } = installMockWindow({ "anonl:alpha-ping": "0" });
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(false);

    writeAlphaPingEnabled(true);
    expect(store.get("anonl:alpha-ping")).toBe("1");
    expect(readAlphaPingEnabled()).toBe(true);

    writeAlphaPingEnabled(false);
    expect(store.get("anonl:alpha-ping")).toBe("0");
    expect(readAlphaPingEnabled()).toBe(false);
  });

  test("off preference persists across simulated page reloads", () => {
    const { store } = installMockWindow({});
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(true);

    writeAlphaPingEnabled(false);
    expect(store.get("anonl:alpha-ping")).toBe("0");

    // Simulate reload: clear in-memory cache while preserving localStorage.
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(false);
  });

  test("defaults to enabled even when localStorage throws", () => {
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: () => {
          throw new Error("storage blocked");
        },
        setItem: () => {
          throw new Error("storage blocked");
        },
      },
    };
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(true);
    writeAlphaPingEnabled(false);
    expect(readAlphaPingEnabled()).toBe(false);
  });
});

describe("useAlphaPing gesture gate, mute enforcement, and node cleanup", () => {
  test("creates zero AudioContext instances and plays nothing before a user gesture even when enabled", () => {
    const { stats } = installMockWindow({}, { withAudio: true });
    resetAlphaPingMemoryForTests();

    expect(readAlphaPingEnabled()).toBe(true);
    expect(hasAlphaAudioGesture()).toBe(false);

    playAlphaChime();
    playDialUpHandshake();
    playDoorOpen();
    playWelcomeChime();

    expect(stats.contextsCreated).toBe(0);
    expect(stats.oscillatorsStarted).toBe(0);
    expect(stats.bufferSourcesStarted).toBe(0);
  });

  test("installAudioUnlock ignores non-activation keys and unlocks all four sounds on a real gesture", async () => {
    const activation = { hasBeenActive: false, isActive: false };
    const { stats, dispatch, eventListeners } = installMockWindow(
      {},
      { withAudio: true, initialAudioState: "suspended", userActivation: activation },
    );
    resetAlphaPingMemoryForTests();

    const uninstall = installAudioUnlock();
    expect(eventListeners.get("click")?.size).toBe(1);

    // Focus navigation keys (Tab, Escape) must not unlock or construct AudioContext.
    dispatch("keydown", { key: "Tab" });
    dispatch("keydown", { key: "Escape" });
    expect(hasAlphaAudioGesture()).toBe(false);
    expect(stats.contextsCreated).toBe(0);

    // Real pointer/click activation unlocks and resumes the AudioContext.
    activation.hasBeenActive = true;
    activation.isActive = true;
    dispatch("click");
    await Promise.resolve();

    expect(hasAlphaAudioGesture()).toBe(true);
    expect(stats.contextsCreated).toBe(1);
    expect(stats.resumeCalls).toBe(1);
    expect(eventListeners.get("click")?.size ?? 0).toBe(0);

    playAlphaChime();
    playDialUpHandshake();
    playDoorOpen();
    playWelcomeChime();

    expect(stats.oscillatorsStarted).toBeGreaterThan(10);
    expect(stats.bufferSourcesStarted).toBe(1);

    uninstall();
  });

  test("all four sounds stay silent when muted, even when called from a user gesture", () => {
    const { stats } = installMockWindow({ "anonl:alpha-ping": "0" }, { withAudio: true });
    resetAlphaPingMemoryForTests();
    expect(readAlphaPingEnabled()).toBe(false);

    playAlphaChime({ fromUserGesture: true });
    playDialUpHandshake({ fromUserGesture: true });
    playDoorOpen({ fromUserGesture: true });
    playWelcomeChime({ fromUserGesture: true });

    expect(stats.contextsCreated).toBe(0);
    expect(stats.oscillatorsStarted).toBe(0);
    expect(stats.bufferSourcesStarted).toBe(0);
  });

  test("stopDialUpHandshake and stopAllAlphaAudio stop and disconnect active nodes cleanly", () => {
    const { stats } = installMockWindow({}, { withAudio: true });
    resetAlphaPingMemoryForTests();

    playDialUpHandshake({ fromUserGesture: true });
    const dialOscCount = stats.oscillatorsStarted;
    const dialBufCount = stats.bufferSourcesStarted;
    expect(dialOscCount).toBeGreaterThan(0);
    expect(dialBufCount).toBe(1);

    // Stopping dial-up stops only dial-up sources, not subsequent welcome chime.
    stopDialUpHandshake();
    expect(stats.oscillatorsStopped).toBe(dialOscCount);
    expect(stats.bufferSourcesStopped).toBe(dialBufCount);
    expect(stats.disconnectedNodes).toBeGreaterThan(0);

    // Playing welcome chime adds nodes that stopAllAlphaAudio cleans up on mute/unmount.
    playWelcomeChime({ fromUserGesture: true });
    const totalOsc = stats.oscillatorsStarted;
    expect(totalOsc).toBeGreaterThan(dialOscCount);

    stopAllAlphaAudio();
    expect(stats.oscillatorsStopped).toBe(totalOsc);
  });

  test("natural onended callback disconnects finished nodes without errors", () => {
    const { stats } = installMockWindow({}, { withAudio: true });
    resetAlphaPingMemoryForTests();

    playDoorOpen({ fromUserGesture: true });
    const beforeDisconnects = stats.disconnectedNodes;
    for (const src of stats.sources) {
      src.onended?.();
    }
    expect(stats.disconnectedNodes).toBeGreaterThan(beforeDisconnects);
  });
});
