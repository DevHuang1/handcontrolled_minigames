/**
 * Client-side speech audio conditioning for high-precision STT.
 *
 * Raw browser MediaRecorder clips (WebM/Opus) frequently suffer from:
 *   1. Leading/trailing silence that triggers Whisper/Scribe hallucinations.
 *   2. Low mic gain that smears quiet Burmese creaky-voice finals (့, ်).
 *   3. Low-frequency fan/desk rumble (< 80 Hz) masking tonal contours.
 *   4. Lossy codec framing that can clip word onsets.
 *
 * `prepareSpeechAudio` decodes the captured blob with Web Audio, applies an
 * 80 Hz high-pass filter, resamples to 16 kHz mono, trims silence with
 * generous pre/post-roll padding so syllables are never clipped, softly
 * normalizes loudness, and encodes lossless 16-bit PCM WAV. If the browser
 * cannot decode the blob (e.g. headless/test environments), it falls back
 * transparently to the original blob.
 */

export const TARGET_SAMPLE_RATE = 16_000;

/**
 * Trim leading and trailing silence from a mono Float32 PCM buffer while
 * keeping pre/post-roll padding so soft word onsets and Burmese glottal-stop
 * finals are preserved intact.
 */
export function trimSilencePcm(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
  opts?: {
    frameMs?: number;
    preRollMs?: number;
    postRollMs?: number;
    minThreshold?: number;
  },
): Float32Array {
  if (samples.length === 0) return samples;
  const frameSize = Math.max(
    1,
    Math.round(((opts?.frameMs ?? 20) / 1000) * sampleRate),
  );
  const frameCount = Math.ceil(samples.length / frameSize);
  const frameRms = new Float32Array(frameCount);

  let maxRms = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const start = f * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    frameRms[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  // Adaptive threshold: 8% of peak speech RMS, floored at minThreshold so
  // very quiet breaths aren't mistaken for speech, but capped so soft voices
  // are still detected.
  const minThreshold = opts?.minThreshold ?? 0.008;
  const threshold = Math.max(minThreshold, Math.min(0.04, maxRms * 0.08));

  let firstVoice = -1;
  let lastVoice = -1;
  for (let f = 0; f < frameCount; f += 1) {
    if (frameRms[f] >= threshold) {
      if (firstVoice === -1) firstVoice = f;
      lastVoice = f;
    }
  }

  // No clear speech detected above noise floor — return original untouched so
  // the STT silence detector can still handle it normally.
  if (firstVoice === -1 || lastVoice === -1) return samples;

  const preRollSamples = Math.round(
    ((opts?.preRollMs ?? 180) / 1000) * sampleRate,
  );
  const postRollSamples = Math.round(
    ((opts?.postRollMs ?? 240) / 1000) * sampleRate,
  );

  const startIdx = Math.max(0, firstVoice * frameSize - preRollSamples);
  const endIdx = Math.min(
    samples.length,
    (lastVoice + 1) * frameSize + postRollSamples,
  );

  // Never collapse a clip below 250 ms.
  const minSamples = Math.round(0.25 * sampleRate);
  if (endIdx - startIdx < minSamples) return samples;

  return samples.slice(startIdx, endIdx);
}

/**
 * Gently normalize mono PCM speech toward -1 dBFS (~0.89 peak) while capping
 * maximum gain so pure room silence is never amplified into loud hiss.
 */
export function normalizePcm(
  samples: Float32Array,
  opts?: { targetPeak?: number; maxGain?: number; minPeakForGain?: number },
): Float32Array {
  if (samples.length === 0) return samples;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }

  const minPeakForGain = opts?.minPeakForGain ?? 0.01;
  if (peak < minPeakForGain) return samples;

  const targetPeak = opts?.targetPeak ?? 0.89;
  const maxGain = opts?.maxGain ?? 8.0;
  const gain = Math.min(maxGain, targetPeak / peak);

  // Already close to ideal level — skip unnecessary scaling.
  if (Math.abs(gain - 1) < 0.08) return samples;

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  }
  return out;
}

/**
 * Encode a mono Float32 PCM buffer into a standard 16-bit PCM WAV ArrayBuffer.
 */
export function encodeWavPcm16(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return buffer;
}

/**
 * Condition a recorded browser audio blob into a clean, high-pass filtered,
 * silence-trimmed, loudness-normalized 16 kHz mono WAV blob for maximum STT
 * precision. Falls back safely to the original blob if Web Audio is unavailable.
 */
export async function prepareSpeechAudio(blob: Blob): Promise<Blob> {
  if (typeof window === "undefined") return blob;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ??
    (
      window as unknown as {
        webkitOfflineAudioContext?: typeof OfflineAudioContext;
      }
    ).webkitOfflineAudioContext;

  if (!AudioCtx || !OfflineCtx) return blob;

  let decodeCtx: AudioContext | null = null;
  try {
    const rawBuf = await blob.arrayBuffer();
    if (rawBuf.byteLength === 0) return blob;

    decodeCtx = new AudioCtx();
    const decoded = await decodeCtx.decodeAudioData(rawBuf.slice(0));
    const targetLength = Math.max(
      1,
      Math.ceil(decoded.duration * TARGET_SAMPLE_RATE),
    );

    const offline = new OfflineCtx(1, targetLength, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;

    // 80 Hz high-pass filter strips desk/AC/fan rumble without touching vocal
    // fundamentals or Burmese tonal contours.
    const highpass = offline.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 80;
    highpass.Q.value = 0.707;

    source.connect(highpass);
    highpass.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const mono = rendered.getChannelData(0);
    const trimmed = trimSilencePcm(mono, TARGET_SAMPLE_RATE);
    const normalized = normalizePcm(trimmed);
    const wavBuffer = encodeWavPcm16(normalized, TARGET_SAMPLE_RATE);

    return new Blob([wavBuffer], { type: "audio/wav" });
  } catch {
    return blob;
  } finally {
    if (decodeCtx && decodeCtx.state !== "closed") {
      void decodeCtx.close().catch(() => {});
    }
  }
}
