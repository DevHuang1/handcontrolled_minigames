import type { GlyphMatch, GlyphPoint } from "./glyphs";

type WorkerResponse = {
  id: number;
  match: GlyphMatch | null;
};

export type GlyphRecognizerWorker = {
  recognize: (points: GlyphPoint[]) => Promise<GlyphMatch | null>;
  dispose: () => void;
};

/**
 * Runs the template-matching hot path off the main thread. Wand Duel asks for
 * a live preview every ~85 ms; keeping that work in a worker prevents strokes
 * from stealing frames from the 3D scene. Callers still keep the synchronous
 * recognizer as a fallback when workers are unavailable.
 */
export function createGlyphRecognizerWorker(): GlyphRecognizerWorker | null {
  if (typeof Worker === "undefined") return null;

  let worker: Worker;
  try {
    worker = new Worker(new URL("./glyphWorker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    return null;
  }

  const pending = new Map<
    number,
    {
      resolve: (match: GlyphMatch | null) => void;
      reject: (error: Error) => void;
    }
  >();
  let nextId = 1;
  let disposed = false;
  let failed = false;

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const { id, match } = event.data;
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    request.resolve(match);
  };

  worker.onerror = () => {
    failed = true;
    for (const request of pending.values()) {
      request.reject(new Error("Glyph worker unavailable"));
    }
    pending.clear();
    worker.terminate();
  };

  return {
    recognize(points) {
      if (disposed) return Promise.resolve(null);
      if (failed) return Promise.reject(new Error("Glyph worker unavailable"));
      const id = nextId;
      nextId += 1;
      return new Promise<GlyphMatch | null>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, points });
      });
    },
    dispose() {
      disposed = true;
      for (const request of pending.values()) request.resolve(null);
      pending.clear();
      worker.terminate();
    },
  };
}
