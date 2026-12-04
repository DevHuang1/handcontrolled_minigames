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

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  decayPower = 0.25,
): AudioBuffer {
  const size = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i += 1) {
    const env = decayPower > 0 ? Math.exp(-i / (size * decayPower)) : 1;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  return buffer;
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
    // Crisp acrylic mallet-on-puck clack
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 920 + power * 420,
      freqEnd: 240,
      gain: 0.24 + power * 0.22,
      duration: 0.065,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.045,
      filterType: "bandpass",
      freqStart: 2200 + power * 1000,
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
      freqStart: 620 + power * 220,
      freqEnd: 190,
      gain: 0.16 + power * 0.16,
      duration: 0.055,
      attack: 0.001,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.035,
      filterType: "highpass",
      freqStart: 1500,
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
      freqStart: 560 + power * 260,
      freqEnd: 340,
      gain: 0.26 + power * 0.18,
      duration: 0.055,
      attack: 0.001,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 1350 + power * 450,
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
    // Higher crisp table bounce "ping"
    playTone(eng.ctx, eng.out, {
      type: "sine",
      freqStart: 1120 + power * 360,
      freqEnd: 820,
      gain: 0.22 + power * 0.12,
      duration: 0.042,
      attack: 0.001,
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
    // Taut racket string snap + cork pop
    playFilteredNoise(eng.ctx, eng.out, {
      duration: isSmash ? 0.095 : 0.065,
      filterType: "bandpass",
      freqStart: isSmash ? 2400 : 1700,
      freqEnd: 750,
      Q: isSmash ? 2.4 : 1.8,
      gain: isSmash ? 0.42 : 0.28,
      decayPower: 0.22,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: isSmash ? 680 : 520,
      freqEnd: isSmash ? 180 : 210,
      gain: isSmash ? 0.34 : 0.22,
      duration: isSmash ? 0.09 : 0.065,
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
      freqStart: 420,
      freqEnd: 620,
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
        freqStart: 460 + i * 70,
        freqEnd: 130,
        gain: 0.36,
        duration: 0.09,
        delay,
      });
      playFilteredNoise(eng.ctx, eng.out, {
        duration: 0.045,
        filterType: "bandpass",
        freqStart: 1500 + i * 200,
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
      // Crystalline shield deflection (extra shatter if frost broke it)
      playTone(ctx, out, {
        type: "sine",
        freqStart: 1180,
        freqEnd: 1680,
        gain: 0.2,
        duration: 0.18,
      });
      if (spell === "frost") {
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
    const heavy = spell === "meteor" || spell === "lightning";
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
// NEON GP RACING SFX + CONTINUOUS ENGINE SYNTH
// ============================================================================

export function playRaceCountdown(step: 3 | 2 | 1 | "go") {
  if (!canPlayThrottled(`race-cd-${step}`, 250)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    if (step === "go") {
      playTone(eng.ctx, eng.out, {
        type: "sawtooth",
        freqStart: 880,
        freqEnd: 1046.5,
        gain: 0.22,
        duration: 0.36,
      });
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 1318.5,
        gain: 0.18,
        duration: 0.36,
      });
    } else {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: 440,
        gain: 0.2,
        duration: 0.18,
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
      ? [659.25, 880, 1046.5, 1318.5]
      : [587.33, 880, 1174.66];
    notes.forEach((freq, i) => {
      playTone(eng.ctx, eng.out, {
        type: "triangle",
        freqStart: freq,
        gain: 0.18,
        duration: 0.18,
        delay: i * 0.06,
      });
    });
  } catch {
    // Ignore audio errors
  }
}

/** Bright two-step chime when a driver grabs an N2O pickup. */
export function playRaceNitroPickup() {
  if (!canPlayThrottled("race-nitro-pickup", 140)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  try {
    playTone(eng.ctx, eng.out, {
      type: "square",
      freqStart: 620,
      freqEnd: 1240,
      gain: 0.09,
      duration: 0.12,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 1240,
      freqEnd: 1860,
      gain: 0.11,
      duration: 0.16,
      delay: 0.06,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceWallScrape(intensity = 0.6) {
  if (!canPlayThrottled("race-wall", 110)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.2, 1);
  try {
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.14,
      filterType: "bandpass",
      freqStart: 1200 + power * 900,
      freqEnd: 500,
      Q: 1.8,
      gain: 0.22 * power,
      decayPower: 0.32,
    });
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 170,
      freqEnd: 70,
      gain: 0.24 * power,
      duration: 0.11,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceCarBump(intensity = 0.7) {
  if (!canPlayThrottled("race-bump", 140)) return;
  const eng = getAudioEngine();
  if (!eng) return;
  const power = clamp(intensity, 0.25, 1);
  try {
    playTone(eng.ctx, eng.out, {
      type: "triangle",
      freqStart: 150,
      freqEnd: 55,
      gain: 0.34 * power,
      duration: 0.15,
    });
    playFilteredNoise(eng.ctx, eng.out, {
      duration: 0.1,
      filterType: "lowpass",
      freqStart: 900,
      gain: 0.24 * power,
      decayPower: 0.25,
    });
  } catch {
    // Ignore audio errors
  }
}

export function playRaceFinish(won: boolean) {
  if (won) playGameWinSound();
  else playGameLoseSound();
}

export type RaceEngineAudio = {
  update: (speedRatio: number, braking: boolean, active: boolean) => void;
  dispose: () => void;
};

/**
 * Continuous procedural engine synthesizer for Neon GP.
 * Lazily boots on first active frame when audio is unmuted, smoothly tracks
 * speed ratio (0..1), and cleans up on unmount.
 */
export function createRaceEngineAudio(): RaceEngineAudio {
  let started = false;
  let disposed = false;
  let oscMain: OscillatorNode | null = null;
  let oscSub: OscillatorNode | null = null;
  let filter: BiquadFilterNode | null = null;
  let gain: GainNode | null = null;

  function ensureStarted() {
    if (started || disposed) return;
    const eng = getAudioEngine();
    if (!eng) return;
    try {
      const { ctx, out } = eng;
      const now = ctx.currentTime;

      oscMain = ctx.createOscillator();
      oscSub = ctx.createOscillator();
      filter = ctx.createBiquadFilter();
      gain = ctx.createGain();

      oscMain.type = "sawtooth";
      oscSub.type = "triangle";
      oscMain.frequency.setValueAtTime(58, now);
      oscSub.frequency.setValueAtTime(29, now);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(240, now);
      filter.Q.setValueAtTime(2.2, now);

      gain.gain.setValueAtTime(0.0001, now);

      oscMain.connect(filter);
      oscSub.connect(filter);
      filter.connect(gain);
      gain.connect(out);

      oscMain.start(now);
      oscSub.start(now);
      started = true;
    } catch {
      // Ignore audio errors
    }
  }

  return {
    update(speedRatio: number, braking: boolean, active: boolean) {
      if (disposed) return;
      if (isSoundMuted() || !active) {
        if (gain && audioCtx) {
          gain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.06);
        }
        return;
      }
      ensureStarted();
      if (!started || !audioCtx || !oscMain || !oscSub || !filter || !gain) {
        return;
      }
      const r = clamp(speedRatio, 0, 1.2);
      const now = audioCtx.currentTime;
      // Simulated 4-gear RPM curve for arcade race feel
      const gearMod = (r * 3.2) % 1;
      const baseHz = 54 + r * 115 + gearMod * 36;
      oscMain.frequency.setTargetAtTime(baseHz, now, 0.05);
      oscSub.frequency.setTargetAtTime(baseHz * 0.5, now, 0.05);
      filter.frequency.setTargetAtTime(
        braking ? 300 + r * 280 : 260 + r * 920,
        now,
        0.06,
      );
      const targetVol = 0.032 + r * 0.055;
      gain.gain.setTargetAtTime(targetVol, now, 0.07);
    },
    dispose() {
      disposed = true;
      if (!started) return;
      try {
        oscMain?.stop();
        oscSub?.stop();
        oscMain?.disconnect();
        oscSub?.disconnect();
        filter?.disconnect();
        gain?.disconnect();
      } catch {
        // Ignore teardown errors
      }
      oscMain = null;
      oscSub = null;
      filter = null;
      gain = null;
      started = false;
    },
  };
}
