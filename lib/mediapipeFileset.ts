import { MEDIAPIPE_WASM_PATH } from "./mediapipe";

/** Structural copy of MediaPipe's (non-exported) `WasmFileset` type. */
export type VisionFileset = {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
  assetLoaderPath?: string;
  assetBinaryPath?: string;
};

let filesetPromise: Promise<VisionFileset> | null = null;
let initQueue: Promise<unknown> = Promise.resolve();

const DEFAULT_INIT_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 500;

/**
 * MediaPipe's WASM loader assets are expensive to resolve. The app can run a
 * face landmarker and a gesture recognizer at the same time, so share one
 * resolved fileset instead of loading the same loader assets twice.
 *
 * The runtime is imported dynamically so importing this module does not add
 * MediaPipe to the initial page bundle.
 */
export function loadVisionFileset(): Promise<VisionFileset> {
  if (!filesetPromise) {
    filesetPromise = import("@mediapipe/tasks-vision")
      .then(({ FilesetResolver }) =>
        FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH),
      )
      .catch((error) => {
        filesetPromise = null;
        throw error;
      });
  }
  return filesetPromise;
}

/**
 * Serialize MediaPipe task creation and retry transient WASM/model fetch
 * failures. `@mediapipe/tasks-vision` assigns and clears `self.ModuleFactory`
 * globally while instantiating WASM, so overlapping calls can corrupt or abort
 * each other's initialization.
 */
export function runMediaPipeInit<T>(
  factory: (fileset: VisionFileset) => Promise<T>,
  options?: { retries?: number; shouldCancel?: () => boolean },
): Promise<T> {
  const retries = options?.retries ?? DEFAULT_INIT_RETRIES;
  const shouldCancel = options?.shouldCancel;

  const task = async (): Promise<T> => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (shouldCancel?.()) {
        throw new Error("MediaPipe initialization cancelled");
      }
      try {
        const fileset = await loadVisionFileset();
        if (shouldCancel?.()) {
          throw new Error("MediaPipe initialization cancelled");
        }
        return await factory(fileset);
      } catch (error) {
        lastError = error;
        if (shouldCancel?.() || attempt === retries) {
          throw error;
        }
        filesetPromise = null;
        await new Promise((resolve) =>
          setTimeout(resolve, RETRY_BASE_DELAY_MS * (attempt + 1)),
        );
      }
    }
    throw lastError;
  };

  const run = initQueue.then(task, task);
  initQueue = run.catch(() => {});
  return run;
}
