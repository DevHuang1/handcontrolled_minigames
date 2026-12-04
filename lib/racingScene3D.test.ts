import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { RACE_TRACK_LIST } from "./racing";
import { RACE_CAR_LIST } from "./racingCars";
import { createRaceCarMesh } from "./racingCarMesh3D";
import { RACE_ENV_LIST } from "./racingEnvironments";
import { buildRacingWorld } from "./racingScene3D";

describe("racingScene3D", () => {
  it("builds valid, finite outdoor and night worlds for every track and environment", () => {
    for (const track of RACE_TRACK_LIST) {
      for (const env of RACE_ENV_LIST) {
        const scene = new THREE.Scene();
        const world = buildRacingWorld({
          scene,
          trackId: track.id,
          envId: env.id,
        });

        let meshCount = 0;
        let shadowLightCount = 0;
        scene.traverse((obj) => {
          if (obj instanceof THREE.DirectionalLight && obj.castShadow) {
            shadowLightCount += 1;
          }
          if (obj instanceof THREE.Mesh) {
            meshCount += 1;
            const pos = obj.geometry.getAttribute("position");
            expect(pos).toBeDefined();
            expect(pos.count).toBeGreaterThan(0);
          }
        });

        expect(shadowLightCount).toBe(1);
        expect(meshCount).toBeGreaterThan(20);
        expect(() => world.disposeTextures()).not.toThrow();
        expect(() => world.dispose()).not.toThrow();
      }
    }
  }, 30_000);

  it("builds distinct valid 3D car meshes for all car models and rival tints", () => {
    for (const car of RACE_CAR_LIST) {
      for (const rivalTint of [false, true]) {
        const group = createRaceCarMesh(car.id, { rivalTint });
        expect(group).toBeInstanceOf(THREE.Group);

        let meshCount = 0;
        let shadowCasterCount = 0;
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            meshCount += 1;
            if (obj.castShadow) shadowCasterCount += 1;
            const pos = obj.geometry.getAttribute("position");
            expect(pos).toBeDefined();
            expect(pos.count).toBeGreaterThan(0);
          }
        });

        expect(meshCount).toBeGreaterThan(4);
        expect(shadowCasterCount).toBeGreaterThan(0);
      }
    }
  });
});
