import { describe, expect, it } from "vitest";
import {
  encodeWavPcm16,
  normalizePcm,
  TARGET_SAMPLE_RATE,
  trimSilencePcm,
} from "./audioPreprocess";

describe("trimSilencePcm", () => {
  it("trims long leading and trailing silence while preserving pre/post-roll", () => {
    const sr = TARGET_SAMPLE_RATE;
    const total = Math.round(2.5 * sr);
    const samples = new Float32Array(total);
    const speechStart = Math.round(1.0 * sr);
    const speechEnd = Math.round(1.5 * sr);
    for (let i = speechStart; i < speechEnd; i += 1) {
      samples[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / sr);
    }

    const trimmed = trimSilencePcm(samples, sr, {
      preRollMs: 180,
      postRollMs: 240,
    });

    expect(trimmed.length).toBeLessThan(Math.round(1.2 * sr));
    expect(trimmed.length).toBeGreaterThan(Math.round(0.7 * sr));
  });

  it("leaves pure silence untouched so downstream silence checks work", () => {
    const silence = new Float32Array(16_000);
    const trimmed = trimSilencePcm(silence, 16_000);
    expect(trimmed.length).toBe(silence.length);
  });
});

describe("normalizePcm", () => {
  it("boosts quiet speech toward -1 dBFS without clipping", () => {
    const quiet = new Float32Array([0, 0.05, -0.1, 0.08, -0.04]);
    const normalized = normalizePcm(quiet);
    const maxAbs = Math.max(...Array.from(normalized, (v) => Math.abs(v)));
    expect(maxAbs).toBeGreaterThan(0.75);
    expect(maxAbs).toBeLessThanOrEqual(1.0);
  });

  it("does not amplify near-zero room noise", () => {
    const noise = new Float32Array([0.001, -0.002, 0.0015]);
    const normalized = normalizePcm(noise);
    expect(normalized).toBe(noise);
  });
});

describe("encodeWavPcm16", () => {
  it("writes a valid 16 kHz mono 16-bit PCM WAV header and payload", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const buf = encodeWavPcm16(samples, 16_000);
    expect(buf.byteLength).toBe(44 + samples.length * 2);

    const view = new DataView(buf);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3),
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11),
    );
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
  });
});
