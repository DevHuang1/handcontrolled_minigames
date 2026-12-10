// Unified Web Audio API Synthesizer for Sentio (Chess, Minigames, Racing & UI)

import type { Spell } from "@/lib/wandDuel";

const MUTE_STORAGE_KEY = "sentio:soundMuted";

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;
let soundMuted = false;
let muteInitialized = false;
let unlockListenersAttached = false;
const muteListeners = new Set<(muted: boolean) => void>();
const lastPlayedAt = new Map<string, number>();

function initMuteFromStorage() {
  if (muteInitialized || typeof window === "undefined") return;
  muteInitialized = true;
  try {
    const stored = window.localStorage.getItem(MUTE_STORAGE_KEY);
    if (stored === "true") soundMuted = true;
    else if (stored === "false") soundMuted = false;
  } catch {
    // Ignore storage errors (private mode, SSR, etc.)
  }
}

function attachUnlockListeners() {
  if (unlockListenersAttached || typeof window === "undefined") return;
  unlockListenersAttached = true;
  const unlock = () => {
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
}

function getAudioEngine(): { ctx: AudioContext; out: AudioNode } | null {
  if (typeof window === "undefined") return null;
  initMuteFromStorage();
  if (soundMuted) return null;
  attachUnlockListeners();

  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, audioCtx.currentTime);
    compressor.knee.setValueAtTime(18, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.15, audioCtx.currentTime);

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.85, audioCtx.currentTime);
    masterGain.connect(compressor);
    compressor.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return { ctx: audioCtx, out: masterGain ?? audioCtx.destination };
}

function canPlayThrottled(key: string, minGapMs: number): boolean {
  const now = performance.now();
  const prev = lastPlayedAt.get(key) ?? 0;
  if (now - prev < minGapMs) return false;
  lastPlayedAt.set(key, now);
  return true;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

const noiseBufferCache = new Map<string, AudioBuffer>();

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  decayPower = 0.25,
): AudioBuffer {
  // Cache by duration/decay/sample-rate: rally sounds fire dozens of times a
  // minute and re-allocating a fresh buffer per hit caused needless GC churn.
  const key = `${Math.round(durationSec * 1000)}:${decayPower}:${ctx.sampleRate}`;
  const cached = noiseBufferCache.get(key);
  if (cached) return cached;
  const size = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i += 1) {
    const env = decayPower > 0 ? Math.exp(-i / (size * decayPower)) : 1;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  if (noiseBufferCache.size >= 32) {
    const oldest = noiseBufferCache.keys().next().value;
    if (oldest) noiseBufferCache.delete(oldest);
  }
  noiseBufferCache.set(key, buffer);
  return buffer;
}

/** Per-hit pitch humanization so repeated impacts never sound identical. */
function vary(freq: number, amount = 0.055): number {
  return freq * (1 + (Math.random() * 2 - 1) * amount);
}

function playTone(
  ctx: AudioContext,
  out: AudioNode,
  opts: {
    type?: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    gain: number;
    duration: number;
    delay?: number;
    attack?: number;
  },
) {
  const start = ctx.currentTime + (opts.delay ?? 0);
  const end = start + opts.duration;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(Math.max(20, opts.freqStart), start);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), end);
  }

  const attack = opts.attack ?? 0.004;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(
    Math.max(0.0002, opts.gain),
    start + Math.min(attack, opts.duration * 0.4),
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gain);
  gain.connect(out);
  osc.start(start);
  osc.stop(end + 0.01);
}

function playFilteredNoise(
  ctx: AudioContext,
  out: AudioNode,
  opts: {
    duration: number;
    filterType: BiquadFilterType;
    freqStart: number;
    freqEnd?: number;
    Q?: number;
    gain: number;
    delay?: number;
    decayPower?: number;
  },
) {
  const start = ctx.currentTime + (opts.delay ?? 0);
  const end = start + opts.duration;
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, opts.duration, opts.decayPower ?? 0.25);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), start);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.freqEnd),
      end,
    );
  }
  filter.Q.setValueAtTime(opts.Q ?? 1.5, start);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0002, opts.gain), start);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(start);
  src.stop(end + 0.01);
}

export function setSoundMuted(muted: boolean) {
  initMuteFromStorage();
  soundMuted = muted;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
    } catch {
      // Ignore storage errors
    }
  }
  for (const listener of muteListeners) {
    listener(soundMuted);
  }
}

export function isSoundMuted(): boolean {
  initMuteFromStorage();
  return soundMuted;
}

export function toggleSoundMuted(): boolean {
  const next = !isSoundMuted();
  setSoundMuted(next);
  if (!next) {
    playUiClick();
  }
  return next;
}

