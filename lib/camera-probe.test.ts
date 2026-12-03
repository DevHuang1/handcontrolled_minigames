import * as THREE from "three";
import { describe, expect, it } from "vitest";

/**
 * The race car decreases heading for positive steer because its chase camera
 * looks along +Z at heading 0, which makes world -X the right side of the
 * screen. Keep this guard so a future camera change cannot silently reverse
 * the wheel, gyro and keyboard steering.
 */
describe("racing chase camera", () => {
  it("puts world -X on screen-right", () => {
    const camera = new THREE.PerspectiveCamera(56, 1.7, 0.1, 360);
    camera.position.set(0, 4.6, -9.4);
    camera.lookAt(0, 1.15, 6);
    camera.updateMatrixWorld();

    const worldRight = new THREE.Vector3(-1, 0.05, 0).project(camera);
    const worldLeft = new THREE.Vector3(1, 0.05, 0).project(camera);
    expect(worldRight.x).toBeGreaterThan(worldLeft.x);
  });
});
