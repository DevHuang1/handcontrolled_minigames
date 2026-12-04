import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { resolveRaceCar, type RaceCarId, type RaceCarSpec } from "./racingCars";

/**
 * Procedural race cars for the Neon Grand Prix.
 *
 * Each chassis is built from a smooth extruded silhouette rather than stacked
 * boxes: a low body shell, a glazed cockpit, flared arches and detailed wheels
 * with separate spin/steer pivots. The low-poly origins are still visible up
 * close, but the silhouette, stance and livery read clearly from the chase
 * camera while keeping the scene cheap enough for split-screen mobile play.
 */

export type RaceCarWheelRig = {
  /** Steering pivot. Front wheels yaw with the car; rears stay straight. */
  pivot: THREE.Group;
  /** Rolling pivot. Rotate `spin.rotation.x` to roll the tread. */
  spin: THREE.Group;
  radius: number;
  front: boolean;
};

type WheelSpec = {
  x: number;
  z: number;
  radius: number;
  width: number;
  front: boolean;
};

type CarMaterials = {
  paint: THREE.MeshPhysicalMaterial;
  carbon: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  tire: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  cockpit: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
};

const UP = new THREE.Vector3(0, 1, 0);

function add(
  parent: THREE.Object3D,
  mesh: THREE.Mesh,
  position?: [number, number, number],
  rotation?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  if (position) mesh.position.set(...position);
  if (rotation) mesh.rotation.set(...rotation);
  if (scale) mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

function box(
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  radius = 0.04,
): THREE.Mesh {
  const safeRadius = Math.max(
    0.002,
    Math.min(radius, Math.min(width, height, depth) * 0.42),
  );
  return new THREE.Mesh(
    new RoundedBoxGeometry(width, height, depth, 3, safeRadius),
    material,
  );
}

function cylinder(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments: number,
  material: THREE.Material,
): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments),
    material,
  );
}

/**
 * Extrudes a smooth closed silhouette drawn in the Z (length) / Y (height)
 * plane through the car's width, producing a rounded body shell.
 */
function profileMesh(
  points: Array<[number, number]>,
  width: number,
  material: THREE.Material,
  bevel = 0.035,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([z, y]) => new THREE.Vector3(z, y, 0)),
    true,
    "catmullrom",
    0.4,
  );
  const sampled = curve.getPoints(72);
  const shape = new THREE.Shape();
  shape.moveTo(sampled[0].x, sampled[0].y);
  for (let i = 1; i < sampled.length; i += 1) {
    shape.lineTo(sampled[i].x, sampled[i].y);
  }
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    steps: 1,
    curveSegments: 4,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geometry.translate(0, 0, -width / 2);
  geometry.rotateY(-Math.PI / 2);
  return new THREE.Mesh(geometry, material);
}

function strut(
  parent: THREE.Object3D,
  from: [number, number, number],
  to: [number, number, number],
  radius: number,
  material: THREE.Material,
): THREE.Mesh {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const direction = end.clone().sub(start);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, direction.length(), 6),
    material,
  );
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, direction.normalize());
  parent.add(mesh);
  return mesh;
}

function createMaterials(spec: RaceCarSpec, rivalTint: boolean): CarMaterials {
  const paintHex = rivalTint ? spec.rivalHex : spec.primaryHex;
  const livery = new THREE.Color(paintHex).lerp(
    new THREE.Color(0xffffff),
    rivalTint ? 0.88 : 0.55,
  );

  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: paintHex,
      metalness: 0.34,
      roughness: 0.24,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    carbon: new THREE.MeshStandardMaterial({
      color: 0x12151b,
      metalness: 0.52,
      roughness: 0.42,
    }),
    trim: new THREE.MeshStandardMaterial({
      color: livery,
      metalness: 0.55,
      roughness: 0.3,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x0d1d2b,
      metalness: 0.2,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.82,
    }),
    tire: new THREE.MeshStandardMaterial({
      color: 0x15171b,
      metalness: 0.02,
      roughness: 0.94,
    }),
    rim: new THREE.MeshStandardMaterial({
      color: spec.bodyStyle === "rally" ? 0xd9c08a : 0xc7d2df,
      metalness: 0.82,
      roughness: 0.28,
    }),
    brake: new THREE.MeshStandardMaterial({
      color: 0x2a2e35,
      metalness: 0.65,
      roughness: 0.5,
    }),
    cockpit: new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.68,
      metalness: 0.1,
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: 0xcfeeff,
      emissiveIntensity: 1.35,
      roughness: 0.18,
      metalness: 0.1,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x40060f,
      emissive: 0xff1f4f,
      emissiveIntensity: 2.1,
      roughness: 0.25,
    }),
  };
}

