/**
 * Copy the MediaPipe vision WASM runtime from the installed npm package into
 * `public/mediapipe/wasm` so the browser loads the exact version that ships
 * with `@mediapipe/tasks-vision` instead of a pinned CDN build.
 *
 * Runs automatically before `npm run dev` and `npm run build`.
 */
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const source = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const destination = path.join(root, "public", "mediapipe", "wasm");

try {
  await mkdir(destination, { recursive: true });
  await cp(source, destination, { recursive: true, force: true });
  console.log(
    `[mediapipe] Copied WASM runtime to ${path.relative(root, destination)}`,
  );
} catch (error) {
  console.error(
    `[mediapipe] Failed to copy WASM runtime from ${source}. ` +
      "Run `npm install` first.",
    error,
  );
  process.exit(1);
}
