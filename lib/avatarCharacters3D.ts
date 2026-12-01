import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  HUMAN_AVATAR_PALETTES,
  ROBOT_AVATAR_PALETTES,
  type HumanAvatarStyle,
  type RobotAvatarStyle,
} from "./avatarStyles";

/**
 * Character-specific geometry layered on top of the shared procedural rigs.
 *
 * createHuman/createRobot own the animated skeleton (hands, grip, jaw, visor,
 * chest core, antenna). These decorators add silhouettes and accessories for
 * the Knight, Scholar, Cyber, Titan, Oracle and Scout characters without
 * touching that contract, so hand tracking and robot emotes keep working.
 */

type RigIdle = {
  head?: THREE.Object3D;
  torso?: THREE.Object3D;
  chest?: THREE.Object3D;
  jaw?: THREE.Object3D;
  hair?: THREE.Object3D;
};

function add(
  parent: THREE.Object3D,
  mesh: THREE.Mesh,
  position?: [number, number, number],
  rotation?: [number, number, number],
  scale?: [number, number, number],
): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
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
  radius = 0.015,
): THREE.Mesh {
  return new THREE.Mesh(
    new RoundedBoxGeometry(width, height, depth, 4, radius),
    material,
  );
}

function metal(color: number, roughness = 0.3, metalness = 0.88) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
  });
}

function glow(color: number, emissive: number, intensity = 1.5) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: intensity,
    roughness: 0.2,
    metalness: 0.25,
  });
}

function cloth(color: number, roughness = 0.86) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.0,
    sheen: 0.3,
    sheenColor: new THREE.Color(color).offsetHSL(0, 0, 0.18),
    sheenRoughness: 0.7,
    side: THREE.DoubleSide,
  });
}

/** Knight: steel helmet, visor slit, pauldrons, cape. */
function decorateKnight(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.knight;
  const steel = metal(0x59616d, 0.28, 0.92);
  const darkSteel = metal(0x262c35, 0.35, 0.8);
  const gold = metal(0xd4af37, 0.24, 0.95);
  const cape = cloth(palette.jacket, 0.92);

  if (idle.head) {
    add(
      idle.head,
      new THREE.Mesh(
        new THREE.SphereGeometry(0.235, 28, 20),
        steel,
      ),
      [0, 0.055, -0.005],
      undefined,
      [1.03, 1.12, 1.05],
    );
    add(
      idle.head,
      box(0.255, 0.028, 0.02, glow(palette.jacketSheen, palette.jacketSheen, 1.35)),
      [0, 0.05, -0.258],
    );
    add(
      idle.head,
      box(0.022, 0.16, 0.022, darkSteel, 0.006),
      [0, 0.02, -0.268],
    );
    add(
      idle.head,
      box(0.03, 0.18, 0.24, gold, 0.006),
      [0, 0.31, 0.02],
      [-0.28, 0, 0],
    );
    if (idle.hair) idle.hair.visible = false;
  }

  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(
        new THREE.SphereGeometry(0.205, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
        steel,
      ),
      [side * 0.45, 1.72, 0],
      undefined,
      [1.18, 0.8, 1.18],
    );
    add(
      group,
      new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 10), gold),
      [side * 0.63, 1.8, 0],
      [0, 0, -side * (Math.PI / 2)],
    );
  }

  add(
    idle.torso ?? group,
    box(0.62, 0.86, 0.028, cape, 0.01),
    [0, 0.36, 0.22],
    [0.08, 0, 0],
  );
  for (const side of [-1, 1] as const) {
    add(
      idle.torso ?? group,
      new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), gold),
      [side * 0.22, 0.55, 0.2],
    );
  }
}

