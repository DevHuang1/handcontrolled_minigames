import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createArenaVfx } from "./arenaVfx3D";

describe("arenaVfx3D", () => {
  it("spawns and updates debris, fireballs, ripples, telepathy tether, and check beacon cleanly", () => {
    const scene = new THREE.Scene();
    const vfx = createArenaVfx(scene, false);
    const origin = new THREE.Vector3(1, 0.15, -1);
    const start = new THREE.Vector3(0, 2.8, -5.5);

    vfx.spawnDebris(origin, 0xff4500, 12);
    vfx.spawnFireball(origin);
    vfx.spawnLandingRipple(origin, 0x34d399, 2.2);
    vfx.updateTelepathyTether(true, start, origin, 0.5);
    vfx.setCheckSquare(origin);

    for (let i = 0; i < 30; i++) {
      vfx.update(0.05, i * 0.05);
    }

    // Verify no NaN transforms anywhere in the VFX group
    vfx.root.traverse((obj) => {
      expect(Number.isFinite(obj.position.x)).toBe(true);
      expect(Number.isFinite(obj.position.y)).toBe(true);
      expect(Number.isFinite(obj.position.z)).toBe(true);
    });

    vfx.clearTransient();
    vfx.setCheckSquare(null);
    vfx.dispose();
    expect(scene.children.includes(vfx.root)).toBe(false);
  });
});
