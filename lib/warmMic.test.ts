import { describe, expect, it } from "vitest";
import {
  applyHighPassPcm,
  concatPcmChunks,
  PcmRingBuffer,
  resampleLinearPcm,
} from "./warmMic";

describe("PcmRingBuffer", () => {
  it("preserves exact chronological order across wrap-around writes", () => {
    const ring = new PcmRingBuffer(5);
    ring.push(new Float32Array([1, 2, 3]));
    expect(Array.from(ring.readOrdered())).toEqual([1, 2, 3]);

    ring.push(new Float32Array([4, 5, 6, 7]));
    expect(Array.from(ring.readOrdered())).toEqual([3, 4, 5, 6, 7]);
  });

  it("keeps only the newest samples when a single chunk exceeds capacity", () => {
    const ring = new PcmRingBuffer(3);
    ring.push(new Float32Array([10, 20, 30, 40, 50]));
    expect(Array.from(ring.readOrdered())).toEqual([30, 40, 50]);
  });
});

describe("PCM DSP helpers", () => {
  it("attenuates DC offset with the 80 Hz high-pass filter", () => {
    const dc = new Float32Array(1600).fill(0.5);
    const filtered = applyHighPassPcm(dc, 16_000, 80);
    // Tail of constant DC signal decays near 0 after high-pass filtering.
    expect(Math.abs(filtered[filtered.length - 1])).toBeLessThan(0.05);
  });

  it("resamples 48 kHz mono to 16 kHz mono at 1/3 length", () => {
    const input = new Float32Array(4800);
    const out = resampleLinearPcm(input, 48_000, 16_000);
    expect(out.length).toBe(1600);
  });

  it("concatenates PCM chunks in order", () => {
    const joined = concatPcmChunks([
      new Float32Array([1, 2]),
      new Float32Array([3, 4, 5]),
    ]);
    expect(Array.from(joined)).toEqual([1, 2, 3, 4, 5]);
  });
});