/** Scholar: long robe, wide-brim hat, beard and glasses. */
function decorateScholar(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.scholar;
  const robe = cloth(palette.jacket);
  const hat = cloth(palette.jacketLapel, 0.8);
  const gold = metal(0xd4af37, 0.3, 0.9);
  const hair = new THREE.MeshStandardMaterial({
    color: palette.hairHighlight,
    roughness: 0.7,
    metalness: 0.0,
  });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.55,
    clearcoat: 1,
  });

  add(
    group,
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.47, 1.02, 28, 1, true),
      robe,
    ),
    [0, 0.62, 0],
  );
  add(
    group,
    new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.06, 28), gold),
    [0, 1.1, 0],
  );
  add(group, box(0.055, 0.92, 0.02, gold, 0.008), [0, 0.62, -0.36]);

  if (idle.head) {
    add(
      idle.head,
      new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.022, 32), hat),
      [0, 0.255, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.26, 24), hat),
      [0, 0.38, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.014, 8, 24), gold),
      [0, 0.285, 0],
      [Math.PI / 2, 0, 0],
    );
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.008, 8, 20), gold),
        [side * 0.082, 0.038, -0.238],
        [0, Math.PI, 0],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.CircleGeometry(0.05, 18), lens),
        [side * 0.082, 0.038, -0.236],
        [0, Math.PI, 0],
      );
    }
    add(idle.head, box(0.06, 0.008, 0.008, gold, 0.003), [0, 0.04, -0.24]);
    if (idle.jaw) {
      add(
        idle.jaw,
        new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.3, 16), hair),
        [0, -0.2, -0.1],
        [Math.PI, 0, 0],
      );
      add(idle.jaw, box(0.1, 0.025, 0.02, hair, 0.008), [0, -0.07, -0.19]);
    }
  }
}

/** Cyber: visor, headset, neon backpack and chest strips. */
function decorateCyber(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.cyber;
  const tech = metal(0x111827, 0.4, 0.55);
  const neon = glow(palette.jacketSheen, palette.jacketSheen, 1.6);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x050a14,
    roughness: 0.06,
    metalness: 0.35,
    transparent: true,
    opacity: 0.9,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });

  if (idle.head) {
    add(idle.head, box(0.32, 0.085, 0.045, glass, 0.02), [0, 0.04, -0.225]);
    add(idle.head, box(0.26, 0.022, 0.012, neon, 0.005), [0, 0.04, -0.253]);
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 20), tech),
        [side * 0.207, 0.01, 0],
        [0, 0, Math.PI / 2],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.01, 8, 22), neon),
        [side * 0.207, 0.01, 0],
        [0, Math.PI / 2, 0],
      );
    }
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 8, 24, Math.PI), tech),
      [0, 0.01, 0],
    );
  }

  add(group, box(0.4, 0.52, 0.16, tech, 0.04), [0, 1.35, 0.2]);
  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 12), neon),
      [side * 0.12, 1.35, 0.29],
    );
  }

  if (idle.chest) {
    for (const side of [-1, 1] as const) {
      add(
        idle.chest,
        box(0.028, 0.22, 0.012, neon, 0.006),
        [side * 0.17, 0.1, -0.19],
      );
    }
  }
}

/** Titan: oversized pauldrons, horned helm, chest armour and thrusters. */
function decorateTitan(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.titan;
  const armour = metal(palette.shell, 0.34, 0.78);
  const trim = metal(palette.trim, 0.26, 0.92);
  const jet = glow(palette.glow, palette.glowEmissive, 1.7);

  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.6),
        armour,
      ),
      [side * 0.64, 2.32, 0],
      undefined,
      [1.2, 0.82, 1.22],
    );
    add(
      group,
      new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 10), trim),
      [side * 0.82, 2.44, 0],
      [0, 0, -side * (Math.PI / 2)],
    );
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.4, 16), armour),
      [side * 0.28, 1.62, -0.3],
      [Math.PI / 2, 0, 0],
    );
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16), jet),
      [side * 0.28, 1.62, -0.5],
      [Math.PI / 2, 0, 0],
    );
  }

  if (idle.head) {
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 12), trim),
        [side * 0.16, 0.3, 0.02],
        [0, 0, -side * 0.45],
      );
    }
    add(idle.head, box(0.03, 0.14, 0.2, trim, 0.008), [0, 0.34, 0.02]);
  }

  if (idle.torso) {
    // Leave the animated chest core visible in the middle of the plating.
    add(idle.torso, box(0.5, 0.08, 0.13, armour, 0.03), [0, 0.73, 0.34]);
    add(idle.torso, box(0.5, 0.1, 0.13, armour, 0.03), [0, 0.35, 0.3]);
    for (const side of [-1, 1] as const) {
      add(idle.torso, box(0.12, 0.3, 0.13, armour, 0.03), [
        side * 0.29,
        0.54,
        0.33,
      ]);
    }
  }
}

