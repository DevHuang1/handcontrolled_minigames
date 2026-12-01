/**
 * Shared MediaPipe wiring for the emotion and gesture pipelines.
 *
 * The WASM runtime is copied out of the installed `@mediapipe/tasks-vision`
 * package by `scripts/copy-mediapipe-wasm.mjs` (run from `predev`/`prebuild`),
 * so the JS bundle and the WASM binary are always the same version and no
 * third-party CDN is needed at runtime.
 */
export const MEDIAPIPE_WASM_PATH = "/mediapipe/wasm";

let consoleFilterInstalled = false;

/**
 * MediaPipe's WASM runtime writes internal INFO/WARNING lines (for example
 * "INFO: Created TensorFlow Lite XNNPACK delegate for CPU.") to stderr, which
 * emscripten routes through console.error. Next.js dev treats every
 * console.error as an application error and pops an overlay over the board.
 *
 * Drop only entries whose stack originates inside the WASM runtime; real
 * errors from our own code still log normally. Installed once per page.
 */
export function installMediaPipeConsoleFilter(): void {
  if (consoleFilterInstalled || typeof window === "undefined") return;
  consoleFilterInstalled = true;

  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    const stack = new Error().stack ?? "";
    if (/vision_wasm|put_char|fd_write/.test(stack)) return;
    originalError(...args);
  };
}
