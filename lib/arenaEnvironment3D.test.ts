import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createArenaEnvironment,
  type ArenaEnvPreset,
} from "./arenaEnvironment3D";

const ALL_PRESETS: ArenaEnvPreset[] = [
  "chess",
  "checkers",
  "wand",
  "pong",
  "airHockey",
  "badminton",
];

describe("arenaEnvironment3D", () => {
  it("builds valid, finite architectural environments for every arena preset and disposes cleanly", () => {
    for (const preset of ALL_PRESETS) {
      const scene = new THREE.Scene();
      const env = createArenaEnvironment(scene, preset);

      let meshCount = 0;
      env.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount += 1;
          const pos = obj.geometry.getAttribute("position");
          expect(pos).toBeDefined();
          expect(pos.count).toBeGreaterThan(0);
          for (let i = 0; i < pos.count; i += 1) {
            expect(Number.isFinite(pos.getX(i))).toBe(true);
            expect(Number.isFinite(pos.getY(i))).toBe(true);
            expect(Number.isFinite(pos.getZ(i))).toBe(true);
          }
        }
      });

      expect(meshCount).toBeGreaterThanOrEqual(20);
      expect(() => env.update(0.016, 1.5)).not.toThrow();

      env.dispose();
      expect(scene.children.includes(env.group)).toBe(false);
    }
  });
});
