import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createRaceCarMesh, type RaceCarWheelRig } from "./racingCarMesh3D";
import { RACE_CAR_LIST, RACE_CARS } from "./racingCars";

function assertValidGeometries(root: THREE.Object3D) {
  let meshCount = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const position = obj.geometry.getAttribute("position");
    expect(position).toBeDefined();
    expect(position.count).toBeGreaterThan(0);
    for (let i = 0; i < position.count; i += 1) {
      expect(Number.isFinite(position.getX(i))).toBe(true);
      expect(Number.isFinite(position.getY(i))).toBe(true);
      expect(Number.isFinite(position.getZ(i))).toBe(true);
    }
    const normal = obj.geometry.getAttribute("normal");
    if (normal) {
      for (let i = 0; i < normal.count; i += 1) {
        expect(Number.isFinite(normal.getX(i))).toBe(true);
        expect(Number.isFinite(normal.getY(i))).toBe(true);
        expect(Number.isFinite(normal.getZ(i))).toBe(true);
      }
    }
  });
  expect(meshCount).toBeGreaterThan(40);
}

describe("racingCarMesh3D", () => {
  it("builds a detailed, finite model with four animated wheels for every chassis", () => {
    for (const spec of RACE_CAR_LIST) {
      const car = createRaceCarMesh(spec.id);
      assertValidGeometries(car);

      const wheels = car.userData.wheels as RaceCarWheelRig[];
      expect(wheels).toHaveLength(4);
      expect(wheels.filter((wheel) => wheel.front)).toHaveLength(2);
      for (const wheel of wheels) {
        expect(wheel.pivot).toBeInstanceOf(THREE.Group);
        expect(wheel.spin).toBeInstanceOf(THREE.Group);
        expect(wheel.radius).toBeGreaterThan(0.2);
        expect(wheel.pivot.parent).toBe(car);
      }

      const bounds = new THREE.Box3().setFromObject(car);
      expect(bounds.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(bounds.max.x - bounds.min.x).toBeGreaterThan(1.55);
      expect(bounds.max.z - bounds.min.z).toBeGreaterThan(2.65);
      expect(bounds.max.y).toBeLessThan(1.35);
    }
    expect(RACE_CARS["kraz-250"].modelYawOffset).toBe(0);
  }, 30_000);

  it("applies rival paint and a distinct livery when tinted", () => {
    for (const spec of RACE_CAR_LIST) {
      const car = createRaceCarMesh(spec.id, { rivalTint: true });
      const paint = car.userData.paintMaterial as THREE.MeshPhysicalMaterial;
      expect(paint.color.getHex()).toBe(spec.rivalHex);
      expect(spec.rivalHex).not.toBe(RACE_CARS[spec.id].primaryHex);
    }
  }, 30_000);
});
