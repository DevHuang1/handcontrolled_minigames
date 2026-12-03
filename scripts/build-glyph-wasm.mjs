#!/usr/bin/env node
/**
 * Builds the optional Rust/WASM glyph recognizer.
 *
 * The app falls back to the TypeScript recognizer when the binary is absent,
 * so a missing Rust toolchain is a warning rather than a failed web build.
 * Set REQUIRE_GLYPH_WASM=1 to make the build fail when compilation is not
 * possible (used by the production Docker stage).
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = join(root, "rust", "glyph-recognizer", "Cargo.toml");
const source = join(
  root,
  "rust",
  "glyph-recognizer",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "glyph_recognizer.wasm",
);
const destinationDir = join(root, "public", "wasm");
const destination = join(destinationDir, "glyph_recognizer.wasm");
const required = process.env.REQUIRE_GLYPH_WASM === "1";

function warn(message) {
  console.warn(`[glyph-wasm] ${message}`);
}

const cargo = process.env.CARGO || "cargo";
const build = spawnSync(
  cargo,
  [
    "build",
    "--release",
    "--target",
    "wasm32-unknown-unknown",
    "--manifest-path",
    manifest,
  ],
  { cwd: root, stdio: "inherit" },
);

if (build.error || build.status !== 0) {
  const message =
    "Rust/WASM build unavailable; the TypeScript glyph recognizer will be used.";
  if (required) {
    console.error(`[glyph-wasm] ${message}`);
    process.exit(1);
  }
  warn(message);
  process.exit(0);
}

if (!existsSync(source)) {
  const message = `Expected WASM output at ${source}`;
  if (required) {
    console.error(`[glyph-wasm] ${message}`);
    process.exit(1);
  }
  warn(message);
  process.exit(0);
}

mkdirSync(destinationDir, { recursive: true });
copyFileSync(source, destination);
console.log(`[glyph-wasm] Wrote ${destination}`);