function createWheel(
  spec: WheelSpec,
  materials: CarMaterials,
): RaceCarWheelRig {
  const { x, z, radius, width, front } = spec;
  const side = x >= 0 ? 1 : -1;
  const pivot = new THREE.Group();
  pivot.position.set(x, radius, z);

  const spin = new THREE.Group();
  pivot.add(spin);

  const tireProfile = [
    [radius * 0.56, -width * 0.5],
    [radius * 0.82, -width * 0.5],
    [radius * 0.95, -width * 0.32],
    [radius, -width * 0.1],
    [radius, width * 0.1],
    [radius * 0.95, width * 0.32],
    [radius * 0.82, width * 0.5],
    [radius * 0.56, width * 0.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const tire = new THREE.Mesh(
    new THREE.LatheGeometry(tireProfile, 24),
    materials.tire,
  );
  tire.rotation.z = Math.PI / 2;
  spin.add(tire);

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.47, radius * 0.47, width * 0.8, 18),
    materials.brake,
  );
  disc.rotation.z = Math.PI / 2;
  spin.add(disc);

  const rimParts: THREE.BufferGeometry[] = [];
  const barrel = new THREE.CylinderGeometry(
    radius * 0.57,
    radius * 0.57,
    width * 0.72,
    18,
    1,
    true,
  );
  barrel.rotateZ(Math.PI / 2);
  rimParts.push(barrel);

  const lip = new THREE.TorusGeometry(radius * 0.5, radius * 0.035, 6, 18);
  lip.rotateY(Math.PI / 2);
  lip.translate(side * width * 0.47, 0, 0);
  rimParts.push(lip);

  const hub = new THREE.CylinderGeometry(
    radius * 0.15,
    radius * 0.15,
    width * 0.82,
    12,
  );
  hub.rotateZ(Math.PI / 2);
  rimParts.push(hub);

  for (let i = 0; i < 5; i += 1) {
    const spoke = new THREE.BoxGeometry(
      radius * 0.09,
      radius * 0.46,
      radius * 0.1,
    );
    spoke.translate(0, radius * 0.26, 0);
    spoke.rotateX((i / 5) * Math.PI * 2);
    spoke.translate(side * width * 0.43, 0, 0);
    rimParts.push(spoke);
  }

  const rimGeometry = mergeGeometries(rimParts, false);
  if (rimGeometry) {
    spin.add(new THREE.Mesh(rimGeometry, materials.rim));
    for (const part of rimParts) part.dispose();
  } else {
    for (const part of rimParts) {
      spin.add(new THREE.Mesh(part, materials.rim));
    }
  }

  return { pivot, spin, radius, front };
}

function mountWheels(
  group: THREE.Group,
  materials: CarMaterials,
  wheels: RaceCarWheelRig[],
  specs: WheelSpec[],
): void {
  for (const spec of specs) {
    const wheel = createWheel(spec, materials);
    wheels.push(wheel);
    group.add(wheel.pivot);
  }
}

function addArch(
  group: THREE.Group,
  x: number,
  z: number,
  radius: number,
  material: THREE.Material,
): void {
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.055, 6, 20, Math.PI),
    material,
  );
  arch.rotation.y = Math.PI / 2;
  arch.position.set(x, radius * 0.78, z);
  group.add(arch);
}

