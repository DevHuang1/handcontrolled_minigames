import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { RACE_ENV_LIST } from "./racingEnvironments";
import { createRacingVfx, resolveSurfacePalette } from "./racingVfx3D";

describe("racingVfx3D", () => {
  it("resolves distinct environment-aware surface palettes including wet London spray", () => {
    const canyon = resolveSurfacePalette("sunset-canyon");
    const alpine = resolveSurfacePalette("alpine-day");
    const london = resolveSurfacePalette("nfs-london");

    expect(canyon.dirtCloudHex).not.toBe(alpine.dirtCloudHex);
    expect(canyon.ambientDustRate).toBeGreaterThan(1);
    expect(london.wetSpray).toBe(true);
    expect(alpine.wetSpray).toBe(false);
  });

  it("simulates nitro, dirt/verge kickup, drift smoke, sparks, pickup bursts, and confetti cleanly", () => {
    for (const env of RACE_ENV_LIST) {
      const scene = new THREE.Scene();
      const vfx = createRacingVfx({ scene, envId: env.id, lowPower: false });

      expect(scene.children.includes(vfx.root)).toBe(true);

      // Drive across nitro boost, verge dirt, drifting, and braking states
      for (let i = 0; i < 25; i++) {
        const t = i * 0.04;
        vfx.updateCars(
          [
            {
              id: "w",
              x: i * 1.4,
              y: 0.05,
              z: 2.0,
              heading: 0.25,
              speed: 38,
              yawRate: i > 10 ? 1.15 : 0.1,
              boosting: i >= 2 && i < 14,
              braking: i >= 16,
              lateralRatio: i >= 6 ? 0.88 : 0.2,
            },
            {
              id: "b",
              x: i * 1.2,
              y: 0.05,
              z: -2.0,
              heading: 0.25,
              speed: 32,
              yawRate: -0.9,
              boosting: false,
              braking: false,
              lateralRatio: 0.78,
            },
          ],
          0.04,
          t,
        );
        if (i === 5) vfx.spawnSparks(7, 0.2, 2, 0.9, -1, 0);
        if (i === 8) vfx.spawnNitroPickupBurst(12, 0.1, 2);
        if (i === 20) vfx.spawnFinishConfetti(28, 0.1, 2);
        vfx.update(0.04, t);
      }

      // Every transform in the VFX root must remain finite
      vfx.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
        expect(Number.isFinite(obj.scale.x)).toBe(true);
        expect(Number.isFinite(obj.scale.y)).toBe(true);
        expect(Number.isFinite(obj.scale.z)).toBe(true);
      });

      vfx.dispose();
      expect(scene.children.includes(vfx.root)).toBe(false);
    }
  });

  it("supports lowPower mode for 6-player split-screen without point lights", () => {
    const scene = new THREE.Scene();
    const vfx = createRacingVfx({
      scene,
      envId: "neon-night",
      lowPower: true,
    });

    vfx.updateCars(
      [
        {
          id: "seat-0",
          x: 0,
          y: 0.05,
          z: 0,
          heading: 0,
          speed: 42,
          yawRate: 0.8,
          boosting: true,
          braking: false,
          lateralRatio: 0.9,
        },
      ],
      0.033,
      1.0,
    );
    vfx.update(0.033, 1.0);

    let pointLightCount = 0;
    vfx.root.traverse((obj) => {
      if (obj instanceof THREE.PointLight) pointLightCount += 1;
    });
    expect(pointLightCount).toBe(0);

    vfx.dispose();
  });
});