export function subscribeSoundMuted(
  listener: (muted: boolean) => void,
): () => void {
  initMuteFromStorage();
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

// ============================================================================
// UI & NAVIGATION SFX
// ============================================================================

export function playUiClick() {
  if (!canPlayThrottled("ui-click", 35)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 640,
      freqEnd: 320,
      gain: 0.12,
      duration: 0.045,
      attack: 0.002,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 1280,
      freqEnd: 720,
      gain: 0.06,
      duration: 0.025,
      attack: 0.001,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playUiHover() {
  if (!canPlayThrottled("ui-hover", 55)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 880,
      freqEnd: 1040,
      gain: 0.045,
      duration: 0.03,
      attack: 0.002,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playUiConfirm() {
  if (!canPlayThrottled("ui-confirm", 60)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 523.25, // C5
      gain: 0.14,
      duration: 0.09,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 783.99, // G5
      gain: 0.16,
      duration: 0.14,
      delay: 0.06,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playUiBack() {
  if (!canPlayThrottled("ui-back", 50)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 480,
      freqEnd: 260,
      gain: 0.11,
      duration: 0.075,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playUiError() {
  if (!canPlayThrottled("ui-error", 100)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 190,
      freqEnd: 155,
      gain: 0.1,
      duration: 0.09,
    });
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 155,
      freqEnd: 120,
      gain: 0.1,
      duration: 0.12,
      delay: 0.095,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playConnectSound() {
  if (!canPlayThrottled("connect", 180)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "sine",
        freqStart: freq,
        gain: 0.12,
        duration: 0.16,
        delay: i * 0.055,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// CHESS & TRAINING SFX
// ============================================================================

/**
 * Plays a wooden piece move sound.
 */
export function playMoveSound() {
  const eng = getAudioEngine();
  if (!eng) return;

  try {
    const { ctx, out } = eng;
    const now = ctx.currentTime;

    // Main low wood thud
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);

    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(out);

    osc.start(now);
    osc.stop(now + 0.09);

    // High subtle tap click
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(800, now);
    osc2.frequency.exponentialRampToValueAtTime(300, now + 0.04);

    gain2.gain.setValueAtTime(0.15, now);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

    osc2.connect(gain2);
    gain2.connect(out);

    osc2.start(now);
    osc2.stop(now + 0.04);
  } catch {
    // Ignore audio errors
  }
}

/**
 * Plays a crisp wooden capture impact sound effect.
 */
export function playCaptureSound() {
  const eng = getAudioEngine();
  if (!eng) return;

  try {
    const { ctx, out } = eng;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(480, now);
    osc1.frequency.exponentialRampToValueAtTime(120, now + 0.12);
    gain1.gain.setValueAtTime(0.5, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc1.connect(gain1);
    gain1.connect(out);
    osc1.start(now);
    osc1.stop(now + 0.12);

    playFilteredNoise(ctx, out, {
      duration: 0.05,
      filterType: "bandpass",
      freqStart: 1400,
      Q: 2.0,
      gain: 0.4,
      decayPower: 0.2,
    });

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(280, now + 0.02);
    osc2.frequency.exponentialRampToValueAtTime(90, now + 0.1);
    gain2.gain.setValueAtTime(0.3, now + 0.02);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc2.connect(gain2);
    gain2.connect(out);
    osc2.start(now + 0.02);
    osc2.stop(now + 0.1);
  } catch {
    // Ignore audio errors
  }
}

/**
 * Plays a check alert sound.
 */
export function playCheckSound() {
  const eng = getAudioEngine();
  if (!eng) return;

  try {
    const { ctx, out } = eng;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.setValueAtTime(880, now + 0.08); // A5

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(gain);
    gain.connect(out);

    osc.start(now);
    osc.stop(now + 0.25);
  } catch {
    // Ignore audio errors
  }
}

export function playCastleSound() {
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 300,
      freqEnd: 110,
      gain: 0.3,
      duration: 0.08,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 360,
      freqEnd: 130,
      gain: 0.32,
      duration: 0.09,
      delay: 0.095,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playPromotionSound() {
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        gain: 0.16,
        duration: 0.18,
        delay: idx * 0.055,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

export function playIllegalMoveSound() {
  playUiError();
}

export function playPuzzleCorrectSound() {
  if (!canPlayThrottled("puzzle-ok", 80)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 587.33,
      gain: 0.16,
      duration: 0.11,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 880,
      gain: 0.18,
      duration: 0.18,
      delay: 0.075,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playPuzzleWrongSound() {
  if (!canPlayThrottled("puzzle-wrong", 100)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 220,
      freqEnd: 150,
      gain: 0.12,
      duration: 0.14,
    });
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 165,
      freqEnd: 115,
      gain: 0.11,
      duration: 0.18,
      delay: 0.11,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playGameWinSound() {
  if (!canPlayThrottled("game-win", 350)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        gain: i === notes.length - 1 ? 0.22 : 0.16,
        duration: i === notes.length - 1 ? 0.45 : 0.16,
        delay: i * 0.08,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

export function playGameLoseSound() {
  if (!canPlayThrottled("game-lose", 350)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    const notes = [392.0, 349.23, 311.13, 261.63];
    notes.forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        freqEnd: freq * 0.96,
        gain: 0.16,
        duration: i === notes.length - 1 ? 0.42 : 0.16,
        delay: i * 0.11,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

export function playGameDrawSound() {
  if (!canPlayThrottled("game-draw", 350)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 440,
      gain: 0.15,
      duration: 0.22,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 523.25,
      gain: 0.15,
      duration: 0.3,
      delay: 0.14,
    });
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// AIR HOCKEY SFX
// ============================================================================

export function playAirHockeyHit(intensity = 0.7) {
  if (!canPlayThrottled("air-hit", 40)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.2, 1);
  try {
    // Crisp acrylic mallet-on-puck clack over a low body thump
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: vary(920 + power * 420),
      freqEnd: 240,
      gain: 0.24 + power * 0.22,
      duration: 0.065,
      attack: 0.001,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(190, 0.08),
      freqEnd: 58,
      gain: 0.16 * power,
      duration: 0.07,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.045,
      filterType: "bandpass",
      freqStart: vary(2200 + power * 1000),
      Q: 2.8,
      gain: 0.22 + power * 0.18,
      decayPower: 0.18,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playAirHockeyWall(intensity = 0.5) {
  if (!canPlayThrottled("air-wall", 40)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.15, 1);
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(620 + power * 220),
      freqEnd: 190,
      gain: 0.16 + power * 0.16,
      duration: 0.055,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.035,
      filterType: "highpass",
      freqStart: vary(1500),
      Q: 1.4,
      gain: 0.14 * power,
      decayPower: 0.18,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playAirHockeyServe() {
  if (!canPlayThrottled("air-serve", 120)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 420,
      freqEnd: 680,
      gain: 0.14,
      duration: 0.08,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playAirHockeyGoal(scoredByPlayer: boolean) {
  if (!canPlayThrottled("air-goal", 250)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    if (scoredByPlayer) {
      // Punchy arcade goal horn + celebratory chord
      playTone(eng.ctx, eng.out, {
        type: "sawtooth",
        freqStart: 220,
        gain: 0.18,
        duration: 0.32,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 523.25,
        gain: 0.18,
        duration: 0.16,
        delay: 0.05,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 659.25,
        gain: 0.18,
        duration: 0.18,
        delay: 0.12,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 1046.5,
        gain: 0.2,
        duration: 0.3,
        delay: 0.19,
      });
    } else {
      playTone(eng.ctx, eng.out, {
        type: "sawtooth",
        freqStart: 240,
        freqEnd: 140,
        gain: 0.16,
        duration: 0.28,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 185,
        freqEnd: 110,
        gain: 0.18,
        duration: 0.3,
        delay: 0.1,
      });
    }
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// PING PONG SFX
// ============================================================================

export function playPingPongPaddle(intensity = 0.7) {
  if (!canPlayThrottled("pong-paddle", 38)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.25, 1);
  try {
    // Hollow ping-pong rubber/wood "tok"
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(560 + power * 260),
      freqEnd: 340,
      gain: 0.26 + power * 0.18,
      duration: 0.055,
      attack: 0.001,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: vary(1350 + power * 450),
      freqEnd: 780,
      gain: 0.14 + power * 0.1,
      duration: 0.032,
      attack: 0.001,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playPingPongBounce(intensity = 0.6) {
  if (!canPlayThrottled("pong-bounce", 35)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.2, 1);
  try {
    // Higher crisp table bounce "ping" with a short felt tick underneath
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(1120 + power * 360),
      freqEnd: 820,
      gain: 0.22 + power * 0.12,
      duration: 0.042,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.02,
      filterType: "bandpass",
      freqStart: vary(2600),
      Q: 2.0,
      gain: 0.1 * power,
      decayPower: 0.2,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playPingPongNet() {
  if (!canPlayThrottled("pong-net", 100)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.09,
      filterType: "bandpass",
      freqStart: 900,
      freqEnd: 420,
      Q: 1.8,
      gain: 0.24,
      decayPower: 0.3,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 260,
      freqEnd: 130,
      gain: 0.16,
      duration: 0.08,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playPingPongPoint(scoredByPlayer: boolean) {
  if (!canPlayThrottled("pong-point", 200)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    if (scoredByPlayer) {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 587.33,
        gain: 0.16,
        duration: 0.11,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 880,
        gain: 0.2,
        duration: 0.2,
        delay: 0.075,
      });
    } else {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 330,
        freqEnd: 220,
        gain: 0.16,
        duration: 0.22,
      });
    }
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// BADMINTON SFX
// ============================================================================

export function playBadmintonHit(isSmash = false) {
  if (!canPlayThrottled("bad-hit", 50)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    // Taut racket string snap + cork pop over a low shuttle thump
    playFilteredNoise(eng.ctx, eng.out, {
      duration: isSmash ? 0.095 : 0.065,
      filterType: "bandpass",
      freqStart: vary(isSmash ? 2400 : 1700),
      freqEnd: 750,
      Q: isSmash ? 2.4 : 1.8,
      gain: isSmash ? 0.42 : 0.28,
      decayPower: 0.22,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: vary(isSmash ? 680 : 520),
      freqEnd: isSmash ? 180 : 210,
      gain: isSmash ? 0.34 : 0.22,
      duration: isSmash ? 0.09 : 0.065,
      attack: 0.001,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(isSmash ? 170 : 150, 0.08),
      freqEnd: 60,
      gain: isSmash ? 0.26 : 0.12,
      duration: 0.08,
      attack: 0.001,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playBadmintonNet() {
  playPingPongNet();
}

export function playBadmintonPoint(scoredByPlayer: boolean) {
  playPingPongPoint(scoredByPlayer);
}

// ============================================================================
// CHECKERS SFX
// ============================================================================

export function playCheckersGrab() {
  if (!canPlayThrottled("chk-grab", 45)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: vary(420),
      freqEnd: vary(620),
      gain: 0.15,
      duration: 0.05,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playCheckersMove() {
  playMoveSound();
}

export function playCheckersCapture(captureCount = 1) {
  const count = clamp(captureCount, 1, 5);
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    for (let i = 0; i < count; i += 1) {
      const delay = i * 0.095;
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: vary(460 + i * 70),
        freqEnd: 130,
        gain: 0.36,
        duration: 0.09,
        delay,
      });
      playTone(eng.ctx, eng.out, {
        type: "sine",
        freqStart: vary(135, 0.08),
        freqEnd: 52,
        gain: 0.3,
        duration: 0.08,
        delay,
        attack: 0.001,
      });
      playFilteredNoise(eng.ctx, eng.out, {
        duration: 0.045,
        filterType: "bandpass",
        freqStart: vary(1500 + i * 200),
        Q: 2.0,
        gain: 0.28,
        delay,
        decayPower: 0.2,
      });
    }
  } catch {
    // Ignore audio errors
  }
}

export function playCheckersKing() {
  if (!canPlayThrottled("chk-king", 150)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    [587.33, 739.99, 880, 1174.66].forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        gain: 0.17,
        duration: 0.22,
        delay: i * 0.06,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// WAND DUEL SFX
// ============================================================================

export function playWandDrawSparkle(speed = 0.5) {
  if (!canPlayThrottled("wand-draw", 95)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const pitch = 900 + clamp(speed, 0, 1) * 900 + Math.random() * 240;
  try {
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: pitch,
      freqEnd: pitch * 1.25,
      gain: 0.045,
      duration: 0.075,
      attack: 0.005,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playWandCast(spell: Spell) {
  if (!canPlayThrottled(`wand-cast-${spell}`, 60)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const { ctx, out } = eng;
  try {
    switch (spell) {
      case "shield": {
        [523.25, 783.99, 1046.5, 1567.98].forEach((freq, i) => {
          playTone(ctx, out, {
            type: "sine",
            freqStart: freq,
            freqEnd: freq * 1.04,
            gain: 0.13,
            duration: 0.28,
            delay: i * 0.035,
          });
        });
        break;
      }
      case "bolt": {
        playFilteredNoise(ctx, out, {
          duration: 0.22,
          filterType: "bandpass",
          freqStart: 600,
          freqEnd: 2400,
          Q: 1.6,
          gain: 0.28,
          decayPower: 0.35,
        });
        playTone(ctx, out, {
          type: "sawtooth",
          freqStart: 320,
          freqEnd: 780,
          gain: 0.14,
          duration: 0.18,
        });
        break;
      }
      case "frost": {
        [1318.5, 1567.98, 2093, 2637].forEach((freq, i) => {
          playTone(ctx, out, {
            type: "triangle",
            freqStart: freq,
            freqEnd: freq * 0.85,
            gain: 0.11,
            duration: 0.22,
            delay: i * 0.028,
          });
        });
        playFilteredNoise(ctx, out, {
          duration: 0.2,
          filterType: "highpass",
          freqStart: 3200,
          Q: 2.0,
          gain: 0.18,
          decayPower: 0.3,
        });
        break;
      }
      case "lightning": {
        playFilteredNoise(ctx, out, {
          duration: 0.26,
          filterType: "bandpass",
          freqStart: 3600,
          freqEnd: 900,
          Q: 1.2,
          gain: 0.38,
          decayPower: 0.28,
        });
        playTone(ctx, out, {
          type: "sawtooth",
          freqStart: 1200,
          freqEnd: 160,
          gain: 0.2,
          duration: 0.2,
        });
        break;
      }
      case "heal": {
        [440, 554.37, 659.25, 880, 1108.73].forEach((freq, i) => {
          playTone(ctx, out, {
            type: "sine",
            freqStart: freq,
            gain: 0.13,
            duration: 0.32,
            delay: i * 0.055,
          });
        });
        break;
      }
      case "meteor": {
        playTone(ctx, out, {
          type: "sawtooth",
          freqStart: 180,
          freqEnd: 55,
          gain: 0.24,
          duration: 0.45,
        });
        playFilteredNoise(ctx, out, {
          duration: 0.48,
          filterType: "lowpass",
          freqStart: 1200,
          freqEnd: 260,
          Q: 1.4,
          gain: 0.34,
          decayPower: 0.45,
        });
        break;
      }
      case "reflect": {
        [659.25, 987.77, 1318.5, 1975.5].forEach((freq, i) => {
          playTone(ctx, out, {
            type: "triangle",
            freqStart: freq,
            freqEnd: freq * 1.06,
            gain: 0.12,
            duration: 0.26,
            delay: i * 0.03,
          });
        });
        break;
      }
      case "drain": {
        playTone(ctx, out, {
          type: "sine",
          freqStart: 420,
          freqEnd: 180,
          gain: 0.18,
          duration: 0.3,
        });
        playFilteredNoise(ctx, out, {
          duration: 0.28,
          filterType: "bandpass",
          freqStart: 1600,
          freqEnd: 480,
          Q: 2.2,
          gain: 0.2,
          decayPower: 0.35,
        });
        break;
      }
      case "void": {
        playTone(ctx, out, {
          type: "sine",
          freqStart: 220,
          freqEnd: 65,
          gain: 0.26,
          duration: 0.38,
        });
        playTone(ctx, out, {
          type: "triangle",
          freqStart: 540,
          freqEnd: 130,
          gain: 0.12,
          duration: 0.32,
          delay: 0.04,
        });
        break;
      }
      case "solar": {
        playTone(ctx, out, {
          type: "sawtooth",
          freqStart: 620,
          freqEnd: 1240,
          gain: 0.16,
          duration: 0.34,
        });
        playTone(ctx, out, {
          type: "sine",
          freqStart: 880,
          freqEnd: 1760,
          gain: 0.18,
          duration: 0.32,
        });
        playFilteredNoise(ctx, out, {
          duration: 0.3,
          filterType: "bandpass",
          freqStart: 2200,
          freqEnd: 4000,
          Q: 1.5,
          gain: 0.22,
          decayPower: 0.32,
        });
        break;
      }
      case "surge": {
        [392.0, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
          playTone(ctx, out, {
            type: "triangle",
            freqStart: freq,
            gain: 0.12,
            duration: 0.24,
            delay: i * 0.04,
          });
        });
        break;
      }
      case "phoenix": {
        playTone(ctx, out, {
          type: "sawtooth",
          freqStart: 280,
          freqEnd: 880,
          gain: 0.18,
          duration: 0.34,
        });
        playTone(ctx, out, {
          type: "triangle",
          freqStart: 587.33,
          freqEnd: 1174.66,
          gain: 0.15,
          duration: 0.38,
          delay: 0.05,
        });
        playFilteredNoise(ctx, out, {
          duration: 0.4,
          filterType: "bandpass",
          freqStart: 800,
          freqEnd: 2600,
          Q: 1.4,
          gain: 0.28,
          decayPower: 0.4,
        });
        break;
      }
    }
  } catch {
    // Ignore audio errors
  }
}

export function playWandImpact(spell: Spell, blocked: boolean) {
  if (!canPlayThrottled("wand-impact", 50)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const { ctx, out } = eng;
  try {
    if (blocked) {
      // Crystalline shield deflection (extra shatter if frost/void/solar broke it)
      playTone(ctx, out, {
        type: "sine",
        freqStart: 1180,
        freqEnd: 1680,
        gain: 0.2,
        duration: 0.18,
      });
      if (spell === "frost" || spell === "void" || spell === "solar") {
        playFilteredNoise(ctx, out, {
          duration: 0.16,
          filterType: "highpass",
          freqStart: 2800,
          gain: 0.24,
          decayPower: 0.25,
        });
      }
      return;
    }
    const heavy =
      spell === "meteor" ||
      spell === "lightning" ||
      spell === "solar" ||
      spell === "phoenix";
    playTone(ctx, out, {
      type: "triangle",
      freqStart: heavy ? 160 : 240,
      freqEnd: 48,
      gain: heavy ? 0.42 : 0.28,
      duration: heavy ? 0.3 : 0.16,
    });
    playFilteredNoise(ctx, out, {
      duration: heavy ? 0.28 : 0.14,
      filterType: "lowpass",
      freqStart: heavy ? 1800 : 1200,
      freqEnd: 220,
      gain: heavy ? 0.36 : 0.22,
      decayPower: 0.3,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playWandFizzle() {
  if (!canPlayThrottled("wand-fizzle", 120)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.14,
      filterType: "bandpass",
      freqStart: 900,
      freqEnd: 320,
      Q: 1.5,
      gain: 0.16,
      decayPower: 0.3,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 260,
      freqEnd: 140,
      gain: 0.1,
      duration: 0.12,
    });
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// NEON GP RACING SFX + CONTINUOUS ENGINE / NITRO / DRIFT / DIRT SYNTH
// ============================================================================

export function playRaceCountdown(step: 3 | 2 | 1 | "go") {
  if (!canPlayThrottled(`race-cd-${step}`, 250)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    if (step === "go") {
      // Punchy twin-harmonic launch horn + crisp attack transient
      playTone(eng.ctx, eng.out, {
        type: "sawtooth",
        freqStart: 880,
        freqEnd: 1046.5,
        gain: 0.22,
        duration: 0.42,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 1318.5,
        freqEnd: 1567.98,
        gain: 0.19,
        duration: 0.42,
      });
      playTone(eng.ctx, eng.out, {
        type: "sine",
        freqStart: 220,
        freqEnd: 110,
        gain: 0.2,
        duration: 0.22,
      });
    } else {
      const pitch = step === 1 ? 523.25 : step === 2 ? 466.16 : 440;
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: pitch,
        gain: 0.22,
        duration: 0.19,
      });
      playTone(eng.ctx, eng.out, {
        type: "sine",
        freqStart: pitch * 2,
        gain: 0.08,
        duration: 0.12,
      });
    }
  } catch {
    // Ignore audio errors
  }
}

export function playRaceLap(isFinalLap = false) {
  if (!canPlayThrottled("race-lap", 400)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    const notes = isFinalLap
      ? [659.25, 880, 1046.5, 1318.5, 1760]
      : [587.33, 880, 1174.66];
    notes.forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        gain: isFinalLap && i === notes.length - 1 ? 0.22 : 0.17,
        duration: isFinalLap && i === notes.length - 1 ? 0.34 : 0.17,
        delay: i * 0.055,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

/** Pressurized canister hiss + bright rising chime when grabbing an N2O pickup. */
export function playRaceNitroPickup() {
  if (!canPlayThrottled("race-nitro-pickup", 140)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    // Pressurized gas hiss
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.16,
      filterType: "highpass",
      freqStart: 2400,
      freqEnd: 5200,
      Q: 1.4,
      gain: 0.16,
      decayPower: 0.32,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 620,
      freqEnd: 1240,
      gain: 0.12,
      duration: 0.12,
    });
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 1240,
      freqEnd: 1980,
      gain: 0.14,
      duration: 0.18,
      delay: 0.055,
    });
  } catch {
    // Ignore audio errors
  }
}

/** Visceral sub-boom + jet turbine sweep when igniting nitro boost. */
export function playRaceNitroIgnite() {
  if (!canPlayThrottled("race-nitro-ignite", 220)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    // Deep ignition thump
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 145,
      freqEnd: 46,
      gain: 0.36,
      duration: 0.22,
      attack: 0.002,
    });
    // Rising turbine whoosh
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.34,
      filterType: "bandpass",
      freqStart: 420,
      freqEnd: 2600,
      Q: 1.9,
      gain: 0.3,
      decayPower: 0.45,
    });
    // Electric plasma crackle
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 320,
      freqEnd: 960,
      gain: 0.1,
      duration: 0.2,
    });
  } catch {
    // Ignore audio errors
  }
}

/** Short, punchy exhaust backfire pop on upshifts or nitro release. */
export function playRaceExhaustPop(intensity = 0.7) {
  if (!canPlayThrottled("race-exhaust-pop", 120)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.2, 1);
  try {
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.075,
      filterType: "bandpass",
      freqStart: 620 + Math.random() * 240,
      freqEnd: 180,
      Q: 1.5,
      gain: 0.24 * power,
      decayPower: 0.22,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 150 + Math.random() * 40,
      freqEnd: 52,
      gain: 0.2 * power,
      duration: 0.065,
      attack: 0.001,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceWallScrape(intensity = 0.6) {
  if (!canPlayThrottled("race-wall", 100)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.2, 1);
  try {
    // Metallic guardrail screech
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.19,
      filterType: "bandpass",
      freqStart: 1800 + power * 1300,
      freqEnd: 680,
      Q: 3.4,
      gain: 0.24 * power,
      decayPower: 0.35,
    });
    // Low chassis crunch
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 165,
      freqEnd: 58,
      gain: 0.3 * power,
      duration: 0.13,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.1,
      filterType: "lowpass",
      freqStart: 750,
      gain: 0.2 * power,
      decayPower: 0.25,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceCarBump(intensity = 0.7) {
  if (!canPlayThrottled("race-bump", 130)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.25, 1);
  try {
    // Heavy body thud
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 135,
      freqEnd: 42,
      gain: 0.42 * power,
      duration: 0.17,
      attack: 0.001,
    });
    // Metallic fender clank
    playTone(eng.ctx, eng.out, {
      type: "sawtooth",
      freqStart: 420 + power * 180,
      freqEnd: 160,
      gain: 0.14 * power,
      duration: 0.09,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.12,
      filterType: "bandpass",
      freqStart: 1100,
      freqEnd: 380,
      Q: 1.6,
      gain: 0.26 * power,
      decayPower: 0.26,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceFinish(won: boolean) {
  if (won) playGameWinSound();
  else playGameLoseSound();
}

export type RaceEngineUpdateExtras = {
  boosting?: boolean;
  /** 0..1 tire slip / drift screech intensity. */
  driftIntensity?: number;
  /** 0..1 off-road dirt / gravel rumble intensity. */
  dirtIntensity?: number;
  /** True on rain-slick tracks like London for wet tire spray hiss. */
  wetSurface?: boolean;
};

export type RaceEngineAudio = {
  update: (
    speedRatio: number,
    braking: boolean,
    active: boolean,
    extras?: RaceEngineUpdateExtras,
  ) => void;
  dispose: () => void;
};

function createSoftClipCurve(amount = 22): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

/**
 * Multi-layered procedural racing audio synthesizer:
 * - Detuned dual-sawtooth + sub-octave engine with soft-clip saturation & 5-gear RPM curve
 * - Turbocharger whine that spools with RPM and spikes under nitro
 * - Continuous nitro afterburner jet roar + ignition whoosh & backfire pops
 * - Resonant tire screech on hard drifts & braking
 * - Crunchy dirt/gravel rumble (or wet spray hiss on rain-slick circuits)
 */
export function createRaceEngineAudio(): RaceEngineAudio {
  let started = false;
  let disposed = false;
  let oscMain: OscillatorNode | null = null;
  let oscDetune: OscillatorNode | null = null;
  let oscSub: OscillatorNode | null = null;
  let oscTurbo: OscillatorNode | null = null;
  let shaper: WaveShaperNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let engineGain: GainNode | null = null;
  let turboGain: GainNode | null = null;

  let noiseLoop: AudioBufferSourceNode | null = null;
  let nitroFilter: BiquadFilterNode | null = null;
  let nitroGain: GainNode | null = null;
  let screechFilter: BiquadFilterNode | null = null;
  let screechGain: GainNode | null = null;
  let dirtFilter: BiquadFilterNode | null = null;
  let dirtGain: GainNode | null = null;

  let prevGear = 1;
  let wasBoosting = false;

  function ensureStarted() {
    if (started || disposed) return;
    const eng = getAudioEngine();
    if (!eng) return;
    try {
      const { ctx, out } = eng;
      const now = ctx.currentTime;

      // 1. Engine oscillators + soft saturation
      oscMain = ctx.createOscillator();
      oscDetune = ctx.createOscillator();
      oscSub = ctx.createOscillator();
      oscTurbo = ctx.createOscillator();
      shaper = ctx.createWaveShaper();
      engineFilter = ctx.createBiquadFilter();
      engineGain = ctx.createGain();
      turboGain = ctx.createGain();

      oscMain.type = "sawtooth";
      oscDetune.type = "sawtooth";
      oscSub.type = "triangle";
      oscTurbo.type = "sine";

      oscMain.frequency.setValueAtTime(58, now);
      oscDetune.frequency.setValueAtTime(58.8, now);
      oscSub.frequency.setValueAtTime(29, now);
      oscTurbo.frequency.setValueAtTime(1450, now);

      shaper.curve = createSoftClipCurve(18);
      shaper.oversample = "2x";

      engineFilter.type = "lowpass";
      engineFilter.frequency.setValueAtTime(260, now);
      engineFilter.Q.setValueAtTime(2.6, now);

      engineGain.gain.setValueAtTime(0.0001, now);
      turboGain.gain.setValueAtTime(0.0001, now);

      oscMain.connect(shaper);
      oscDetune.connect(shaper);
      oscSub.connect(engineFilter);
      shaper.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(out);

      oscTurbo.connect(turboGain);
      turboGain.connect(out);

      // 2. Shared looping white-noise bed feeding Nitro, Tire Screech & Dirt layers
      noiseLoop = ctx.createBufferSource();
      noiseLoop.buffer = createNoiseBuffer(ctx, 2.0, 0);
      noiseLoop.loop = true;

      nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = "bandpass";
      nitroFilter.frequency.setValueAtTime(1100, now);
      nitroFilter.Q.setValueAtTime(1.1, now);
      nitroGain = ctx.createGain();
      nitroGain.gain.setValueAtTime(0.0001, now);

      screechFilter = ctx.createBiquadFilter();
      screechFilter.type = "bandpass";
      screechFilter.frequency.setValueAtTime(2150, now);
      screechFilter.Q.setValueAtTime(7.5, now);
      screechGain = ctx.createGain();
      screechGain.gain.setValueAtTime(0.0001, now);

      dirtFilter = ctx.createBiquadFilter();
      dirtFilter.type = "bandpass";
      dirtFilter.frequency.setValueAtTime(420, now);
      dirtFilter.Q.setValueAtTime(1.4, now);
      dirtGain = ctx.createGain();
      dirtGain.gain.setValueAtTime(0.0001, now);

      noiseLoop.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(out);

      noiseLoop.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(out);

      noiseLoop.connect(dirtFilter);
      dirtFilter.connect(dirtGain);
      dirtGain.connect(out);

      oscMain.start(now);
      oscDetune.start(now);
      oscSub.start(now);
      oscTurbo.start(now);
      noiseLoop.start(now);
      started = true;
    } catch {
      // Ignore audio errors
    }
  }

  return {
    update(
      speedRatio: number,
      braking: boolean,
      active: boolean,
      extras?: RaceEngineUpdateExtras,
    ) {
      if (disposed) return;
      if (isSoundMuted() || !active) {
        if (audioCtx) {
          const t = audioCtx.currentTime;
          engineGain?.gain.setTargetAtTime(0.0001, t, 0.06);
          turboGain?.gain.setTargetAtTime(0.0001, t, 0.06);
          nitroGain?.gain.setTargetAtTime(0.0001, t, 0.05);
          screechGain?.gain.setTargetAtTime(0.0001, t, 0.05);
          dirtGain?.gain.setTargetAtTime(0.0001, t, 0.05);
        }
        wasBoosting = false;
        return;
      }
      ensureStarted();
      if (
        !started ||
        !audioCtx ||
        !oscMain ||
        !oscDetune ||
        !oscSub ||
        !oscTurbo ||
        !engineFilter ||
        !engineGain ||
        !turboGain ||
        !nitroFilter ||
        !nitroGain ||
        !screechFilter ||
        !screechGain ||
        !dirtFilter ||
        !dirtGain
      ) {
        return;
      }

      const r = clamp(speedRatio, 0, 1.4);
      const boosting = extras?.boosting === true;
      const drift = clamp(extras?.driftIntensity ?? 0, 0, 1);
      const dirt = clamp(extras?.dirtIntensity ?? 0, 0, 1);
      const wet = extras?.wetSurface === true;
      const now = audioCtx.currentTime;

      // Simulated 5-gear RPM curve with upshift exhaust pop
      const gearFloat = clamp(r * 3.8, 0, 4.99);
      const gear = Math.floor(gearFloat) + 1;
      const gearMod = gearFloat - Math.floor(gearFloat);
      if (gear > prevGear && r > 0.32) {
        playRaceExhaustPop(0.55);
      }
      prevGear = gear;

      // Nitro ignition & backfire pop on release
      if (boosting && !wasBoosting) {
        playRaceNitroIgnite();
      } else if (!boosting && wasBoosting && r > 0.45) {
        playRaceExhaustPop(0.85);
      }
      wasBoosting = boosting;

      const boostPitchMul = boosting ? 1.16 : 1;
      const baseHz = (54 + r * 112 + gearMod * 42) * boostPitchMul;
      oscMain.frequency.setTargetAtTime(baseHz, now, 0.045);
      oscDetune.frequency.setTargetAtTime(baseHz * 1.012, now, 0.045);
      oscSub.frequency.setTargetAtTime(baseHz * 0.5, now, 0.045);

      engineFilter.frequency.setTargetAtTime(
        braking
          ? 280 + r * 260
          : (280 + r * 980) * (boosting ? 1.38 : 1),
        now,
        0.05,
      );
      engineGain.gain.setTargetAtTime(
        0.032 + r * 0.05 + (boosting ? 0.02 : 0),
        now,
        0.06,
      );

      // Turbocharger spool whine
      oscTurbo.frequency.setTargetAtTime(
        1350 + r * 1450 + gearMod * 420 + (boosting ? 680 : 0),
        now,
        0.06,
      );
      turboGain.gain.setTargetAtTime(
        r > 0.25 ? (r - 0.25) * 0.011 + (boosting ? 0.016 : 0) : 0.0001,
        now,
        0.06,
      );

      // Continuous nitro afterburner jet roar
      nitroFilter.frequency.setTargetAtTime(
        boosting ? 950 + r * 950 : 600,
        now,
        0.05,
      );
      nitroGain.gain.setTargetAtTime(
        boosting ? 0.095 + r * 0.035 : 0.0001,
        now,
        0.05,
      );

      // Resonant tire screech on drift / hard braking
      const effectiveScreech = wet ? drift * 0.35 : drift;
      screechFilter.frequency.setTargetAtTime(
        1850 + drift * 750 + r * 280,
        now,
        0.04,
      );
      screechGain.gain.setTargetAtTime(
        effectiveScreech > 0.08 ? effectiveScreech * 0.058 : 0.0001,
        now,
        0.05,
      );

      // Dirt / gravel rumble or wet spray hiss
      dirtFilter.frequency.setTargetAtTime(
        wet ? 1900 + r * 1200 : 340 + r * 360,
        now,
        0.05,
      );
      dirtGain.gain.setTargetAtTime(
        dirt > 0.08 ? dirt * (wet ? 0.05 : 0.075) : 0.0001,
        now,
        0.05,
      );
    },
    dispose() {
      disposed = true;
      if (!started) return;
      try {
        oscMain?.stop();
        oscDetune?.stop();
        oscSub?.stop();
        oscTurbo?.stop();
        noiseLoop?.stop();
        oscMain?.disconnect();
        oscDetune?.disconnect();
        oscSub?.disconnect();
        oscTurbo?.disconnect();
        shaper?.disconnect();
        engineFilter?.disconnect();
        engineGain?.disconnect();
        turboGain?.disconnect();
        noiseLoop?.disconnect();
        nitroFilter?.disconnect();
        nitroGain?.disconnect();
        screechFilter?.disconnect();
        screechGain?.disconnect();
        dirtFilter?.disconnect();
        dirtGain?.disconnect();
      } catch {
        // Ignore teardown errors
      }
      oscMain = null;
      oscDetune = null;
      oscSub = null;
      oscTurbo = null;
      shaper = null;
      engineFilter = null;
      engineGain = null;
      turboGain = null;
      noiseLoop = null;
      nitroFilter = null;
      nitroGain = null;
      screechFilter = null;
      screechGain = null;
      dirtFilter = null;
      dirtGain = null;
      started = false;
    },
  };
}

export const RACE_BGM_URL = "/audio/race-bgm.mp3";
export const RACE_BGM_START_SEC = 30;

export type RaceBgmTrackId =
  | "liquor-and-cigarettes"
  | "blade-into-the-void"
  | "led-spirals";

export type RaceBgmTrack = {
  id: RaceBgmTrackId;
  title: string;
  url: string;
  startSeconds: number;
  /** "mount" starts immediately when the race loads; "go" starts on GO! */
  startOn: "mount" | "go";
};

export const RACE_BGM_TRACKS: readonly RaceBgmTrack[] = [
  {
    id: "liquor-and-cigarettes",
    title: "Liquor & Cigarettes",
    url: "/audio/race-bgm.mp3",
    startSeconds: 30,
    startOn: "go",
  },
  {
    id: "blade-into-the-void",
    title: "Blade x Into The Void",
    url: "/audio/blade-into-the-void.mp3",
    startSeconds: 0,
    startOn: "mount",
  },
  {
    id: "led-spirals",
    title: "LED Spirals",
    url: "/audio/led-spirals.mp3",
    startSeconds: 15,
    startOn: "go",
  },
] as const;

let lastRaceBgmTrackId: RaceBgmTrackId | null = null;

export function isRaceBgmTrackId(raw: unknown): raw is RaceBgmTrackId {
  return (
    typeof raw === "string" &&
    RACE_BGM_TRACKS.some((track) => track.id === raw)
  );
}

export function resolveRaceBgmTrack(id: RaceBgmTrackId): RaceBgmTrack {
  return RACE_BGM_TRACKS.find((track) => track.id === id) ?? RACE_BGM_TRACKS[0];
}

export function pickRaceBgmTrack(): RaceBgmTrack {
  const candidates =
    RACE_BGM_TRACKS.length > 1 && lastRaceBgmTrackId
      ? RACE_BGM_TRACKS.filter((t) => t.id !== lastRaceBgmTrackId)
      : RACE_BGM_TRACKS;
  const chosen =
    candidates[Math.floor(Math.random() * candidates.length)] ??
    RACE_BGM_TRACKS[0];
  lastRaceBgmTrackId = chosen.id;
  return chosen;
}

export type RaceMusicPlayerOptions = {
  track?: RaceBgmTrack;
  /** When true (online guest), wait for `setTrack(bgmId)` from the host before playing. */
  waitForTrack?: boolean;
  volume?: number;
  fadeInMs?: number;
};

export type RaceMusicPlayer = {
  track: RaceBgmTrack;
  /** Syncs the active track from the room host (used by online guests). */
  setTrack: (trackId: RaceBgmTrackId) => void;
  /** Starts the race soundtrack on GO! with a smooth fade-in. */
  start: () => void;
  /** Smoothly fades out the soundtrack when the race finishes. */
  fadeOut: (durationMs?: number) => void;
  /** Stops playback immediately and releases audio resources. */
  dispose: () => void;
};

/**
 * Plays a randomly selected race soundtrack from `RACE_BGM_TRACKS` with smooth
 * fade-in on start and fade-out on race completion:
 * - Blade x Into The Void starts at 0:00 right when the race loads.
 * - Liquor & Cigarettes (0:30) and LED Spirals (0:15) preload during the intro
 *   and kick in right on GO!
 * Online guests pass `{ waitForTrack: true }` and call `setTrack(snap.bgmId)`
 * so every player in the room hears the exact same song.
 */
export function createRaceMusicPlayer(
  options: RaceMusicPlayerOptions = {},
): RaceMusicPlayer {
  const targetVolume = clamp(options.volume ?? 0.42, 0, 1);
  const fadeInMs = Math.max(100, options.fadeInMs ?? 1800);
  let currentTrack = options.track ?? pickRaceBgmTrack();
  let trackAssigned = !options.waitForTrack;
  let audio: HTMLAudioElement | null = null;
  let started = false;
  let startRequested = false;
  let fadingOut = false;
  let disposed = false;
  let pendingUnlock = false;
  let unsubMute: (() => void) | null = null;
  let fadeTimer: ReturnType<typeof setInterval> | null = null;

  function clearFade() {
    if (fadeTimer !== null) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
  }

  function animateVolume(
    from: number,
    to: number,
    durationMs: number,
    onComplete?: () => void,
  ) {
    clearFade();
    if (!audio || disposed) return;
    const clampedFrom = clamp(from, 0, 1);
    const clampedTo = clamp(to, 0, 1);
    audio.volume = clampedFrom;
    if (durationMs <= 0 || Math.abs(clampedTo - clampedFrom) < 0.001) {
      audio.volume = clampedTo;
      onComplete?.();
      return;
    }
    const startAt = performance.now();
    fadeTimer = setInterval(() => {
      if (!audio || disposed) {
        clearFade();
        return;
      }
      const t = clamp((performance.now() - startAt) / durationMs, 0, 1);
      const eased = 1 - Math.pow(1 - t, 2);
      audio.volume = clamp(
        clampedFrom + (clampedTo - clampedFrom) * eased,
        0,
        1,
      );
      if (t >= 1) {
        clearFade();
        onComplete?.();
      }
    }, 35);
  }

  function applyMute(muted: boolean) {
    if (!audio) return;
    audio.muted = muted;
  }

  function tryPlay(withFadeIn: boolean) {
    if (!audio || disposed || fadingOut) return;
    if (withFadeIn) {
      audio.volume = 0.01;
    }
    const playPromise = audio.play();
    const beginFade = () => {
      if (withFadeIn && !disposed && !fadingOut && audio) {
        animateVolume(0.01, targetVolume, fadeInMs);
      }
    };
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.then(beginFade).catch(() => {
        if (disposed || pendingUnlock || fadingOut) return;
        pendingUnlock = true;
        const retry = () => {
          pendingUnlock = false;
          window.removeEventListener("pointerdown", retry);
          window.removeEventListener("keydown", retry);
          window.removeEventListener("touchstart", retry);
          if (!disposed && !fadingOut && started && audio && audio.paused) {
            void audio
              .play()
              .then(() => {
                if (!disposed && !fadingOut && audio) {
                  animateVolume(0.01, targetVolume, fadeInMs);
                }
              })
              .catch(() => {});
          }
        };
        window.addEventListener("pointerdown", retry, { passive: true });
        window.addEventListener("keydown", retry, { passive: true });
        window.addEventListener("touchstart", retry, { passive: true });
      });
    } else {
      beginFade();
    }
  }

  function seekAndPlay(startSec: number) {
    if (!audio || disposed || fadingOut) return;
    if (startSec > 0) {
      try {
        audio.currentTime = startSec;
      } catch {
        // Wait for metadata if seeking before readyState >= 1
      }
    }
    tryPlay(true);
  }

  function playTrack(track: RaceBgmTrack) {
    if (!audio || disposed || fadingOut) return;
    currentTrack = track;
    audio.muted = isSoundMuted();
    if (audio.readyState >= 1) {
      seekAndPlay(track.startSeconds);
    } else {
      const onLoaded = () => {
        audio?.removeEventListener("loadedmetadata", onLoaded);
        seekAndPlay(track.startSeconds);
      };
      audio.addEventListener("loadedmetadata", onLoaded);
      tryPlay(true);
    }
  }

  const onEnded = () => {
    if (disposed || fadingOut || !audio) return;
    const nextTrack = pickRaceBgmTrack();
    currentTrack = nextTrack;
    audio.src = nextTrack.url;
    audio.load();
    playTrack(nextTrack);
  };

  if (typeof window !== "undefined" && typeof Audio !== "undefined") {
    audio = new Audio(trackAssigned ? currentTrack.url : "");
    audio.preload = "auto";
    audio.loop = false;
    audio.volume = 0.01;
    audio.muted = isSoundMuted();
    audio.addEventListener("ended", onEnded);
    unsubMute = subscribeSoundMuted(applyMute);

    if (trackAssigned && currentTrack.startOn === "mount") {
      started = true;
      playTrack(currentTrack);
    }
  }

  return {
    get track() {
      return currentTrack;
    },
    setTrack(trackId: RaceBgmTrackId) {
      if (disposed || fadingOut) return;
      const resolved = resolveRaceBgmTrack(trackId);
      if (trackAssigned && currentTrack.id === resolved.id) return;
      trackAssigned = true;
      currentTrack = resolved;
      if (!audio) return;
      audio.src = resolved.url;
      audio.load();
      if (resolved.startOn === "mount" || startRequested) {
        started = true;
        playTrack(resolved);
      }
    },
    start() {
      startRequested = true;
      if (started || disposed || fadingOut || !audio || !trackAssigned) return;
      started = true;
      playTrack(currentTrack);
    },
    fadeOut(durationMs = 2200) {
      if (disposed || fadingOut) return;
      fadingOut = true;
      if (!audio) return;
      if (audio.paused) {
        clearFade();
        return;
      }
      animateVolume(audio.volume, 0, durationMs, () => {
        try {
          audio?.pause();
        } catch {
          // Ignore pause errors
        }
      });
    },
    dispose() {
      disposed = true;
      clearFade();
      unsubMute?.();
      unsubMute = null;
      if (audio) {
        try {
          audio.removeEventListener("ended", onEnded);
          audio.pause();
          audio.currentTime = 0;
          audio.src = "";
        } catch {
          // Ignore teardown errors
        }
        audio = null;
      }
    },
  };
}