function buildFormula(
  group: THREE.Group,
  materials: CarMaterials,
  wheels: RaceCarWheelRig[],
): void {
  const { paint, carbon, trim, cockpit, headlight, taillight } = materials;

  // Floor plank and central tub.
  add(group, box(1.34, 0.07, 2.85, carbon, 0.025), [0, 0.12, 0.02]);
  add(
    group,
    profileMesh(
      [
        [-1.3, 0.16],
        [-0.9, 0.14],
        [0.85, 0.14],
        [1.28, 0.2],
        [1.26, 0.3],
        [1.02, 0.36],
        [0.52, 0.44],
        [0.02, 0.52],
        [-0.58, 0.58],
        [-1.16, 0.52],
        [-1.34, 0.38],
      ],
      0.68,
      paint,
      0.025,
    ),
  );

  // Nose cone tapering into the front wing.
  add(
    group,
    cylinder(0.055, 0.19, 1.16, 16, paint),
    [0, 0.31, 1.32],
    [Math.PI / 2, 0, 0],
    [1.65, 1, 0.62],
  );

  // Front wing: main plane, flap, endplates and pylons.
  add(group, box(2.02, 0.045, 0.44, carbon, 0.02), [0, 0.15, 1.86]);
  add(
    group,
    box(1.86, 0.035, 0.22, trim, 0.015),
    [0, 0.225, 1.94],
    [0.28, 0, 0],
  );
  for (const x of [-0.99, 0.99]) {
    add(group, box(0.05, 0.3, 0.54, paint, 0.02), [x, 0.21, 1.88]);
    add(
      group,
      box(0.012, 0.13, 0.34, trim, 0.005),
      [x + Math.sign(x) * 0.028, 0.22, 1.88],
    );
  }
  for (const x of [-0.28, 0.28]) {
    add(group, box(0.05, 0.16, 0.3, carbon, 0.015), [x, 0.2, 1.7]);
  }

  // Sidepods with radiator inlets.
  for (const x of [-0.49, 0.49]) {
    add(group, box(0.44, 0.32, 1.38, paint, 0.1), [x, 0.35, -0.16]);
    add(group, box(0.33, 0.18, 0.06, cockpit, 0.02), [x, 0.39, 0.54]);
    add(group, box(0.02, 0.02, 1.15, trim, 0.005), [x * 1.46, 0.47, -0.16]);
  }

  // Engine cover, airbox and cockpit surround.
  add(group, box(0.52, 0.29, 1.3, paint, 0.12), [0, 0.6, -0.62]);
  add(group, box(0.4, 0.26, 0.62, paint, 0.11), [0, 0.78, -0.2]);
  add(group, box(0.3, 0.15, 0.06, cockpit, 0.03), [0, 0.81, 0.11]);
  add(group, box(0.44, 0.05, 0.62, cockpit, 0.03), [0, 0.63, 0.13]);

  // Driver helmet nestled under the halo.
  add(
    group,
    new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), paint),
    [0, 0.8, 0.12],
  );
  add(group, box(0.23, 0.075, 0.06, cockpit, 0.025), [0, 0.81, 0.25]);
  add(group, box(0.36, 0.18, 0.12, carbon, 0.05), [0, 0.73, -0.16]);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.33, 0.027, 6, 24),
    carbon,
  );
  halo.rotation.x = Math.PI / 2;
  add(group, halo, [0, 0.88, 0.14]);
  strut(group, [0, 0.88, 0.47], [0, 0.62, 0.56], 0.028, carbon);

  // Mirrors.
  for (const x of [-1, 1]) {
    strut(group, [x * 0.23, 0.62, 0.24], [x * 0.34, 0.69, 0.3], 0.016, carbon);
    add(group, box(0.11, 0.06, 0.04, paint, 0.015), [x * 0.35, 0.69, 0.3]);
  }

  // Rear wing, beam wing and endplates.
  add(
    group,
    box(1.68, 0.05, 0.36, carbon, 0.02),
    [0, 0.88, -1.38],
    [-0.18, 0, 0],
  );
  add(
    group,
    box(1.58, 0.04, 0.22, trim, 0.015),
    [0, 0.97, -1.5],
    [-0.38, 0, 0],
  );
  for (const x of [-0.84, 0.84]) {
    add(group, box(0.05, 0.38, 0.56, paint, 0.02), [x, 0.8, -1.42]);
    add(
      group,
      box(0.012, 0.14, 0.36, trim, 0.005),
      [x + Math.sign(x) * 0.028, 0.8, -1.42],
    );
  }
  for (const x of [-0.22, 0.22]) {
    add(
      group,
      box(0.06, 0.42, 0.1, carbon, 0.02),
      [x, 0.68, -1.32],
      [0.12, 0, 0],
    );
  }
  add(group, box(0.9, 0.035, 0.2, carbon, 0.015), [0, 0.56, -1.4]);
  add(group, box(0.1, 0.05, 0.04, taillight, 0.015), [0, 0.39, -1.33]);

  // Suspension wishbones.
  for (const side of [-1, 1]) {
    const inner = 0.29 * side;
    for (const [wheelZ, armZ] of [
      [1.02, 1.18],
      [1.02, 0.86],
      [-0.92, -0.78],
      [-0.92, -1.06],
    ] as const) {
      strut(
        group,
        [inner, 0.27, armZ],
        [side * 0.68, 0.34, wheelZ],
        0.022,
        carbon,
      );
    }
    strut(group, [inner, 0.4, 1.0], [side * 0.66, 0.36, 1.02], 0.018, carbon);
    strut(group, [inner, 0.38, -0.9], [side * 0.66, 0.36, -0.92], 0.018, carbon);
  }

  // Headlight slivers on the front wing supports.
  for (const x of [-0.32, 0.32]) {
    add(group, box(0.14, 0.045, 0.03, headlight, 0.01), [x, 0.36, 1.82]);
  }

  // Livery flash along the nose.
  add(group, box(0.11, 0.012, 0.55, trim, 0.004), [0, 0.385, 1.24], [-0.12, 0, 0]);

  mountWheels(group, materials, wheels, [
    { x: -0.82, z: 1.02, radius: 0.3, width: 0.28, front: true },
    { x: 0.82, z: 1.02, radius: 0.3, width: 0.28, front: true },
    { x: -0.82, z: -0.92, radius: 0.34, width: 0.3, front: false },
    { x: 0.82, z: -0.92, radius: 0.34, width: 0.3, front: false },
  ]);
}

