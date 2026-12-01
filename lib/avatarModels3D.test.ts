import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createArticulatedHand, createHuman, createRobot } from "./avatarModels3D";
import {
  HUMAN_AVATAR_OPTIONS,
  HUMAN_AVATAR_PALETTES,
  ROBOT_AVATAR_OPTIONS,
  ROBOT_AVATAR_PALETTES,
} from "./avatarStyles";

function assertValidGeometries(root: THREE.Object3D) {
  let meshCount = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const pos = obj.geometry.getAttribute("position");
    expect(pos).toBeDefined();
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
    const norm = obj.geometry.getAttribute("normal");
    if (norm) {
      for (let i = 0; i < norm.count; i++) {
        expect(Number.isFinite(norm.getX(i))).toBe(true);
        expect(Number.isFinite(norm.getY(i))).toBe(true);
        expect(Number.isFinite(norm.getZ(i))).toBe(true);
      }
    }
  });
  expect(meshCount).toBeGreaterThan(15);
}

describe("avatarModels3D", () => {
  it("builds a valid, finite, rigged 3D robot avatar with all animation hooks", () => {
    const robot = createRobot();
    assertValidGeometries(robot);

    expect(robot.userData.shoulder).toBeInstanceOf(THREE.Object3D);
    expect(robot.userData.hand).toBeInstanceOf(THREE.Group);
    expect(robot.userData.armMesh).toBeInstanceOf(THREE.Mesh);
    expect(robot.userData.handMat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(typeof robot.userData.setGrip).toBe("function");

    const { idle } = robot.userData;
    expect(idle.torso).toBeInstanceOf(THREE.Group);
    expect(idle.head).toBeInstanceOf(THREE.Group);
    expect(idle.chestCore).toBeInstanceOf(THREE.Mesh);
    expect(idle.chestCoreRing).toBeInstanceOf(THREE.Mesh);
    expect(idle.antennaBall).toBeInstanceOf(THREE.Mesh);
    expect(idle.visor).toBeInstanceOf(THREE.Mesh);
    expect((idle.visor as THREE.Mesh).material).toBeInstanceOf(THREE.MeshStandardMaterial);

    robot.userData.setGrip(0);
    robot.userData.setGrip(1);

    const box = new THREE.Box3().setFromObject(robot);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(box.max.y).toBeGreaterThan(2.9);
    expect(box.max.y).toBeLessThan(3.6);
  });

  it("builds a valid, finite, rigged 3D human avatar with all animation hooks", () => {
    const human = createHuman();
    assertValidGeometries(human);

    expect(human.userData.shoulder).toBeInstanceOf(THREE.Object3D);
    expect(human.userData.hand).toBeInstanceOf(THREE.Group);
    expect(human.userData.armMesh).toBeInstanceOf(THREE.Mesh);
    expect(human.userData.handMat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(typeof human.userData.setGrip).toBe("function");

    const { idle } = human.userData;
    expect(idle.torso).toBeInstanceOf(THREE.Group);
    expect(idle.head).toBeInstanceOf(THREE.Group);
    expect(idle.jaw).toBeInstanceOf(THREE.Object3D);
    expect(idle.hair).toBeInstanceOf(THREE.Group);
    expect(idle.chest).toBeInstanceOf(THREE.Group);
    expect(idle.eyeL).toBeInstanceOf(THREE.Group);
    expect(idle.eyeR).toBeInstanceOf(THREE.Group);

    human.userData.setGrip(0);
    human.userData.setGrip(1);

    const box = new THREE.Box3().setFromObject(human);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(box.max.y).toBeGreaterThan(2.2);
    expect(box.max.y).toBeLessThan(2.7);
  });

  it("builds every selectable avatar style with its palette applied", () => {
    const humanSkins = new Set<number>();
    for (const option of HUMAN_AVATAR_OPTIONS) {
      const human = createHuman(option.id);
      assertValidGeometries(human);
      const handMat = human.userData.handMat as THREE.MeshStandardMaterial;
      expect(handMat.color.getHex()).toBe(HUMAN_AVATAR_PALETTES[option.id].skin);
      humanSkins.add(handMat.color.getHex());
    }
    expect(humanSkins.size).toBe(HUMAN_AVATAR_OPTIONS.length);

    const robotHands = new Set<number>();
    for (const option of ROBOT_AVATAR_OPTIONS) {
      const robot = createRobot(option.id);
      assertValidGeometries(robot);
      const handMat = robot.userData.handMat as THREE.MeshStandardMaterial;
      expect(handMat.color.getHex()).toBe(ROBOT_AVATAR_PALETTES[option.id].hand);
      robotHands.add(handMat.color.getHex());
    }
    expect(robotHands.size).toBe(ROBOT_AVATAR_OPTIONS.length);
  }, 30_000);

  it("curls all fingers and thumb cleanly via createArticulatedHand", () => {
    const skin = new THREE.MeshStandardMaterial();
    const accent = new THREE.MeshStandardMaterial();
    const hand = createArticulatedHand(skin, accent, false);
    expect(() => {
      hand.setGrip(0);
      hand.setGrip(0.5);
      hand.setGrip(1);
    }).not.toThrow();
  });
});
