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
 * Classic, Knight, Scholar, Cyber, Titan, Oracle and Scout characters without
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

function metal(color: number, roughness = 0.28, metalness = 0.88) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: 0.42,
    clearcoatRoughness: 0.2,
  });
}

function glow(color: number, emissive: number, intensity = 1.55) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: intensity,
    roughness: 0.18,
    metalness: 0.22,
  });
}

function cloth(color: number, roughness = 0.84) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.0,
    sheen: 0.38,
    sheenColor: new THREE.Color(color).offsetHSL(0, 0, 0.2),
    sheenRoughness: 0.65,
    side: THREE.DoubleSide,
  });
}

/** Classic: tailored silk necktie and brushed gold lapel pin. */
function decorateClassic(_group: THREE.Group, idle: RigIdle) {
  const silk = new THREE.MeshPhysicalMaterial({
    color: 0x7f1d1d,
    roughness: 0.38,
    metalness: 0.04,
    sheen: 0.55,
    sheenColor: new THREE.Color(0xdc2626),
    sheenRoughness: 0.45,
  });
  const gold = metal(0xd4af37, 0.22, 0.94);

  if (idle.chest) {
    // Windsor knot + tapered tie blade resting neatly on the shirt front (-Z)
    add(
      idle.chest,
      new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 1), silk),
      [0, 0.34, -0.225],
      [0, 0, Math.PI / 4],
      [1.05, 0.95, 0.55],
    );
    add(
      idle.chest,
      new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.042, 0.36, 8), silk),
      [0, 0.14, -0.232],
      [0.04, 0, 0],
      [1.0, 1.0, 0.32],
    );
    add(
      idle.chest,
      new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.06, 8), silk),
      [0, -0.065, -0.238],
      [Math.PI, 0, 0],
      [1.0, 1.0, 0.32],
    );
  }
  if (idle.torso) {
    // Subtle gold lapel pin on left lapel
    add(
      idle.torso,
      new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 14), gold),
      [0.145, 0.62, -0.275],
      [Math.PI / 2, 0, 0],
    );
  }
}

/** Knight: sculpted great-helm, brow visor, crest plume, breastplate, layered pauldrons, curved cape. */
function decorateKnight(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.knight;
  const steel = metal(0x646e7d, 0.24, 0.92);
  const darkSteel = metal(0x232933, 0.34, 0.82);
  const gold = metal(0xd4af37, 0.22, 0.95);
  const capeMat = cloth(palette.jacket, 0.9);
  const plumeMat = cloth(0xb91c1c, 0.72);

  if (idle.head) {
    // Contoured helm dome + chin bevor
    add(
      idle.head,
      new THREE.Mesh(new THREE.SphereGeometry(0.24, 30, 22), steel),
      [0, 0.055, -0.005],
      undefined,
      [1.02, 1.12, 1.06],
    );
    // Beveled brow visor guard
    add(
      idle.head,
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.255, 0.245, 0.075, 24, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
        darkSteel,
      ),
      [0, 0.075, -0.015],
      [0, Math.PI, 0],
    );
    // Glowing visor eye slit
    add(
      idle.head,
      box(0.24, 0.024, 0.022, glow(palette.jacketSheen, palette.jacketSheen, 1.45), 0.006),
      [0, 0.052, -0.256],
    );
    // Gold vertical nasal bar & crown brow band
    add(
      idle.head,
      box(0.022, 0.175, 0.024, gold, 0.006),
      [0, 0.018, -0.268],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.238, 0.012, 10, 32), gold),
      [0, 0.135, -0.005],
      [Math.PI / 2, 0, 0],
    );
    // Swept gold crest ridge + crimson horsehair plume (kept compact for max.y <= 2.7)
    add(
      idle.head,
      box(0.028, 0.085, 0.26, gold, 0.008),
      [0, 0.305, 0.01],
      [-0.18, 0, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(
        new THREE.TorusGeometry(0.145, 0.028, 10, 24, Math.PI * 0.88),
        plumeMat,
      ),
      [0, 0.235, 0.06],
      [0, Math.PI / 2, 0.15],
    );
    if (idle.hair) idle.hair.visible = false;
  }

  // Sculpted steel gorget & breastplate cuirass
  if (idle.torso) {
    add(
      idle.torso,
      new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.036, 12, 28), steel),
      [0, 0.78, 0.0],
      [Math.PI / 2, 0, 0],
      [1.15, 0.95, 1.0],
    );
    add(
      idle.torso,
      box(0.46, 0.44, 0.09, steel, 0.036),
      [0, 0.48, -0.235],
      [0.06, 0, 0],
    );
    // Gold breastplate crest V-trim
    for (const side of [-1, 1] as const) {
      add(
        idle.torso,
        box(0.18, 0.022, 0.02, gold, 0.005),
        [side * 0.08, 0.56, -0.282],
        [0, 0, -side * 0.42],
      );
    }
  }

  // Layered articulated pauldrons with gold rim
  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(
        new THREE.SphereGeometry(0.215, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
        steel,
      ),
      [side * 0.46, 1.72, 0],
      [0, 0, -side * 0.22],
      [1.16, 0.8, 1.18],
    );
    add(
      group,
      new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.012, 8, 24), gold),
      [side * 0.47, 1.66, 0],
      [Math.PI / 2, side * 0.22, 0],
    );
    add(
      group,
      new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.16, 10), gold),
      [side * 0.65, 1.8, 0],
      [0, 0, -side * (Math.PI / 2)],
    );
  }

  // Curved draped cloak (open cylindrical arc instead of a flat slab)
  add(
    idle.torso ?? group,
    new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.34,
        0.48,
        0.92,
        24,
        1,
        true,
        -Math.PI * 0.34,
        Math.PI * 0.68,
      ),
      capeMat,
    ),
    [0, 0.3, 0.04],
    [0.14, 0, 0],
  );
  for (const side of [-1, 1] as const) {
    add(
      idle.torso ?? group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.016, 16), gold),
      [side * 0.22, 0.72, -0.18],
      [Math.PI / 2, 0, 0],
    );
  }
}