/** Oracle: halo, floating rings/shards, crest and translucent robe panels. */
function decorateOracle(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.oracle;
  const halo = glow(palette.glow, palette.glowEmissive, 1.45);
  const trim = metal(palette.trim, 0.3, 0.85);
  const robe = new THREE.MeshPhysicalMaterial({
    color: palette.shellAccent,
    roughness: 0.62,
    metalness: 0.12,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    sheen: 0.35,
    sheenColor: new THREE.Color(palette.trim),
  });

  if (idle.head) {
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.015, 10, 48), halo),
      [0, 0.5, 0],
      [Math.PI / 2, 0, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.009, 8, 36), halo),
      [0, 0.4, 0],
      [Math.PI / 2 + 0.3, 0.2, 0],
    );
    add(idle.head, box(0.03, 0.22, 0.16, trim, 0.008), [0, 0.34, 0.02]);
    for (const [x, y, z] of [
      [0.4, 0.3, 0.12],
      [-0.38, 0.2, 0.1],
      [0.05, 0.12, 0.42],
    ] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.OctahedronGeometry(0.045), halo),
        [x, y, z],
      );
    }
  }

  add(
    group,
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.5, 0.12, 28, 1, true),
      robe,
    ),
    [0, 1.3, 0],
  );
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    add(
      group,
      box(0.12, 0.92, 0.025, robe, 0.008),
      [Math.sin(angle) * 0.38, 0.55, Math.cos(angle) * 0.31],
      [0, angle, 0],
    );
  }
}

/** Scout: antenna array, winglets, wide visor bar and shoulder pods. */
function decorateScout(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.scout;
  const carbon = metal(palette.carbon, 0.46, 0.4);
  const trim = metal(palette.trim, 0.28, 0.86);
  const neon = glow(palette.glow, palette.glowEmissive, 1.6);

  if (idle.head) {
    for (const [x, tilt, height] of [
      [0, 0, 0.34],
      [0.11, 0.28, 0.3],
      [-0.11, -0.28, 0.3],
    ] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.22, 8), trim),
        [x, height, 0.02],
        [0, 0, tilt],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), neon),
        [x + Math.sin(tilt) * 0.11, height + 0.11, 0.02],
      );
    }
    add(idle.head, box(0.32, 0.08, 0.05, carbon, 0.02), [0, 0.03, 0.19]);
    add(idle.head, box(0.26, 0.03, 0.02, neon, 0.008), [0, 0.03, 0.222]);
  }

  for (const side of [-1, 1] as const) {
    add(
      group,
      box(0.34, 0.03, 0.12, carbon, 0.01),
      [side * 0.5, 1.9, -0.16],
      [0, 0, side * 0.25],
    );
    add(
      group,
      box(0.26, 0.012, 0.02, neon, 0.004),
      [side * 0.53, 1.92, -0.11],
      [0, 0, side * 0.25],
    );
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), trim),
      [side * 0.72, 2.3, 0],
      [0, 0, Math.PI / 2],
    );
  }
  add(group, box(0.3, 0.28, 0.12, carbon, 0.03), [0, 2.0, -0.26]);
}

export function decorateHumanAvatar(
  group: THREE.Group,
  style: HumanAvatarStyle,
): void {
  if (style === "classic") return;
  const idle = group.userData.idle as RigIdle | undefined;
  if (!idle?.head || !idle.torso) return;
  if (style === "knight") decorateKnight(group, idle);
  else if (style === "scholar") decorateScholar(group, idle);
  else if (style === "cyber") decorateCyber(group, idle);
}

export function decorateRobotAvatar(
  group: THREE.Group,
  style: RobotAvatarStyle,
): void {
  if (style === "sentio") return;
  const idle = group.userData.idle as RigIdle | undefined;
  if (!idle?.head || !idle.torso) return;
  if (style === "titan") decorateTitan(group, idle);
  else if (style === "oracle") decorateOracle(group, idle);
  else if (style === "scout") decorateScout(group, idle);
}