function buildGt(
  group: THREE.Group,
  materials: CarMaterials,
  wheels: RaceCarWheelRig[],
): void {
  const { paint, carbon, trim, glass, cockpit, headlight, taillight } =
    materials;

  // Sculpted wide-body shell.
  add(
    group,
    profileMesh(
      [
        [-1.58, 0.2],
        [-1.5, 0.14],
        [-1.1, 0.13],
        [0.8, 0.13],
        [1.45, 0.16],
        [1.58, 0.24],
        [1.56, 0.38],
        [1.3, 0.5],
        [0.6, 0.58],
        [-0.6, 0.6],
        [-1.2, 0.56],
        [-1.5, 0.45],
        [-1.6, 0.32],
      ],
      1.64,
      paint,
      0.045,
    ),
  );

  // Glazed cabin and painted roof panel.
  add(
    group,
    profileMesh(
      [
        [-1.02, 0.54],
        [-0.5, 0.56],
        [0.55, 0.62],
        [0.32, 0.85],
        [0.02, 0.96],
        [-0.6, 0.95],
        [-0.9, 0.82],
      ],
      1.32,
      glass,
      0.02,
    ),
  );
  add(
    group,
    profileMesh(
      [
        [-0.74, 0.9],
        [-0.4, 0.95],
        [0.08, 0.975],
        [0.2, 0.94],
        [-0.62, 0.88],
      ],
      1.36,
      paint,
      0.02,
    ),
  );

  // A- and C-pillars framing the canopy.
  for (const side of [-1, 1]) {
    strut(
      group,
      [side * 0.64, 0.6, 0.5],
      [side * 0.63, 0.94, 0.02],
      0.024,
      carbon,
    );
    strut(
      group,
      [side * 0.65, 0.62, -1.0],
      [side * 0.62, 0.93, -0.62],
      0.03,
      carbon,
    );
  }

  // Flared arches and rocker panels.
  for (const side of [-1, 1]) {
    addArch(group, side * 0.83, 1.0, 0.43, paint);
    addArch(group, side * 0.83, -1.0, 0.44, paint);
    add(group, box(0.09, 0.13, 1.75, carbon, 0.03), [side * 0.8, 0.16, 0]);
    add(group, box(0.02, 0.05, 2.35, trim, 0.006), [side * 0.835, 0.42, 0.02]);
    add(group, box(0.035, 0.17, 0.5, cockpit, 0.015), [side * 0.82, 0.42, 0.36]);
  }

  // Splitter, grille, rear diffuser and exhausts.
  add(group, box(1.84, 0.055, 0.44, carbon, 0.025), [0, 0.13, 1.46]);
  add(group, box(1.04, 0.14, 0.06, cockpit, 0.03), [0, 0.3, 1.56]);
  for (const x of [-0.72, 0.72]) {
    add(group, box(0.16, 0.05, 0.22, carbon, 0.015), [x, 0.2, 1.48], [0, 0, 0.2]);
  }
  add(group, box(1.48, 0.1, 0.36, carbon, 0.025), [0, 0.14, -1.5]);
  for (const x of [-0.55, -0.18, 0.18, 0.55]) {
    add(group, box(0.03, 0.16, 0.4, carbon, 0.008), [x, 0.18, -1.52]);
  }
  for (const x of [-0.17, 0.17]) {
    add(
      group,
      cylinder(0.05, 0.05, 0.16, 10, carbon),
      [x, 0.21, -1.58],
      [Math.PI / 2, 0, 0],
    );
  }

  // Rear wing on swan-neck pylons.
  add(group, box(1.7, 0.05, 0.36, carbon, 0.02), [0, 0.88, -1.44], [-0.14, 0, 0]);
  add(group, box(0.05, 0.24, 0.4, paint, 0.02), [-0.86, 0.86, -1.44]);
  add(group, box(0.05, 0.24, 0.4, paint, 0.02), [0.86, 0.86, -1.44]);
  for (const x of [-0.28, 0.28]) {
    add(group, box(0.055, 0.3, 0.12, carbon, 0.02), [x, 0.75, -1.36], [0.2, 0, 0]);
  }

  // Slim headlights, tail bar and mirrors.
  for (const side of [-1, 1]) {
    add(
      group,
      box(0.4, 0.075, 0.045, headlight, 0.018),
      [side * 0.53, 0.46, 1.52],
      [0, side * -0.18, 0],
    );
    add(group, box(0.26, 0.02, 0.03, trim, 0.006), [side * 0.52, 0.38, 1.55]);
    strut(group, [side * 0.7, 0.67, 0.34], [side * 0.84, 0.74, 0.38], 0.018, carbon);
    add(group, box(0.13, 0.065, 0.04, paint, 0.018), [side * 0.85, 0.74, 0.38]);
  }
  add(group, box(1.38, 0.07, 0.045, taillight, 0.015), [0, 0.52, -1.59]);

  // Hood vents and racing stripes.
  for (const x of [-0.36, 0.36]) {
    add(
      group,
      box(0.22, 0.012, 0.34, cockpit, 0.005),
      [x, 0.578, 0.92],
      [0.11, 0, 0],
    );
  }
  for (const x of [-0.11, 0.11]) {
    add(
      group,
      box(0.12, 0.012, 0.86, trim, 0.004),
      [x, 0.585, 0.92],
      [0.11, 0, 0],
    );
    add(group, box(0.12, 0.012, 0.7, trim, 0.004), [x, 1.005, -0.3]);
    add(group, box(0.12, 0.012, 0.5, trim, 0.004), [x, 0.605, -1.12]);
  }

  mountWheels(group, materials, wheels, [
    { x: -0.8, z: 1.0, radius: 0.35, width: 0.29, front: true },
    { x: 0.8, z: 1.0, radius: 0.35, width: 0.29, front: true },
    { x: -0.8, z: -1.0, radius: 0.36, width: 0.31, front: false },
    { x: 0.8, z: -1.0, radius: 0.36, width: 0.31, front: false },
  ]);
}

