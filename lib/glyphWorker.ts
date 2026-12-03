import {
  recognizeGlyphDetailed,
  type GlyphMatch,
  type GlyphPoint,
} from "./glyphs";

type WorkerRequest = {
  id: number;
  points: GlyphPoint[];
};

type WorkerResponse = {
  id: number;
  match: GlyphMatch | null;
};

type WorkerScope = {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

type GlyphWasmExports = {
  memory: WebAssembly.Memory;
  glyph_input_ptr: () => number;
  glyph_recognize: (len: number) => number;
  glyph_last_score: () => number;
  glyph_init: () => void;
};

const GLYPH_ORDER = [
  "circle",
  "triangle",
  "square",
  "zigzag",
  "infinity",
  "spiral",
] as const;

const MAX_INPUT_POINTS = 1024;

/**
 * The WASM binary is optional: repositories/checkouts without a Rust build
 * keep working through the TypeScript recognizer.
 */
const wasmReady: Promise<GlyphWasmExports | null> = (async () => {
  if (typeof WebAssembly === "undefined") return null;
  try {
    const response = await fetch("/wasm/glyph_recognizer.wasm");
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const exports = instance.exports as unknown as GlyphWasmExports;
    if (
      !exports.memory ||
      typeof exports.glyph_input_ptr !== "function" ||
      typeof exports.glyph_recognize !== "function" ||
      typeof exports.glyph_last_score !== "function"
    ) {
      return null;
    }
    exports.glyph_init?.();
    return exports;
  } catch {
    return null;
  }
})();

function recognizeWithWasm(
  exports: GlyphWasmExports,
  points: GlyphPoint[],
): GlyphMatch | null {
  const count = Math.min(points.length, MAX_INPUT_POINTS);
  if (count < 8) return null;
  const buffer = new Float32Array(
    exports.memory.buffer,
    exports.glyph_input_ptr(),
    count * 2,
  );
  for (let index = 0; index < count; index += 1) {
    const point = points[index];
    buffer[index * 2] = point.x;
    buffer[index * 2 + 1] = point.y;
  }
  const glyph = exports.glyph_recognize(count);
  if (glyph < 0 || glyph >= GLYPH_ORDER.length) return null;
  return {
    glyph: GLYPH_ORDER[glyph],
    score: Math.max(0.55, Math.min(1, exports.glyph_last_score())),
  };
}

async function handleRequest(request: WorkerRequest): Promise<void> {
  const { id, points } = request;
  const exports = await wasmReady;
  let match: GlyphMatch | null = null;
  if (exports) {
    try {
      match = recognizeWithWasm(exports, points);
    } catch {
      match = null;
    }
  }
  if (!match) {
    match = recognizeGlyphDetailed(points);
  }
  scope.postMessage({ id, match });
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  void handleRequest(event.data);
};

export {};
