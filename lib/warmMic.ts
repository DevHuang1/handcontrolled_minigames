/**
 * Warm-mic capture with a continuous 350ms pre-roll ring buffer for instant
 * push-to-talk (hold button or hold Space) with zero clipped first syllables.
 *
 * Standard MediaRecorder startup takes 150-300ms to open `getUserMedia` and
 * emit the first Opus frame, which routinely clips the opening consonant of
 * short Burmese piece words ("မြင်း", "ဆင်"). Keeping the mic warm and
 * prepending a circular pre-roll buffer captures the entire utterance cleanly
 * and encodes directly to 16 kHz mono WAV.
 */

import {
  encodeWavPcm16,
  normalizePcm,
  TARGET_SAMPLE_RATE,
  trimSilencePcm,
} from "./audioPreprocess";
import { MIC_CAPTURE_CONSTRAINTS } from "./voiceRecorder";

/**
 * Simple 1st-order IIR high-pass filter (default 80 Hz) to strip desk/fan
 * rumble directly on Float32 PCM without needing OfflineAudioContext.
 */
export function applyHighPassPcm(
  samples: Float32Array,
  sampleRate: number,
  cutoffHz = 80,
): Float32Array {
  if (samples.length === 0 || sampleRate <= 0) return samples;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  const out = new Float32Array(samples.length);
  out[0] = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    out[i] = alpha * (out[i - 1] + samples[i] - samples[i - 1]);
  }
  return out;
}

/**
 * Linear resampler from arbitrary browser mic sample rate (e.g. 48 kHz) to
 * 16 kHz mono for STT engines.
 */
export function resampleLinearPcm(
  samples: Float32Array,
  fromRate: number,
  toRate = TARGET_SAMPLE_RATE,
): Float32Array {
  if (samples.length === 0 || fromRate === toRate || fromRate <= 0) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(samples.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Concatenate an array of Float32Array chunks into one contiguous buffer.
 */
export function concatPcmChunks(chunks: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Fixed-capacity circular sample buffer for pre-roll audio.
 */
export class PcmRingBuffer {
  private readonly buf: Float32Array;
  private writePos = 0;
  private filled = 0;

  constructor(capacitySamples: number) {
    this.buf = new Float32Array(Math.max(1, capacitySamples));
  }

  push(chunk: Float32Array): void {
    const cap = this.buf.length;
    if (chunk.length >= cap) {
      this.buf.set(chunk.subarray(chunk.length - cap));
      this.writePos = 0;
      this.filled = cap;
      return;
    }
    const firstPart = Math.min(chunk.length, cap - this.writePos);
    this.buf.set(chunk.subarray(0, firstPart), this.writePos);
    const remainder = chunk.length - firstPart;
    if (remainder > 0) {
      this.buf.set(chunk.subarray(firstPart), 0);
    }
    this.writePos = (this.writePos + chunk.length) % cap;
    this.filled = Math.min(cap, this.filled + chunk.length);
  }

  readOrdered(): Float32Array {
    if (this.filled === 0) return new Float32Array(0);
    const cap = this.buf.length;
    const out = new Float32Array(this.filled);
    if (this.filled < cap) {
      out.set(this.buf.subarray(0, this.filled));
      return out;
    }
    const tailLen = cap - this.writePos;
    out.set(this.buf.subarray(this.writePos, cap), 0);
    out.set(this.buf.subarray(0, this.writePos), tailLen);
    return out;
  }
}

export type WarmMicSession = {
  /** Begin capturing immediately (prepends the 350ms pre-roll ring buffer). */
  beginCapture: () => void;
  /** End capture and return a conditioned 16 kHz mono WAV blob. */
  endCapture: () => Blob | null;
  /** Release the microphone stream and AudioContext completely. */
  dispose: () => void;
};

/**
 * Open a warm microphone session with a continuous 350ms pre-roll ring buffer.
 * Returns null if the browser lacks Web Audio or mic permission is denied.
 */
export async function createWarmMicSession(opts?: {
  preRollMs?: number;
  onAudioLevel?: (level: number) => void;
}): Promise<WarmMicSession | null> {
  if (
    typeof window === "undefined" ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return null;
  }
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(MIC_CAPTURE_CONSTRAINTS);
  } catch {
    return null;
  }

  const ctx = new AudioCtx();
  const sampleRate = ctx.sampleRate || 48_000;
  const preRollSamples = Math.round(((opts?.preRollMs ?? 350) / 1000) * sampleRate);
  const ring = new PcmRingBuffer(preRollSamples);

  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessorNode is universally supported across Chrome/Safari/Firefox
  // without requiring a separate static worklet bundle file.
  const processor = ctx.createScriptProcessor(2048, 1, 1);
  // Connect through a zero-gain node so audio is processed without echoing to speakers.
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  let capturing = false;
  let capturedChunks: Float32Array[] = [];
  let lastLevelEmit = 0;

  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);

    if (capturing) {
      capturedChunks.push(copy);
    } else {
      ring.push(copy);
    }

    if (opts?.onAudioLevel) {
      const now = performance.now();
      if (now - lastLevelEmit >= 65) {
        lastLevelEmit = now;
        let sumSq = 0;
        for (let i = 0; i < copy.length; i += 1) {
          sumSq += copy[i] * copy[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, copy.length));
        opts.onAudioLevel(Math.min(1, rms * 4.5));
      }
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  return {
    beginCapture: () => {
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      const preRoll = ring.readOrdered();
      capturedChunks = preRoll.length > 0 ? [preRoll] : [];
      capturing = true;
    },
    endCapture: () => {
      if (!capturing) return null;
      capturing = false;
      const combined = concatPcmChunks(capturedChunks);
      capturedChunks = [];
      if (combined.length < Math.round(0.2 * sampleRate)) {
        return null;
      }
      const filtered = applyHighPassPcm(combined, sampleRate, 80);
      const resampled = resampleLinearPcm(
        filtered,
        sampleRate,
        TARGET_SAMPLE_RATE,
      );
      const trimmed = trimSilencePcm(resampled, TARGET_SAMPLE_RATE);
      const normalized = normalizePcm(trimmed);
      const wavBuffer = encodeWavPcm16(normalized, TARGET_SAMPLE_RATE);
      return new Blob([wavBuffer], { type: "audio/wav" });
    },
    dispose: () => {
      capturing = false;
      capturedChunks = [];
      try {
        processor.disconnect();
        source.disconnect();
        silentGain.disconnect();
      } catch {
        // Ignore teardown errors.
      }
      stream.getTracks().forEach((t) => t.stop());
      if (ctx.state !== "closed") {
        void ctx.close().catch(() => {});
      }
      opts?.onAudioLevel?.(0);
    },
  };
}
