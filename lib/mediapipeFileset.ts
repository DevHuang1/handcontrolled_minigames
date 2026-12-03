import { MEDIAPIPE_WASM_PATH } from "@/lib/mediapipe";

/** Structural copy of MediaPipe's (non-exported) `WasmFileset` type. */
type VisionFileset = {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
  assetLoaderPath?: string;
  assetBinaryPath?: string;
};

let filesetPromise: Promise<VisionFileset> | null = null;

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