/** Scholar: draped arcane robe, gold-trimmed stole, pointed curved-brim hat, fuller beard, wire spectacles. */
function decorateScholar(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.scholar;
  const robe = cloth(palette.jacket);
  const hatMat = cloth(palette.jacketLapel, 0.78);
  const stoleMat = cloth(0x312e81, 0.76);
  const gold = metal(0xd4af37, 0.26, 0.92);
  const arcaneGem = glow(0x67e8f9, 0x22d3ee, 1.4);
  const hair = new THREE.MeshStandardMaterial({
    color: palette.hairHighlight,
    roughness: 0.68,
    metalness: 0.0,
  });
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.06,
    metalness: 0.15,
    transparent: true,
    opacity: 0.48,
    clearcoat: 1,
  });

  // Flared lower robe skirt with gold belt sash
  add(
    group,
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.49, 1.02, 32, 1, true),
      robe,
    ),
    [0, 0.6, 0],
  );
  add(
    group,
    new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.03, 10, 32), gold),
    [0, 1.08, 0],
    [Math.PI / 2, 0, 0],
    [1.04, 0.78, 1],
  );
  add(
    group,
    new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), arcaneGem),
    [0, 1.08, -0.275],
    undefined,
    [0.9, 1.1, 0.6],
  );

  // Embroidered arcane stole draping down both sides of the chest
  for (const side of [-1, 1] as const) {
    add(
      idle.torso ?? group,
      box(0.088, 0.74, 0.022, stoleMat, 0.008),
      [side * 0.145, 0.36, -0.255],
      [0.05, 0, -side * 0.04],
    );
    add(
      idle.torso ?? group,
      box(0.092, 0.024, 0.024, gold, 0.005),
      [side * 0.158, 0.01, -0.268],
    );
  }

  if (idle.head) {
    // Wide gently-curved scholar/arcanist hat brim + tapered conical crown (fits max.y < 2.68)
    add(
      idle.head,
      new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.41, 0.022, 36), hatMat),
      [0, 0.245, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.395, 0.012, 8, 36), gold),
      [0, 0.245, 0],
      [Math.PI / 2, 0, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.ConeGeometry(0.215, 0.31, 28), hatMat),
      [0, 0.395, 0.015],
      [0.1, 0, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.018, 10, 28), gold),
      [0, 0.268, 0],
      [Math.PI / 2, 0, 0],
    );
    // Gold spectacles with nose bridge
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.007, 8, 22), gold),
        [side * 0.082, 0.038, -0.238],
        [0, Math.PI, 0],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.CircleGeometry(0.048, 18), lens),
        [side * 0.082, 0.038, -0.236],
        [0, Math.PI, 0],
      );
    }
    add(idle.head, box(0.056, 0.008, 0.008, gold, 0.003), [0, 0.04, -0.24]);
    if (idle.jaw) {
      // Sculpted layered beard + mustache
      add(
        idle.jaw,
        new THREE.Mesh(new THREE.ConeGeometry(0.135, 0.28, 18), hair),
        [0, -0.18, -0.105],
        [Math.PI, 0, 0],
        [1.05, 1.0, 0.78],
      );
      add(
        idle.jaw,
        new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), hair),
        [0, -0.09, -0.145],
        undefined,
        [1.18, 0.85, 0.72],
      );
      for (const side of [-1, 1] as const) {
        add(
          idle.jaw,
          new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.05, 6, 10), hair),
          [side * 0.042, -0.055, -0.195],
          [0, 0, side * 1.25],
        );
      }
    }
  }
}