function buildRally(
  group: THREE.Group,
  materials: CarMaterials,
  wheels: RaceCarWheelRig[],
): void {
  const { paint, carbon, trim, glass, cockpit, headlight, taillight } =
    materials;

  // Tall hatchback shell.
  add(
    group,
    profileMesh(
      [
        [-1.44, 0.18],
        [-1.2, 0.13],
        [-0.7, 0.12],
        [0.8, 0.13],
        [1.3, 0.16],
        [1.43, 0.24],
        [1.39, 0.42],
        [1.18, 0.56],
        [0.6, 0.67],
        [-0.6, 0.69],
        [-1.24, 0.65],
        [-1.4, 0.52],
        [-1.46, 0.32],
      ],
      1.58,
      paint,
      0.045,
    ),
  );

  // Upright glazed cabin, painted roof and pillars.
  add(
    group,
    profileMesh(
      [
        [-1.08, 0.64],
        [-0.4, 0.63],
        [0.4, 0.65],
        [0.58, 0.74],
        [0.28, 0.93],
        [-0.3, 0.99],
        [-0.92, 0.96],
        [-1.14, 0.8],
      ],
      1.3,
      glass,
      0.02,
    ),
  );
  add(group, box(1.35, 0.055, 1.0, paint, 0.03), [0, 0.995, -0.35]);
  for (const side of [-1, 1]) {
    strut(
      group,
      [side * 0.63, 0.68, 0.48],
      [side * 0.61, 0.97, 0.16],
      0.026,
      carbon,
    );
    strut(
      group,
      [side * 0.64, 0.68, -1.06],
      [side * 0.61, 0.97, -0.76],
      0.03,
      carbon,
    );
  }

  // Roof scoop, rear spoiler and mud flaps.
  add(group, box(0.36, 0.12, 0.44, carbon, 0.045), [0, 1.06, -0.14]);
  add(group, box(0.24, 0.06, 0.06, cockpit, 0.02), [0, 1.07, 0.09]);
  add(group, box(1.46, 0.06, 0.32, paint, 0.025), [0, 1.12, -1.28], [-0.15, 0, 0]);
  for (const side of [-1, 1]) {
    add(group, box(0.05, 0.16, 0.34, carbon, 0.015), [side * 0.73, 1.09, -1.28]);
    add(group, box(0.26, 0.19, 0.035, carbon, 0.012), [side * 0.7, 0.21, 0.58]);
    add(group, box(0.26, 0.19, 0.035, carbon, 0.012), [side * 0.7, 0.21, -1.4]);
  }

  // Arch flares, rocker stripes and door intakes.
  for (const side of [-1, 1]) {
    addArch(group, side * 0.82, 0.98, 0.43, paint);
    addArch(group, side * 0.82, -0.98, 0.44, paint);
    add(group, box(0.09, 0.14, 1.6, carbon, 0.03), [side * 0.79, 0.17, 0]);
    add(group, box(0.02, 0.11, 2.1, trim, 0.006), [side * 0.805, 0.47, -0.05]);
    add(group, box(0.04, 0.09, 0.36, cockpit, 0.015), [side * 0.8, 0.6, 0.1]);
  }

  // Skid plate, splitter and grille.
  add(group, box(1.26, 0.035, 0.5, carbon, 0.02), [0, 0.105, 1.3]);
  add(group, box(1.62, 0.06, 0.34, carbon, 0.025), [0, 0.15, 1.42]);
  add(group, box(0.86, 0.16, 0.06, cockpit, 0.03), [0, 0.36, 1.45]);

  // Roof light pod with four lamps.
  add(group, box(1.0, 0.1, 0.12, carbon, 0.03), [0, 0.54, 1.46]);
  for (const x of [-0.36, -0.12, 0.12, 0.36]) {
    add(
      group,
      cylinder(0.095, 0.095, 0.06, 14, headlight),
      [x, 0.55, 1.53],
      [Math.PI / 2, 0, 0],
    );
    add(
      group,
      cylinder(0.115, 0.115, 0.03, 14, carbon),
      [x, 0.55, 1.49],
      [Math.PI / 2, 0, 0],
    );
  }

  // Taillights and rear bumper.
  for (const side of [-1, 1]) {
    add(group, box(0.3, 0.12, 0.05, taillight, 0.02), [side * 0.54, 0.55, -1.44]);
    add(group, box(0.18, 0.045, 0.04, headlight, 0.012), [side * 0.58, 0.43, 1.47]);
    strut(group, [side * 0.74, 0.72, 0.3], [side * 0.83, 0.78, 0.36], 0.018, carbon);
    add(group, box(0.12, 0.06, 0.04, paint, 0.018), [side * 0.84, 0.78, 0.36]);
  }

  // Twin racing stripes and hood vents.
  for (const x of [-0.12, 0.12]) {
    add(
      group,
      box(0.14, 0.012, 0.76, trim, 0.004),
      [x, 0.655, 0.9],
      [0.18, 0, 0],
    );
    add(group, box(0.14, 0.012, 0.95, trim, 0.004), [x, 1.032, -0.35]);
    add(group, box(0.14, 0.012, 0.38, trim, 0.004), [x, 0.69, -1.2]);
  }
  for (const x of [-0.34, 0.34]) {
    add(
      group,
      box(0.18, 0.012, 0.26, cockpit, 0.005),
      [x, 0.642, 1.0],
      [0.18, 0, 0],
    );
  }

  mountWheels(group, materials, wheels, [
    { x: -0.8, z: 0.98, radius: 0.35, width: 0.31, front: true },
    { x: 0.8, z: 0.98, radius: 0.35, width: 0.31, front: true },
    { x: -0.8, z: -0.98, radius: 0.36, width: 0.33, front: false },
    { x: 0.8, z: -0.98, radius: 0.36, width: 0.33, front: false },
  ]);
}

