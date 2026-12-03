import { describe, expect, it, vi } from "vitest";
import { isChunkLoadError } from "./dynamicWithRetry";
import { runMediaPipeInit } from "./mediapipeFileset";

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: vi.fn(async (wasmPath: string) => ({
      wasmLoaderPath: `${wasmPath}/vision_wasm_internal.js`,
      wasmBinaryPath: `${wasmPath}/vision_wasm_internal.wasm`,
    })),
  },
}));

describe("mediapipeFileset", () => {
  it("serializes concurrent MediaPipe initializations", async () => {
    let active = 0;
    let maxConcurrent = 0;

    const makeTask = (label: string) =>
      runMediaPipeInit(async (fileset) => {
        active += 1;
        maxConcurrent = Math.max(maxConcurrent, active);
        await new Promise((resolve) => setTimeout(resolve, 25));
        active -= 1;
        return `${label}:${fileset.wasmBinaryPath}`;
      });

    const results = await Promise.all([makeTask("face"), makeTask("hand")]);
    expect(maxConcurrent).toBe(1);
    expect(results).toEqual([
      "face:/mediapipe/wasm/vision_wasm_internal.wasm",
      "hand:/mediapipe/wasm/vision_wasm_internal.wasm",
    ]);
  });

  it("retries transient WASM initialization failures", async () => {
    let attempts = 0;
    const result = await runMediaPipeInit(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new Error("Aborted(both async and sync fetching of the wasm failed)");
        }
        return "ready";
      },
      { retries: 2 },
    );

    expect(attempts).toBe(2);
    expect(result).toBe("ready");
  });
});

describe("isChunkLoadError", () => {
  it("detects Next.js and browser chunk load failures", () => {
    const chunkErr = new Error(
      "Failed to load chunk /_next/static/chunks/3fz82uu0c_hpa.js from module 93169",
    );
    chunkErr.name = "ChunkLoadError";
    expect(isChunkLoadError(chunkErr)).toBe(true);
    expect(
      isChunkLoadError(
        new Error("Failed to fetch dynamically imported module"),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error("Validation error"))).toBe(false);
    expect(isChunkLoadError("not an error")).toBe(false);
  });
});