/** Cyber: curved wrap-around holographic visor, illuminated headset, neural collar, contoured power-pack. */
function decorateCyber(group: THREE.Group, idle: RigIdle) {
  const palette = HUMAN_AVATAR_PALETTES.cyber;
  const tech = metal(0x111827, 0.34, 0.65);
  const trim = metal(0x334155, 0.24, 0.84);
  const neon = glow(palette.jacketSheen, palette.jacketSheen, 1.65);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x040914,
    roughness: 0.05,
    metalness: 0.32,
    transparent: true,
    opacity: 0.9,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });

  if (idle.head) {
    // Curved wrap-around smoked visor hugging the face
    add(
      idle.head,
      new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.252,
          0.246,
          0.088,
          28,
          1,
          true,
          -Math.PI * 0.36,
          Math.PI * 0.72,
        ),
        glass,
      ),
      [0, 0.04, -0.008],
      [0, Math.PI, 0],
    );
    // Curved neon HUD scanline across visor
    add(
      idle.head,
      new THREE.Mesh(
        new THREE.TorusGeometry(0.256, 0.009, 8, 28, Math.PI * 0.64),
        neon,
      ),
      [0, 0.04, -0.008],
      [Math.PI / 2, 0, Math.PI * 0.68],
    );
    // Illuminated ear-pods + overhead band
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.052, 22), tech),
        [side * 0.214, 0.015, 0],
        [0, 0, Math.PI / 2],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.01, 8, 22), neon),
        [side * 0.228, 0.015, 0],
        [0, Math.PI / 2, 0],
      );
    }
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.014, 8, 28, Math.PI), trim),
      [0, 0.015, 0],
    );
  }

  // Glowing neural collar ring
  if (idle.torso) {
    add(
      idle.torso,
      new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.014, 10, 28), neon),
      [0, 0.805, 0.01],
      [Math.PI / 2, 0, 0],
      [1.06, 0.94, 1],
    );
  }

  // Contoured dorsal power-pack with dual glowing energy cells
  add(group, box(0.38, 0.5, 0.15, tech, 0.045), [0, 1.38, 0.21]);
  add(group, box(0.26, 0.54, 0.05, trim, 0.02), [0, 1.38, 0.27]);
  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 14), neon),
      [side * 0.12, 1.38, 0.3],
    );
  }

  if (idle.chest) {
    for (const side of [-1, 1] as const) {
      add(
        idle.chest,
        box(0.026, 0.24, 0.012, neon, 0.006),
        [side * 0.17, 0.1, -0.195],
      );
    }
  }
}

/** Titan: fortress pauldrons, curved horns, beveled chest plates, twin plasma thrusters. */
function decorateTitan(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.titan;
  const armour = metal(palette.shell, 0.3, 0.8);
  const trim = metal(palette.trim, 0.24, 0.92);
  const jet = glow(palette.glow, palette.glowEmissive, 1.8);

  for (const side of [-1, 1] as const) {
    add(
      group,
      new THREE.Mesh(
        new THREE.SphereGeometry(0.31, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.6),
        armour,
      ),
      [side * 0.65, 2.32, 0],
      [0, 0, -side * 0.18],
      [1.2, 0.84, 1.24],
    );
    add(
      group,
      new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.016, 10, 28), trim),
      [side * 0.66, 2.24, 0],
      [Math.PI / 2, side * 0.18, 0],
    );
    add(
      group,
      new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 10), trim),
      [side * 0.85, 2.44, 0],
      [0, 0, -side * (Math.PI / 2)],
    );
    // Heavy dorsal thrusters with glowing rings
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.42, 18), armour),
      [side * 0.28, 1.66, -0.32],
      [Math.PI / 2, 0, 0],
    );
    add(
      group,
      new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 10, 22), trim),
      [side * 0.28, 1.66, -0.52],
    );
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 18), jet),
      [side * 0.28, 1.66, -0.53],
      [Math.PI / 2, 0, 0],
    );
  }

  if (idle.head) {
    for (const side of [-1, 1] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.28, 12), trim),
        [side * 0.16, 0.29, 0.02],
        [0, 0, -side * 0.45],
      );
    }
    add(idle.head, box(0.032, 0.13, 0.22, trim, 0.008), [0, 0.34, 0.02]);
  }

  if (idle.torso) {
    add(idle.torso, box(0.52, 0.085, 0.13, armour, 0.03), [0, 0.74, 0.34]);
    add(idle.torso, box(0.52, 0.095, 0.13, armour, 0.03), [0, 0.35, 0.3]);
    for (const side of [-1, 1] as const) {
      add(idle.torso, box(0.125, 0.31, 0.13, armour, 0.03), [
        side * 0.29,
        0.54,
        0.33,
      ]);
      add(idle.torso, box(0.02, 0.16, 0.02, jet, 0.005), [
        side * 0.34,
        0.54,
        0.39,
      ]);
    }
  }
}