function buildPrototype(
  group: THREE.Group,
  materials: CarMaterials,
  wheels: RaceCarWheelRig[],
): void {
  const { paint, carbon, trim, glass, cockpit, headlight, taillight } =
    materials;

  // Low-drag hull with a bubble canopy.
  add(
    group,
    profileMesh(
      [
        [-1.56, 0.14],
        [-1.2, 0.1],
        [-0.6, 0.1],
        [0.8, 0.11],
        [1.34, 0.13],
        [1.55, 0.18],
        [1.57, 0.28],
        [1.4, 0.36],
        [1.1, 0.44],
        [0.5, 0.5],
        [-0.5, 0.53],
        [-1.2, 0.48],
        [-1.5, 0.4],
        [-1.58, 0.25],
      ],
      1.6,
      paint,
      0.04,
    ),
  );

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glass);
  canopy.scale.set(0.56, 0.36, 1.05);
  add(group, canopy, [0, 0.55, 0.12]);
  add(group, box(0.08, 0.04, 0.6, trim, 0.014), [0, 0.9, 0.02], [-0.1, 0, 0]);

  // Covered fenders and side pods.
  for (const side of [-1, 1]) {
    add(group, box(0.44, 0.3, 1.02, paint, 0.1), [side * 0.76, 0.46, 1.02]);
    add(group, box(0.44, 0.3, 1.02, paint, 0.1), [side * 0.76, 0.46, -0.98]);
    add(group, box(0.4, 0.27, 1.62, paint, 0.1), [side * 0.53, 0.31, -0.06]);
    add(group, box(0.28, 0.13, 0.05, cockpit, 0.02), [side * 0.48, 0.36, 0.76]);
    add(group, box(0.02, 0.05, 1.9, trim, 0.006), [side * 0.79, 0.47, 0]);
    addArch(group, side * 0.82, 1.0, 0.4, carbon);
    addArch(group, side * 0.82, -0.98, 0.41, carbon);
  }

  // Splitter, dive planes, diffuser and rear wing.
  add(group, box(1.94, 0.05, 0.42, carbon, 0.025), [0, 0.1, 1.5]);
  for (const side of [-1, 1]) {
    add(group, box(0.24, 0.025, 0.2, carbon, 0.01), [side * 0.86, 0.16, 1.32], [0, 0, side * 0.18]);
    add(group, box(0.05, 0.35, 0.42, paint, 0.02), [side * 0.86, 0.9, -1.45]);
    add(group, box(0.06, 0.34, 0.14, carbon, 0.02), [side * 0.42, 0.64, -1.35], [0.25, 0, 0]);
  }
  add(group, box(1.78, 0.05, 0.4, carbon, 0.02), [0, 0.9, -1.45], [-0.12, 0, 0]);
  add(group, box(1.42, 0.09, 0.34, carbon, 0.025), [0, 0.14, -1.5]);
  for (const x of [-0.5, -0.17, 0.17, 0.5]) {
    add(group, box(0.03, 0.14, 0.36, carbon, 0.008), [x, 0.18, -1.52]);
  }
  add(group, box(0.06, 0.26, 1.3, trim, 0.02), [0, 0.64, -0.76]);

  // Headlight slits and tail bar.
  for (const side of [-1, 1]) {
    for (const z of [1.36, 1.44]) {
      add(
        group,
        box(0.05, 0.17, 0.035, headlight, 0.012),
        [side * 0.66, 0.43, z],
      );
    }
    add(group, box(0.18, 0.04, 0.04, headlight, 0.012), [side * 0.88, 0.37, 1.36]);
  }
  add(group, box(1.2, 0.06, 0.045, taillight, 0.015), [0, 0.42, -1.57]);

  // Mirrors tucked against the canopy.
  for (const side of [-1, 1]) {
    strut(group, [side * 0.52, 0.63, 0.5], [side * 0.63, 0.66, 0.56], 0.015, carbon);
    add(group, box(0.1, 0.05, 0.035, paint, 0.015), [side * 0.64, 0.66, 0.56]);
  }

  // Shaded hood channel and cockpit rain light.
  add(group, box(0.5, 0.012, 0.6, carbon, 0.006), [0, 0.51, 1.02]);
  add(group, box(0.16, 0.035, 0.04, taillight, 0.012), [0, 0.36, -1.34]);

  mountWheels(group, materials, wheels, [
    { x: -0.84, z: 1.0, radius: 0.33, width: 0.28, front: true },
    { x: 0.84, z: 1.0, radius: 0.33, width: 0.28, front: true },
    { x: -0.84, z: -0.98, radius: 0.34, width: 0.3, front: false },
    { x: 0.84, z: -0.98, radius: 0.34, width: 0.3, front: false },
  ]);
}

export function createRaceCarMesh(
  carId: RaceCarId,
  options: { rivalTint?: boolean } = {},
): THREE.Group {
  const spec = resolveRaceCar(carId);
  const materials = createMaterials(spec, options.rivalTint === true);
  const group = new THREE.Group();
  const wheels: RaceCarWheelRig[] = [];

  switch (spec.bodyStyle) {
    case "formula":
      buildFormula(group, materials, wheels);
      break;
    case "gt":
      buildGt(group, materials, wheels);
      break;
    case "rally":
      buildRally(group, materials, wheels);
      break;
    default:
      buildPrototype(group, materials, wheels);
      break;
  }

  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  group.scale.setScalar(0.92);
  group.userData.paintMaterial = materials.paint;
  group.userData.wheels = wheels;
  return group;
}
