import * as THREE from "three";
import { resolveRaceCar, type RaceCarId } from "./racingCars";

function addWheels(
  group: THREE.Group,
  dark: THREE.Material,
  xOffset: number,
  frontZ: number,
  rearZ: number,
  radius = 0.3,
  width = 0.24,
): void {
  const wheelGeo = new THREE.CylinderGeometry(radius, radius, width, 14);
  for (const x of [-xOffset, xOffset]) {
    for (const z of [rearZ, frontZ]) {
      const wheel = new THREE.Mesh(wheelGeo, dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, radius * 0.9, z);
      group.add(wheel);
    }
  }
}

function addHeadlightsAndTail(
  group: THREE.Group,
  frontZ: number,
  rearZ: number,
  tailWidth = 0.85,
): void {
  const headMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  for (const x of [-0.42, 0.42]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.06), headMat);
    light.position.set(x, 0.36, frontZ);
    group.add(light);
  }
  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(tailWidth, 0.07, 0.05),
    new THREE.MeshBasicMaterial({ color: 0xff2d55 }),
  );
  tail.position.set(0, 0.44, rearZ);
  group.add(tail);
}

export function createRaceCarMesh(
  carId: RaceCarId,
  options: { rivalTint?: boolean } = {},
): THREE.Group {
  const spec = resolveRaceCar(carId);
  const paintColor = options.rivalTint ? spec.rivalHex : spec.primaryHex;
  const group = new THREE.Group();

  const paint = new THREE.MeshStandardMaterial({
    color: paintColor,
    metalness: 0.55,
    roughness: 0.28,
    emissive: paintColor,
    emissiveIntensity: 0.14,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: spec.accentHex,
    metalness: 0.48,
    roughness: 0.36,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9ad7ff,
    metalness: 0.25,
    roughness: 0.08,
    transparent: true,
    opacity: 0.74,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: options.rivalTint ? 0xf8fafc : 0x38bdf8,
    metalness: 0.4,
    roughness: 0.3,
  });

  if (spec.bodyStyle === "formula") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.36, 2.35), paint);
    body.position.y = 0.36;
    group.add(body);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.24, 0.82), paint);
    nose.position.set(0, 0.29, 1.5);
    group.add(nose);

    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.07, 0.42), dark);
    frontWing.position.set(0, 0.16, 1.92);
    group.add(frontWing);

    for (const x of [-1.02, 1.02]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.46), paint);
      endplate.position.set(x, 0.24, 1.92);
      group.add(endplate);
    }
    for (const x of [-0.62, 0.62]) {
      const sidepod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.26, 1.1), paint);
      sidepod.position.set(x, 0.34, -0.12);
      group.add(sidepod);
    }

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.85), glass);
    cockpit.position.set(0, 0.57, 0.08);
    group.add(cockpit);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 14, 10),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
    );
    helmet.position.set(0, 0.73, 0.1);
    group.add(helmet);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.36), dark);
    wing.position.set(0, 0.77, -1.28);
    group.add(wing);
    for (const x of [-0.82, 0.82]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.42), paint);
      plate.position.set(x, 0.68, -1.28);
      group.add(plate);
    }
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.08), dark);
    post.position.set(0, 0.6, -1.18);
    group.add(post);

    addWheels(group, dark, 0.73, 0.82, -0.72);
    addHeadlightsAndTail(group, 1.9, -1.34, 0.8);
  } else if (spec.bodyStyle === "gt") {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.42, 3.05), paint);
    chassis.position.set(0, 0.37, 0.06);
    group.add(chassis);

    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.08, 0.46), dark);
    splitter.position.set(0, 0.16, 1.56);
    group.add(splitter);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.38, 1.45), glass);
    cabin.position.set(0, 0.72, -0.08);
    group.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.96), paint);
    roof.position.set(0, 0.92, -0.14);
    group.add(roof);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 2.9), trim);
    stripe.position.set(0, 0.59, 0.08);
    group.add(stripe);

    const rearWing = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.07, 0.34), dark);
    rearWing.position.set(0, 0.82, -1.42);
    group.add(rearWing);
    for (const x of [-0.52, 0.52]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.14), dark);
      pylon.position.set(x, 0.68, -1.38);
      group.add(pylon);
    }

    addWheels(group, dark, 0.82, 0.96, -0.92, 0.32, 0.26);
    addHeadlightsAndTail(group, 1.59, -1.48, 1.25);
  } else if (spec.bodyStyle === "rally") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 2.72), paint);
    body.position.set(0, 0.42, 0);
    group.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.42, 1.42), glass);
    cabin.position.set(0, 0.82, -0.1);
    group.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.09, 1.05), paint);
    roof.position.set(0, 1.04, -0.12);
    group.add(roof);

    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.38), dark);
    scoop.position.set(0, 1.12, 0.1);
    group.add(scoop);

    const rallyBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.14, 0.14), dark);
    rallyBar.position.set(0, 0.48, 1.38);
    group.add(rallyBar);

    const deckWing = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 0.38), paint);
    deckWing.position.set(0, 1.02, -1.26);
    group.add(deckWing);
    for (const x of [-0.68, 0.68]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.38), dark);
      side.position.set(x, 0.86, -1.26);
      group.add(side);
    }

    addWheels(group, dark, 0.8, 0.88, -0.84, 0.33, 0.28);
    addHeadlightsAndTail(group, 1.37, -1.37, 1.1);
  } else {
    // Le Mans prototype
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.34, 3.12), paint);
    hull.position.set(0, 0.32, 0.04);
    group.add(hull);

    for (const x of [-0.62, 0.62]) {
      const pontoon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 2.75), paint);
      pontoon.position.set(x, 0.44, 0.06);
      group.add(pontoon);
    }

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 10), glass);
    canopy.scale.set(0.92, 0.58, 1.65);
    canopy.position.set(0, 0.6, 0.1);
    group.add(canopy);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 1.25), trim);
    fin.position.set(0, 0.72, -0.78);
    group.add(fin);

    const rearWing = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.07, 0.38), dark);
    rearWing.position.set(0, 0.84, -1.46);
    group.add(rearWing);
    for (const x of [-0.84, 0.84]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.44), paint);
      endplate.position.set(x, 0.72, -1.46);
      group.add(endplate);
    }

    addWheels(group, dark, 0.83, 0.96, -0.94, 0.31, 0.26);
    addHeadlightsAndTail(group, 1.61, -1.53, 1.2);
  }

  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return group;
}