/** Oracle: multi-ring astrolabe halo, floating crystal shards, crown crest, translucent robe panels. */
function decorateOracle(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.oracle;
  const halo = glow(palette.glow, palette.glowEmissive, 1.55);
  const trim = metal(palette.trim, 0.24, 0.88);
  const robe = new THREE.MeshPhysicalMaterial({
    color: palette.shellAccent,
    roughness: 0.52,
    metalness: 0.14,
    transparent: true,
    opacity: 0.74,
    side: THREE.DoubleSide,
    sheen: 0.45,
    sheenColor: new THREE.Color(palette.trim),
  });

  if (idle.head) {
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.016, 10, 48), halo),
      [0, 0.48, 0],
      [Math.PI / 2, 0, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.01, 8, 36), trim),
      [0, 0.41, 0],
      [Math.PI / 2 + 0.32, 0.22, 0],
    );
    add(
      idle.head,
      new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.008, 8, 32), halo),
      [0, 0.38, 0],
      [Math.PI / 2 - 0.28, -0.24, 0],
    );
    add(idle.head, box(0.032, 0.2, 0.16, trim, 0.008), [0, 0.33, 0.02]);
    for (const [x, y, z] of [
      [0.42, 0.3, 0.1],
      [-0.4, 0.22, 0.1],
      [0.06, 0.14, 0.42],
      [-0.08, 0.34, -0.34],
    ] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.OctahedronGeometry(0.044), halo),
        [x, y, z],
      );
    }
  }

  add(
    group,
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.5, 0.12, 32, 1, true),
      robe,
    ),
    [0, 1.3, 0],
  );
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    add(
      group,
      box(0.13, 0.92, 0.024, robe, 0.008),
      [Math.sin(angle) * 0.39, 0.56, Math.cos(angle) * 0.32],
      [0, angle, 0],
    );
  }
}

/** Scout: triple antenna array, swept stealth winglets with glowing edges, dual optical pods. */
function decorateScout(group: THREE.Group, idle: RigIdle) {
  const palette = ROBOT_AVATAR_PALETTES.scout;
  const carbon = metal(palette.carbon, 0.4, 0.48);
  const trim = metal(palette.trim, 0.24, 0.88);
  const neon = glow(palette.glow, palette.glowEmissive, 1.7);

  if (idle.head) {
    for (const [x, tilt, height] of [
      [0, 0, 0.34],
      [0.11, 0.28, 0.3],
      [-0.11, -0.28, 0.3],
    ] as const) {
      add(
        idle.head,
        new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.013, 0.22, 8), trim),
        [x, height, 0.02],
        [0, 0, tilt],
      );
      add(
        idle.head,
        new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), neon),
        [x + Math.sin(tilt) * 0.11, height + 0.11, 0.02],
      );
    }
    add(idle.head, box(0.32, 0.082, 0.052, carbon, 0.02), [0, 0.03, 0.19]);
    add(idle.head, box(0.26, 0.03, 0.02, neon, 0.008), [0, 0.03, 0.224]);
  }

  for (const side of [-1, 1] as const) {
    // Swept aerodynamic stealth winglets
    add(
      group,
      box(0.38, 0.028, 0.14, carbon, 0.01),
      [side * 0.52, 1.92, -0.2],
      [0.14, -side * 0.24, side * 0.28],
    );
    add(
      group,
      box(0.3, 0.012, 0.022, neon, 0.004),
      [side * 0.55, 1.94, -0.14],
      [0.14, -side * 0.24, side * 0.28],
    );
    // Shoulder rangefinder pod
    add(
      group,
      new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 18), trim),
      [side * 0.72, 2.3, 0],
      [0, 0, Math.PI / 2],
    );
    add(
      group,
      new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 8, 18), neon),
      [side * 0.72, 2.3, 0.065],
    );
  }
  add(group, box(0.3, 0.28, 0.13, carbon, 0.032), [0, 2.0, -0.27]);
}

export function decorateHumanAvatar(
  group: THREE.Group,
  style: HumanAvatarStyle,
): void {
  const idle = group.userData.idle as RigIdle | undefined;
  if (!idle?.head || !idle.torso) return;
  if (style === "classic") decorateClassic(group, idle);
  else if (style === "knight") decorateKnight(group, idle);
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
