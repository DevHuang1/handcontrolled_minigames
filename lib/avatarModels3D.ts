import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  HUMAN_AVATAR_PALETTES,
  ROBOT_AVATAR_PALETTES,
  type HumanAvatarStyle,
  type RobotAvatarStyle,
} from "./avatarStyles";
import {
  decorateHumanAvatar,
  decorateRobotAvatar,
} from "./avatarCharacters3D";

/**
 * Cached procedural CanvasTextures (browser-only; safely returns null in Node/SSR/Vitest).
 */
type ProceduralTextureCache = {
  brushedMetal: THREE.CanvasTexture | null;
  carbonWeave: THREE.CanvasTexture | null;
  carbonBump: THREE.CanvasTexture | null;
  woolTwill: THREE.CanvasTexture | null;
  hairStrands: THREE.CanvasTexture | null;
};

let textureCache: ProceduralTextureCache | null = null;

function createCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX: number,
  repeatY: number,
  isColor = false,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function getProceduralTextures(): ProceduralTextureCache {
  if (textureCache) return textureCache;

  // 1. Fine directional brushed titanium/ceramic micro-grain
  const brushedMetal = createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 2) {
        const v = 114 + ((y * 37) % 28);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(0, y, s, 1);
      }
      for (let i = 0; i < 420; i++) {
        const x = (i * 73) % s;
        const y = (i * 41) % s;
        const w = 18 + (i % 44);
        const v = i % 2 === 0 ? 152 : 104;
        ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
        ctx.fillRect(x, y, w, 1);
      }
    },
    3,
    3,
  );

  // 2. Aerospace 2x2 diagonal twill carbon-fiber weave (color + bump)
  const carbonWeave = createCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#101824";
      ctx.fillRect(0, 0, s, s);
      const cell = 8;
      for (let y = 0; y < s; y += cell) {
        for (let x = 0; x < s; x += cell) {
          const diag = ((x / cell) + (y / cell)) % 4;
          const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
          if (diag < 2) {
            grad.addColorStop(0, "#1c283a");
            grad.addColorStop(0.5, "#2b3b52");
            grad.addColorStop(1, "#121a27");
          } else {
            grad.addColorStop(0, "#0d1420");
            grad.addColorStop(0.5, "#192434");
            grad.addColorStop(1, "#0b1019");
          }
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, cell - 0.5, cell - 0.5);
        }
      }
    },
    6,
    6,
    true,
  );

  const carbonBump = createCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#606060";
      ctx.fillRect(0, 0, s, s);
      const cell = 8;
      for (let y = 0; y < s; y += cell) {
        for (let x = 0; x < s; x += cell) {
          const diag = ((x / cell) + (y / cell)) % 4;
          ctx.fillStyle = diag < 2 ? "#c4c4c4" : "#808080";
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
      }
    },
    6,
    6,
  );

  // 3. Tailored wool blazer fine diagonal twill weave
  const woolTwill = createCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#7c7c7c";
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = "rgba(175,175,175,0.45)";
      ctx.lineWidth = 1.5;
      for (let i = -s; i < s * 2; i += 4) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s, s);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(70,70,70,0.35)";
      ctx.lineWidth = 1;
      for (let i = -s; i < s * 2; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i + 2, 0);
        ctx.lineTo(i - s + 2, s);
        ctx.stroke();
      }
    },
    10,
    10,
  );

  // 4. Directional silky hair-strand micro-grooves
  const hairStrands = createCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#787878";
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 2) {
        const v = 90 + ((x * 29) % 76);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, 0, 1.5, s);
      }
    },
    4,
    2,
  );

  textureCache = {
    brushedMetal,
    carbonWeave,
    carbonBump,
    woolTwill,
    hairStrands,
  };
  return textureCache;
}

/**
 * Beveled box helper for crisp machined seams and subtle clothing hardware.
 */
function roundedBox(
  width: number,
  height: number,
  depth: number,
  radius = 0.04,
  segments = 3,
): RoundedBoxGeometry {
  const r = Math.max(
    0.001,
    Math.min(radius, Math.min(width, height, depth) / 2 - 0.001),
  );
  return new RoundedBoxGeometry(width, height, depth, segments, r);
}

/**
 * Generates a C2-smooth LatheGeometry by interpolating control points `[radius, y]`
 * through a SplineCurve. Points should run from bottom (low y) to top (high y).
 * Exported for reuse by the other arenas' lathe-turned props (pieces, mallets).
 */
export function smoothLathe(
  controlPoints: [number, number][],
  radialSegments = 40,
  curveSamples = 36,
): THREE.LatheGeometry {
  const spline = new THREE.SplineCurve(
    controlPoints.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)),
  );
  const pts = spline.getPoints(curveSamples).map((p) => {
    p.x = Math.max(0, p.x);
    return p;
  });
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a smooth spline-based LatheGeometry and applies an anatomical/sculpted
 * 3D cross-section deformation before recomputing smooth vertex normals.
 */
function sculptedLathe(
  controlPoints: [number, number][],
  deform: (
    x: number,
    y: number,
    z: number,
    angle: number,
    t: number,
  ) => [number, number, number],
  radialSegments = 44,
  curveSamples = 40,
): THREE.LatheGeometry {
  const geo = smoothLathe(controlPoints, radialSegments, curveSamples);
  const pos = geo.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(1e-5, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y - minY) / spanY, 0, 1);
    const angle = Math.atan2(x, z);
    const [nx, ny, nz] = deform(x, y, z, angle, t);
    pos.setXYZ(i, nx, ny, nz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sweeps a variable-radius smooth circular/elliptical cross-section along a 3D
 * CatmullRomCurve3 with clean capped ends and outward-facing normals.
 * Ideal for anatomical limbs, curved hydraulic cables, sculpted hair strands,
 * and ergonomic armor fairings.
 */
function sculptedTube(
  points: [number, number, number][],
  radiusFn: (t: number) => number,
  tubularSegments = 24,
  radialSegments = 14,
  options?: {
    scaleX?: number;
    scaleY?: number;
    capEnds?: boolean;
  },
): THREE.BufferGeometry {
  const scaleX = options?.scaleX ?? 1;
  const scaleY = options?.scaleY ?? 1;
  const capEnds = options?.capEnds ?? true;

  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const frames = curve.computeFrenetFrames(tubularSegments, false);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = Math.max(0.001, radiusFn(t));

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const cos = Math.cos(theta) * scaleX;
      const sin = Math.sin(theta) * scaleY;
      v.set(
        p.x + r * (cos * N.x + sin * B.x),
        p.y + r * (cos * N.y + sin * B.y),
        p.z + r * (cos * N.z + sin * B.z),
      );
      positions.push(v.x, v.y, v.z);
      uvs.push(u, t);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Outward-facing winding: (d - a) x (b - a) points along +dir
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  if (capEnds) {
    const startCenter = curve.getPointAt(0);
    const startIdx = positions.length / 3;
    positions.push(startCenter.x, startCenter.y, startCenter.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(startIdx, j, j + 1);
    }

    const endCenter = curve.getPointAt(1);
    const endIdx = positions.length / 3;
    positions.push(endCenter.x, endCenter.y, endCenter.z);
    uvs.push(0.5, 1);
    const lastRing = tubularSegments * stride;
    for (let j = 0; j < radialSegments; j++) {
      indices.push(endIdx, lastRing + j + 1, lastRing + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export type ArticulatedHand = {
  group: THREE.Group;
  setGrip: (amount: number) => void;
};

/**
 * Anatomically/mechanically contoured 5-finger articulated hand with
 * proportional finger lengths, dual-phalanx curl, sculpted metacarpal palm,
 * subtle fingernails/tactile pads, and an opposable thumb.
 */
export function createArticulatedHand(
  skinMaterial: THREE.MeshStandardMaterial,
  accentMaterial: THREE.MeshStandardMaterial,
  isRobot: boolean,
): ArticulatedHand {
  const group = new THREE.Group();

  const nailMat = !isRobot
    ? new THREE.MeshPhysicalMaterial({
        color: 0xf4d4c2,
        roughness: 0.24,
        metalness: 0.0,
        clearcoat: 0.65,
        clearcoatRoughness: 0.18,
      })
    : null;

  const gripPadMat = isRobot
    ? new THREE.MeshStandardMaterial({
        color: 0x0e1726,
        roughness: 0.72,
        metalness: 0.3,
      })
    : null;

  // Contoured metacarpal palm: tapered at the wrist, wider across the knuckles,
  // slightly cupped underneath.
  const palmGeo = sculptedLathe(
    [
      [0.0, -0.14],
      [0.088, -0.12],
      [0.125, -0.05],
      [0.15, 0.03],
      [0.146, 0.1],
      [0.11, 0.14],
      [0.0, 0.155],
    ],
    (x, y, z, _angle, t) => {
      // Flatten palm top-to-bottom (Z becomes hand thickness after rotation)
      const cup = Math.sin(t * Math.PI) * 0.015;
      return [x * 0.96, y, z * 0.44 + cup];
    },
    24,
    20,
  );
  palmGeo.rotateX(Math.PI / 2);
  const palm = new THREE.Mesh(palmGeo, skinMaterial);
  group.add(palm);

  // Dorsal detailing on robotic hands (layered armor plate + recessed seam bar)
  if (isRobot) {
    const dorsalPlate = new THREE.Mesh(
      roundedBox(0.18, 0.036, 0.16, 0.014, 2),
      accentMaterial,
    );
    dorsalPlate.position.set(0, 0.048, -0.01);
    const dorsalSpine = new THREE.Mesh(
      roundedBox(0.042, 0.016, 0.12, 0.005, 2),
      gripPadMat!,
    );
    dorsalSpine.position.set(0, 0.068, -0.015);
    group.add(dorsalPlate, dorsalSpine);
  }

  // Four proportional fingers: index, middle, ring, pinky
  const fingerSpecs = [
    { x: -0.095, z: -0.125, len: 0.92, r: 0.025, splay: -0.07 },
    { x: -0.032, z: -0.135, len: 1.04, r: 0.026, splay: -0.02 },
    { x: 0.032, z: -0.13, len: 0.97, r: 0.025, splay: 0.03 },
    { x: 0.092, z: -0.115, len: 0.78, r: 0.022, splay: 0.08 },
  ];

  const fingerJoints: { base: THREE.Object3D; mid: THREE.Object3D; splay: number }[] = [];

  for (const spec of fingerSpecs) {
    const base = new THREE.Object3D();
    base.position.set(spec.x, 0.0, spec.z);

    // Knuckle accent (machined joint ring for robot, subtle anatomical knuckle dome for human)
    if (isRobot) {
      const knuckle = new THREE.Mesh(
        new THREE.SphereGeometry(spec.r * 1.12, 10, 8),
        accentMaterial,
      );
      base.add(knuckle);
    } else {
      const knuckle = new THREE.Mesh(
        new THREE.SphereGeometry(spec.r * 0.98, 10, 8),
        accentMaterial,
      );
      knuckle.scale.set(1.05, 0.85, 0.95);
      knuckle.position.set(0, 0.008, 0.004);
      base.add(knuckle);
    }

    const proxLen = 0.092 * spec.len;
    const prox = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.r, proxLen * 0.62, 5, 10),
      skinMaterial,
    );
    prox.rotation.x = Math.PI / 2;
    prox.position.z = -proxLen * 0.5;
    base.add(prox);

    const mid = new THREE.Object3D();
    mid.position.set(0, 0, -proxLen);

    if (isRobot) {
      const midJoint = new THREE.Mesh(
        new THREE.CylinderGeometry(spec.r * 0.92, spec.r * 0.92, spec.r * 1.9, 10),
        accentMaterial,
      );
      midJoint.rotation.z = Math.PI / 2;
      mid.add(midJoint);
    }

    const distLen = 0.082 * spec.len;
    const dist = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.r * 0.86, distLen * 0.58, 5, 10),
      skinMaterial,
    );
    dist.rotation.x = Math.PI / 2;
    dist.position.z = -distLen * 0.5;
    mid.add(dist);

    if (isRobot && gripPadMat) {
      // Tactile carbon fingertip pad on palmar side
      const tipPad = new THREE.Mesh(
        new THREE.SphereGeometry(spec.r * 0.78, 10, 8),
        gripPadMat,
      );
      tipPad.scale.set(0.9, 0.52, 1.35);
      tipPad.position.set(0, -spec.r * 0.45, -distLen * 0.72);
      mid.add(tipPad);
    } else if (nailMat) {
      // Subtle curved fingernail on dorsal tip
      const nail = new THREE.Mesh(
        new THREE.SphereGeometry(spec.r * 0.72, 10, 8),
        nailMat,
      );
      nail.scale.set(0.86, 0.28, 1.25);
      nail.position.set(0, spec.r * 0.68, -distLen * 0.74);
      mid.add(nail);
    }

    base.add(mid);
    fingerJoints.push({ base, mid, splay: spec.splay });
    group.add(base);
  }

  // Opposable 2-segment thumb positioned on the anatomically inner side of the palm:
  // - Human right hand (faces -Z, yaw 0, shoulder at +X): inner side is -X (thumbSide = -1)
  // - Robot active hand (faces +Z, rotated by yaw = PI, shoulder at +X): local +X maps to world -X (thumbSide = 1)
  const thumbSide = isRobot ? 1 : -1;
  const thumb = new THREE.Object3D();
  thumb.position.set(thumbSide * 0.125, -0.01, -0.015);
  const thumbProx = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.03, 0.075, 5, 10),
    skinMaterial,
  );
  thumbProx.rotation.set(Math.PI / 2.2, 0, thumbSide * 0.42);
  thumbProx.position.set(thumbSide * 0.032, -0.01, -0.045);

  const thumbTip = new THREE.Object3D();
  thumbTip.position.set(thumbSide * 0.062, -0.018, -0.088);
  const thumbDist = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.026, 0.062, 5, 10),
    skinMaterial,
  );
  thumbDist.rotation.set(Math.PI / 2.1, 0, thumbSide * 0.2);
  thumbDist.position.set(thumbSide * 0.01, -0.006, -0.035);
  thumbTip.add(thumbDist);

  if (isRobot && gripPadMat) {
    const thumbPad = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 10, 8),
      gripPadMat,
    );
    thumbPad.scale.set(0.75, 0.65, 1.25);
    thumbPad.position.set(thumbSide * 0.004, -0.014, -0.055);
    thumbTip.add(thumbPad);
  } else if (nailMat) {
    const thumbNail = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 10, 8),
      nailMat,
    );
    thumbNail.scale.set(0.85, 0.3, 1.2);
    thumbNail.position.set(thumbSide * 0.022, 0.011, -0.055);
    thumbTip.add(thumbNail);
  }

  thumb.add(thumbProx, thumbTip);
  group.add(thumb);

  // Fingers extend along -Z with palm facing -Y; negative X rotation curls fingers DOWN into the palm.
  const setGrip = (amount: number) => {
    const grip = THREE.MathUtils.clamp(amount, 0, 1);
    for (const joint of fingerJoints) {
      joint.base.rotation.x = -(0.1 + grip * 0.72);
      joint.mid.rotation.x = -(0.14 + grip * 0.85);
      joint.base.rotation.y = joint.splay * (1 - grip * 0.75);
    }
    thumb.rotation.x = -grip * 0.36;
    thumb.rotation.y = -thumbSide * (0.12 + grip * 0.42);
    thumbTip.rotation.y = -thumbSide * grip * 0.32;
  };

  setGrip(0.08);
  group.userData = { palm, fingerJoints, thumb, setGrip };
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return { group, setGrip };
}

/**
 * Next-generation humanoid chess AI android (facing +Z toward the board).
 * Features automotive-grade brushed ceramic/titanium multi-panel armor,
 * woven carbon-fiber articulated endoskeleton, sculpted V-taper torso with
 * layered pectoral plates, dorsal spine assembly, vertical neural core,
 * aerodynamic humanoid cranium with wrap-around obsidian visor & optic rings,
 * and properly proportioned articulated limbs.
 */
export function createRobot(
  style: RobotAvatarStyle = "sentio",
): THREE.Group {
  const group = new THREE.Group();
  const textures = getProceduralTextures();
  const palette = ROBOT_AVATAR_PALETTES[style];

  // Physically based industrial robotics material suite with procedural micro-detail
  const shellMat = new THREE.MeshPhysicalMaterial({
    color: palette.shell,
    roughness: 0.21,
    metalness: 0.58,
    clearcoat: 0.78,
    clearcoatRoughness: 0.12,
    reflectivity: 0.8,
    ...(textures.brushedMetal ? { bumpMap: textures.brushedMetal, bumpScale: 0.004 } : {}),
  });
  const shellAccentMat = new THREE.MeshPhysicalMaterial({
    color: palette.shellAccent,
    roughness: 0.25,
    metalness: 0.64,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
    ...(textures.brushedMetal ? { bumpMap: textures.brushedMetal, bumpScale: 0.005 } : {}),
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: palette.trim,
    roughness: 0.16,
    metalness: 0.9,
    clearcoat: 0.5,
    clearcoatRoughness: 0.12,
    ...(textures.brushedMetal ? { bumpMap: textures.brushedMetal, bumpScale: 0.003 } : {}),
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: palette.carbon,
    ...(textures.carbonWeave ? { map: textures.carbonWeave } : {}),
    ...(textures.carbonBump ? { bumpMap: textures.carbonBump, bumpScale: 0.007 } : {}),
    roughness: 0.34,
    metalness: 0.44,
    clearcoat: 0.28,
    clearcoatRoughness: 0.24,
  });
  const darkJointMat = new THREE.MeshStandardMaterial({
    color: palette.joint,
    roughness: 0.42,
    metalness: 0.56,
  });
  const visorGlassMat = new THREE.MeshPhysicalMaterial({
    color: palette.visorGlass,
    roughness: 0.05,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.96,
  });
  const handMat = new THREE.MeshStandardMaterial({
    color: palette.hand,
    emissive: palette.handEmissive,
    emissiveIntensity: 0.2,
    roughness: 0.22,
    metalness: 0.76,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: palette.glow,
    emissive: palette.glowEmissive,
    emissiveIntensity: 1.38,
    roughness: 0.14,
    metalness: 0.2,
  });
  const softGlowMat = new THREE.MeshStandardMaterial({
    color: palette.softGlow,
    emissive: palette.softGlowEmissive,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.2,
  });
  const visorGlowMat = new THREE.MeshStandardMaterial({
    color: palette.visorGlow,
    emissive: palette.visorGlowEmissive,
    emissiveIntensity: 1.3,
    roughness: 0.12,
    metalness: 0.15,
  });

  // --- 1. Sculpted low-profile docking plinth (y = 0 .. 0.28) ---
  const basePlinth = new THREE.Mesh(
    smoothLathe(
      [
        [0.0, 0.0],
        [1.06, 0.0],
        [1.04, 0.06],
        [0.97, 0.16],
        [0.9, 0.24],
        [0.84, 0.28],
        [0.0, 0.28],
      ],
      48,
      28,
    ),
    darkJointMat,
  );
  const baseTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.93, 0.022, 12, 48),
    trimMat,
  );
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 0.22;
  const baseGlowRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.018, 12, 48),
    glowMat,
  );
  baseGlowRing.rotation.x = Math.PI / 2;
  baseGlowRing.position.y = 0.275;
  const baseInnerPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.8, 0.022, 40),
    carbonMat,
  );
  baseInnerPlate.position.y = 0.285;
  const baseInnerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.01, 10, 40),
    trimMat,
  );
  baseInnerRing.rotation.x = Math.PI / 2;
  baseInnerRing.position.y = 0.296;

  // Four radial beveled docking clamps around the plinth rim
  const plinthClamps: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const clampGroup = new THREE.Group();
    clampGroup.rotation.y = angle;
    const clamp = new THREE.Mesh(
      roundedBox(0.16, 0.08, 0.14, 0.018, 2),
      shellAccentMat,
    );
    clamp.position.set(0, 0.18, 0.94);
    clamp.rotation.x = -0.35;
    const pip = new THREE.Mesh(
      roundedBox(0.055, 0.014, 0.02, 0.004, 2),
      softGlowMat,
    );
    pip.position.set(0, 0.215, 0.965);
    clampGroup.add(clamp, pip);
    plinthClamps.push(clampGroup);
  }

  // --- 2. Properly ordered articulated humanoid legs (y = 0.29 .. 1.34) ---
  const footProfile = new THREE.Shape();
  footProfile.moveTo(-0.1, -0.2);
  footProfile.quadraticCurveTo(-0.12, 0.04, -0.105, 0.2);
  footProfile.quadraticCurveTo(0.0, 0.28, 0.105, 0.2);
  footProfile.quadraticCurveTo(0.12, 0.04, 0.1, -0.2);
  footProfile.quadraticCurveTo(0.0, -0.24, -0.1, -0.2);
  const footGeo = new THREE.ExtrudeGeometry(footProfile, {
    depth: 0.085,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 3,
  });
  footGeo.rotateX(Math.PI / 2);

  const legMeshes: THREE.Object3D[] = [];
  for (const side of [-1, 1] as const) {
    const sx = side * 0.235;

    // Sculpted android boot resting cleanly on plinth (y ≈ 0.29)
    const foot = new THREE.Mesh(footGeo, carbonMat);
    foot.position.set(sx, 0.39, 0.08);
    foot.rotation.y = side * 0.08;
    const footArmor = new THREE.Mesh(
      sculptedTube(
        [
          [sx, 0.43, 0.0],
          [sx, 0.39, 0.12],
          [sx, 0.34, 0.24],
        ],
        (t) => THREE.MathUtils.lerp(0.085, 0.06, t),
        14,
        14,
        { scaleX: 1.15, scaleY: 0.62 },
      ),
      shellMat,
    );
    const ankleJoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.072, 16, 12),
      trimMat,
    );
    ankleJoint.position.set(sx, 0.44, 0.02);
    // Lateral ankle hydraulic piston
    const anklePiston = new THREE.Mesh(
      sculptedTube(
        [
          [sx + side * 0.075, 0.38, 0.06],
          [sx + side * 0.085, 0.56, 0.03],
        ],
        () => 0.016,
        10,
        8,
      ),
      trimMat,
    );

    // Lower shin (ankle -> knee) with tapered aerodynamic calf contour
    const shin = new THREE.Mesh(
      sculptedTube(
        [
          [sx, 0.45, 0.02],
          [sx, 0.66, -0.01],
          [sx * 1.02, 0.87, 0.04],
        ],
        (t) => 0.072 + Math.sin(t * Math.PI) * 0.045 + t * 0.024,
        18,
        16,
        { scaleX: 0.92, scaleY: 1.12 },
      ),
      shellMat,
    );
    // Front tibial armor crest ridge
    const shinCrest = new THREE.Mesh(
      sculptedTube(
        [
          [sx, 0.48, 0.095],
          [sx, 0.66, 0.11],
          [sx * 1.02, 0.84, 0.135],
        ],
        (t) => 0.016 + Math.sin(t * Math.PI) * 0.01,
        12,
        8,
        { scaleX: 0.7, scaleY: 1.0 },
      ),
      shellAccentMat,
    );
    // Rear hydraulic damper strut on calf
    const calfStrut = new THREE.Mesh(
      sculptedTube(
        [
          [sx, 0.46, -0.05],
          [sx, 0.68, -0.09],
          [sx, 0.85, -0.03],
        ],
        () => 0.022,
        12,
        10,
      ),
      trimMat,
    );

    // Articulated knee hinge + curved ceramic patella guard
    const kneeCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.086, 0.086, 0.145, 20),
      carbonMat,
    );
    kneeCore.rotation.z = Math.PI / 2;
    kneeCore.position.set(sx * 1.02, 0.89, 0.05);
    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
      shellMat,
    );
    kneeCap.rotation.x = Math.PI / 2;
    kneeCap.scale.set(0.88, 1.0, 1.15);
    kneeCap.position.set(sx * 1.02, 0.9, 0.065);
    const kneeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.078, 0.012, 10, 22),
      trimMat,
    );
    kneeRing.rotation.y = Math.PI / 2;
    kneeRing.position.set(sx + side * 0.074, 0.89, 0.05);
    const kneePip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.016, 12),
      softGlowMat,
    );
    kneePip.rotation.z = Math.PI / 2;
    kneePip.position.set(sx + side * 0.082, 0.89, 0.05);

    // Upper thigh (knee -> hip socket)
    const thigh = new THREE.Mesh(
      sculptedTube(
        [
          [sx * 1.02, 0.91, 0.05],
          [sx * 1.02, 1.1, 0.03],
          [sx * 0.96, 1.29, 0.0],
        ],
        (t) => 0.095 + Math.sin(t * Math.PI * 0.85) * 0.048,
        18,
        16,
        { scaleX: 0.94, scaleY: 1.12 },
      ),
      shellMat,
    );
    // Lateral thigh armor seam plate
    const thighSidePlate = new THREE.Mesh(
      sculptedTube(
        [
          [sx + side * 0.085, 0.97, 0.04],
          [sx + side * 0.115, 1.12, 0.02],
          [sx + side * 0.095, 1.24, 0.0],
        ],
        (t) => 0.022 + Math.sin(t * Math.PI) * 0.012,
        12,
        10,
        { scaleX: 0.55, scaleY: 1.3 },
      ),
      shellAccentMat,
    );
    const hipBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.098, 16, 12),
      carbonMat,
    );
    hipBall.position.set(sx * 0.94, 1.3, 0.0);

    legMeshes.push(
      foot,
      footArmor,
      ankleJoint,
      anklePiston,
      shin,
      shinCrest,
      calfStrut,
      kneeCore,
      kneeCap,
      kneeRing,
      kneePip,
      thigh,
      thighSidePlate,
      hipBall,
    );
  }

  // Sculpted armored pelvis & hip yoke
  const pelvis = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, 1.18],
        [0.16, 1.2],
        [0.34, 1.28],
        [0.39, 1.37],
        [0.33, 1.44],
        [0.0, 1.46],
      ],
      (x, y, z) => [x * 1.08, y, z * 0.72],
      32,
      24,
    ),
    carbonMat,
  );
  const pelvisFrontArmor = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, 1.21],
        [0.18, 1.24],
        [0.36, 1.35],
        [0.34, 1.42],
        [0.0, 1.43],
      ],
      (x, y, z) => [x * 1.02, y, z * 0.78 + (z > 0 ? 0.03 : 0)],
      28,
      18,
    ),
    shellMat,
  );

  // --- 3. Sculpted V-Taper Humanoid Torso Group (pivots at waist y = 1.45) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.45, 0);

  // Articulated dark carbon waist/abdomen spine (local y = -0.02 .. +0.36)
  const waistCore = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.04],
        [0.29, 0.0],
        [0.27, 0.14],
        [0.32, 0.28],
        [0.42, 0.44],
        [0.45, 0.74],
        [0.24, 0.92],
        [0.0, 0.94],
      ],
      (x, y, z) => [x * 1.12, y, z * 0.76],
      36,
      30,
    ),
    carbonMat,
  );
  torsoGroup.add(waistCore);

  // Sculpted abdominal carbon ribs & lateral hydraulic actuators
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(0.27 + i * 0.018, 0.018, 10, 32),
      trimMat,
    );
    rib.rotation.x = Math.PI / 2;
    rib.scale.set(1.06, 0.74, 1);
    rib.position.set(0, 0.07 + i * 0.085, 0.01);
    torsoGroup.add(rib);
  }
  for (const side of [-1, 1] as const) {
    const waistPiston = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.29, -0.01, 0.02],
          [side * 0.34, 0.18, 0.04],
          [side * 0.41, 0.38, 0.02],
        ],
        () => 0.026,
        14,
        12,
      ),
      trimMat,
    );
    torsoGroup.add(waistPiston);
  }

  // Broad, smooth sculpted pearl-ceramic upper chest carapace (V-taper)
  const chestCarapace = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, 0.28],
        [0.32, 0.32],
        [0.43, 0.46],
        [0.52, 0.64],
        [0.54, 0.79],
        [0.42, 0.89],
        [0.21, 0.93],
        [0.0, 0.94],
      ],
      (x, y, z, _angle, t) => {
        const chestCurve = z > 0 ? Math.sin(t * Math.PI) * 0.075 : 0;
        const backSculpt = z < 0 ? Math.sin(t * Math.PI) * 0.035 : 0;
        return [x * 1.1, y, z * 0.72 + chestCurve - backSculpt];
      },
      44,
      36,
    ),
    shellMat,
  );
  torsoGroup.add(chestCarapace);

  // Layered pectoral armor plates & clavicle status strips framing the neural core
  for (const side of [-1, 1] as const) {
    const pecPlate = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.17, 0.68, 0.36],
          [side * 0.35, 0.64, 0.31],
          [side * 0.48, 0.56, 0.17],
        ],
        (t) => 0.048 + Math.sin(t * Math.PI) * 0.022,
        16,
        12,
        { scaleX: 0.72, scaleY: 1.45 },
      ),
      shellAccentMat,
    );
    const chestSeam = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.17, 0.44, 0.36],
          [side * 0.32, 0.42, 0.3],
          [side * 0.42, 0.48, 0.18],
        ],
        () => 0.011,
        12,
        8,
      ),
      darkJointMat,
    );
    const chestLightBar = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.19, 0.79, 0.27],
          [side * 0.33, 0.77, 0.22],
        ],
        () => 0.0085,
        10,
        8,
      ),
      softGlowMat,
    );
    torsoGroup.add(pecPlate, chestSeam, chestLightBar);

    // Swept clavicle collar fairings framing the neck
    const clavicle = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.14, 0.9, 0.18],
          [side * 0.36, 0.88, 0.12],
          [side * 0.57, 0.83, 0.02],
        ],
        (t) => 0.042 + Math.sin(t * Math.PI) * 0.02,
        16,
        14,
      ),
      trimMat,
    );
    torsoGroup.add(clavicle);

    // Scapular rear cooling vents (-Z back)
    const backVent = new THREE.Mesh(
      roundedBox(0.14, 0.18, 0.045, 0.012, 2),
      carbonMat,
    );
    backVent.position.set(side * 0.24, 0.66, -0.355);
    backVent.rotation.y = -side * 0.26;
    backVent.rotation.x = 0.12;
    torsoGroup.add(backVent);
  }

  // Articulated dorsal titanium spine vertebrae (-Z back, crisp from 360° orbit)
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const y = 0.22 + t * 0.62;
    const z = -0.27 - Math.sin(t * Math.PI) * 0.12;
    const vertebra = new THREE.Mesh(
      roundedBox(0.11 - t * 0.02, 0.062, 0.055, 0.014, 2),
      trimMat,
    );
    vertebra.position.set(0, y, z);
    vertebra.rotation.x = -0.18 + t * 0.24;
    torsoGroup.add(vertebra);
  }
  const dorsalSpineGlow = new THREE.Mesh(
    sculptedTube(
      [
        [0, 0.26, -0.3],
        [0, 0.54, -0.41],
        [0, 0.82, -0.31],
      ],
      () => 0.011,
      14,
      8,
    ),
    softGlowMat,
  );
  torsoGroup.add(dorsalSpineGlow);

  // Vertical recessed Neural Reactor Core (facing +Z toward the human player!)
  // Positioned at world (0, 1.98, 0.44) -> local (0, 0.53, 0.43)
  const coreHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.168, 0.19, 0.062, 32),
    darkJointMat,
  );
  coreHousing.rotation.x = Math.PI / 2;
  coreHousing.position.set(0, 0.53, 0.415);
  const coreBezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.174, 0.013, 10, 36),
    shellAccentMat,
  );
  coreBezel.position.set(0, 0.53, 0.442);
  const chestCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 28, 20),
    glowMat,
  );
  chestCore.scale.set(1, 1, 0.38);
  chestCore.position.set(0, 0.53, 0.44);
  const chestCoreInnerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.074, 0.008, 10, 28),
    trimMat,
  );
  chestCoreInnerRing.position.set(0, 0.53, 0.474);
  // Vertical torus facing +Z so animate()'s `chestCoreRing.rotation.z += ...` spins it cleanly!
  const chestCoreRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.148, 0.016, 12, 36),
    trimMat,
  );
  chestCoreRing.position.set(0, 0.53, 0.45);
  // Subtle notches on the spinning ring so its rotation is visibly legible
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const notch = new THREE.Mesh(
      roundedBox(0.026, 0.026, 0.026, 0.006, 2),
      glowMat,
    );
    notch.position.set(Math.cos(a) * 0.148, Math.sin(a) * 0.148, 0.008);
    chestCoreRing.add(notch);
  }
  torsoGroup.add(
    coreHousing,
    coreBezel,
    chestCore,
    chestCoreInnerRing,
    chestCoreRing,
  );

  // Articulated neck with twin curved hydraulic tendons
  const neckCol = new THREE.Mesh(
    smoothLathe(
      [
        [0.18, 0.91],
        [0.15, 0.99],
        [0.145, 1.1],
        [0.165, 1.18],
      ],
      28,
      16,
    ),
    carbonMat,
  );
  const neckCollarGlow = new THREE.Mesh(
    new THREE.TorusGeometry(0.185, 0.014, 10, 32),
    glowMat,
  );
  neckCollarGlow.rotation.x = Math.PI / 2;
  neckCollarGlow.position.y = 0.945;
  torsoGroup.add(neckCol, neckCollarGlow);

  for (const side of [-1, 1] as const) {
    const tendon = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.17, 0.93, 0.08],
          [side * 0.135, 1.06, 0.06],
          [side * 0.115, 1.19, 0.02],
        ],
        () => 0.02,
        12,
        10,
      ),
      trimMat,
    );
    torsoGroup.add(tendon);
  }

  // --- 4. Aerodynamic Humanoid Android Head Group (pivots at world y = 2.78) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 2.78, 0.02);

  // Sleek contoured humanoid cranium & tapered jaw
  const cranium = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.22],
        [0.14, -0.2],
        [0.22, -0.11],
        [0.275, 0.02],
        [0.295, 0.15],
        [0.26, 0.27],
        [0.16, 0.35],
        [0.0, 0.38],
      ],
      (x, y, z, _angle, t) => {
        // Taper jaw narrower at bottom, elongate skull slightly front-to-back
        const jawTaper = t < 0.4 ? THREE.MathUtils.lerp(0.76, 1.0, t / 0.4) : 1.0;
        const chinForward = t < 0.35 && z > 0 ? Math.sin((t / 0.35) * Math.PI) * 0.045 : 0;
        const browPull = t > 0.45 && t < 0.72 && z > 0 ? 0.02 : 0;
        return [x * 0.94 * jawTaper, y, z * 1.12 + chinForward + browPull];
      },
      44,
      36,
    ),
    shellMat,
  );
  headGroup.add(cranium);

  // Wrap-around curved obsidian smoked-glass visor hugging the front face
  const visorShell = new THREE.Mesh(
    new THREE.SphereGeometry(
      0.308,
      36,
      24,
      -Math.PI * 0.34,
      Math.PI * 0.68,
      Math.PI * 0.31,
      Math.PI * 0.33,
    ),
    visorGlassMat,
  );
  // Rotate so phi=0 faces +Z
  visorShell.rotation.y = Math.PI / 2;
  visorShell.scale.set(1.06, 0.96, 0.92);
  visorShell.position.set(0, 0.06, 0.042);
  headGroup.add(visorShell);

  // Sculpted curved brow trim arching over the smoked-glass visor
  const browArch = new THREE.Mesh(
    sculptedTube(
      [
        [-0.24, 0.11, 0.15],
        [-0.12, 0.165, 0.285],
        [0.0, 0.175, 0.315],
        [0.12, 0.165, 0.285],
        [0.24, 0.11, 0.15],
      ],
      (t) => 0.022 + Math.sin(t * Math.PI) * 0.01,
      22,
      12,
    ),
    trimMat,
  );
  headGroup.add(browArch);

  // Curved glowing cyan optical visor bar (`visor` ref animated via emissiveIntensity)
  const visor = new THREE.Mesh(
    sculptedTube(
      [
        [-0.195, 0.065, 0.235],
        [-0.095, 0.072, 0.318],
        [0.0, 0.075, 0.34],
        [0.095, 0.072, 0.318],
        [0.195, 0.065, 0.235],
      ],
      (t) => 0.016 + Math.sin(t * Math.PI) * 0.012,
      24,
      12,
    ),
    visorGlowMat,
  );
  headGroup.add(visor);

  // Dual white optic pupils with recessed cyan optical focus reticles
  const opticWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const side of [-1, 1] as const) {
    const optic = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 12, 10),
      opticWhiteMat,
    );
    optic.scale.set(1.3, 0.72, 0.45);
    optic.position.set(side * 0.092, 0.072, 0.336);
    const opticReticle = new THREE.Mesh(
      new THREE.TorusGeometry(0.036, 0.005, 8, 22),
      softGlowMat,
    );
    opticReticle.scale.set(1.18, 0.82, 1);
    opticReticle.position.set(side * 0.092, 0.072, 0.328);
    opticReticle.rotation.y = side * 0.28;
    headGroup.add(optic, opticReticle);
  }

  // Sculpted dark-carbon chin & jaw guard with sleek side cheek contour + acoustic slits
  const jawGuard = new THREE.Mesh(
    sculptedTube(
      [
        [-0.2, -0.06, 0.14],
        [-0.12, -0.165, 0.245],
        [0.0, -0.195, 0.275],
        [0.12, -0.165, 0.245],
        [0.2, -0.06, 0.14],
      ],
      (t) => 0.032 + Math.sin(t * Math.PI) * 0.016,
      20,
      12,
    ),
    carbonMat,
  );
  headGroup.add(jawGuard);

  // Sleek side acoustic ear-pods with brushed chrome rings & micro-LEDs
  for (const side of [-1, 1] as const) {
    const earPod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.092, 0.07, 24),
      carbonMat,
    );
    earPod.rotation.z = Math.PI / 2;
    earPod.position.set(side * 0.275, 0.04, 0.0);
    const earRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.011, 10, 24),
      trimMat,
    );
    earRing.rotation.y = Math.PI / 2;
    earRing.position.set(side * 0.31, 0.04, 0.0);
    const earLed = new THREE.Mesh(
      new THREE.TorusGeometry(0.04, 0.008, 8, 20),
      glowMat,
    );
    earLed.rotation.y = Math.PI / 2;
    earLed.position.set(side * 0.314, 0.04, 0.0);
    // Angled temple telemetry bar connecting visor edge to ear-pod
    const templeTrim = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.225, 0.1, 0.17],
          [side * 0.27, 0.075, 0.09],
          [side * 0.282, 0.055, 0.02],
        ],
        () => 0.012,
        10,
        8,
      ),
      trimMat,
    );
    headGroup.add(earPod, earRing, earLed, templeTrim);
  }

  // Aerodynamic swept dorsal telemetry fin + micro-beacon (`antennaBall`)
  const dorsalFin = new THREE.Mesh(
    sculptedTube(
      [
        [0, 0.33, 0.14],
        [0, 0.41, 0.02],
        [0, 0.43, -0.16],
      ],
      (t) => 0.022 + Math.sin(t * Math.PI) * 0.012,
      14,
      10,
      { scaleX: 0.55, scaleY: 1.35 },
    ),
    trimMat,
  );
  const antennaBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 14, 10),
    glowMat,
  );
  antennaBall.scale.set(0.8, 0.8, 1.5);
  antennaBall.position.set(0, 0.435, -0.17);
  headGroup.add(dorsalFin, antennaBall);

  // --- 5. Sculpted Shoulder Pauldrons & Right Animated Arm ---
  const shoulder = new THREE.Object3D();
  shoulder.position.set(0.64, 2.26, 0.0);

  for (const side of [-1, 1] as const) {
    const sx = side * 0.64;
    const shoulderSocket = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 22, 16),
      carbonMat,
    );
    shoulderSocket.position.set(sx, 2.26, 0.0);

    // Swept aerodynamic ceramic shoulder pauldron curving over the deltoid
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.215, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.58),
      shellMat,
    );
    pauldron.scale.set(0.88, 0.72, 1.15);
    pauldron.rotation.z = -side * 0.42;
    pauldron.position.set(sx + side * 0.03, 2.31, 0.0);

    // Layered outer pauldron rib & recessed intake vent
    const pauldronTrim = new THREE.Mesh(
      sculptedTube(
        [
          [sx + side * 0.02, 2.41, -0.14],
          [sx + side * 0.1, 2.39, 0.0],
          [sx + side * 0.02, 2.41, 0.14],
        ],
        () => 0.014,
        12,
        8,
      ),
      trimMat,
    );
    const pauldronVent = new THREE.Mesh(
      roundedBox(0.04, 0.028, 0.11, 0.008, 2),
      darkJointMat,
    );
    pauldronVent.position.set(sx + side * 0.16, 2.32, 0.0);
    pauldronVent.rotation.z = -side * 0.48;

    const shoulderAccent = new THREE.Mesh(
      new THREE.TorusGeometry(0.055, 0.01, 8, 20),
      glowMat,
    );
    shoulderAccent.position.set(sx + side * 0.02, 2.27, 0.165);
    group.add(shoulderSocket, pauldron, pauldronTrim, pauldronVent, shoulderAccent);
  }

  // Sculpted unit-height mechanical arm (y = -0.5 .. +0.5) stretched cleanly by animate()
  const armGeo = smoothLathe(
    [
      [0.068, -0.5],
      [0.082, -0.42],
      [0.072, -0.12],
      [0.096, -0.02],
      [0.096, 0.04],
      [0.086, 0.14],
      [0.105, 0.36],
      [0.088, 0.5],
    ],
    24,
    24,
  );
  const armMesh = new THREE.Mesh(armGeo, shellMat);
  armMesh.position.copy(shoulder.position);

  const wristCuff = new THREE.Mesh(
    new THREE.TorusGeometry(0.105, 0.02, 10, 24),
    glowMat,
  );
  wristCuff.rotation.x = Math.PI / 2;
  wristCuff.position.z = 0.145;
  const wristSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.104, 0.11, 20),
    carbonMat,
  );
  wristSleeve.rotation.x = Math.PI / 2;
  wristSleeve.position.z = 0.12;
  const wristTrimRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.098, 0.012, 8, 22),
    trimMat,
  );
  wristTrimRing.rotation.x = Math.PI / 2;
  wristTrimRing.position.z = 0.095;

  const articulatedHand = createArticulatedHand(handMat, trimMat, true);
  const hand = articulatedHand.group;
  hand.position.set(0.64, 1.9, 0.6);
  // Robot faces +Z while articulated hand fingers extend along -Z; rotate Y by PI to face forward.
  hand.rotation.y = Math.PI;
  hand.add(wristSleeve, wristTrimRing, wristCuff);

  // --- 6. Poised, Fully Connected Left Robotic Arm ---
  const armLUpper = new THREE.Mesh(
    sculptedTube(
      [
        [-0.64, 2.24, 0.0],
        [-0.71, 2.0, 0.04],
        [-0.75, 1.76, 0.08],
      ],
      (t) => 0.095 - t * 0.018 + Math.sin(t * Math.PI) * 0.018,
      16,
      16,
    ),
    shellMat,
  );
  const elbowL = new THREE.Mesh(
    new THREE.SphereGeometry(0.094, 18, 14),
    carbonMat,
  );
  elbowL.position.set(-0.75, 1.75, 0.08);
  const elbowLRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.013, 10, 22),
    trimMat,
  );
  elbowLRing.rotation.y = Math.PI / 2;
  elbowLRing.position.set(-0.835, 1.75, 0.08);
  const armLFore = new THREE.Mesh(
    sculptedTube(
      [
        [-0.75, 1.74, 0.09],
        [-0.73, 1.54, 0.22],
        [-0.68, 1.38, 0.36],
      ],
      (t) => 0.084 - t * 0.02,
      16,
      16,
    ),
    shellMat,
  );
  const armLGaundletRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.072, 0.011, 8, 20),
    softGlowMat,
  );
  armLGaundletRing.position.set(-0.685, 1.39, 0.35);
  armLGaundletRing.rotation.set(0.62, -0.22, 0);

  const leftHandArticulated = createArticulatedHand(handMat, trimMat, true);
  leftHandArticulated.setGrip(0.35);
  const handL = leftHandArticulated.group;
  handL.scale.set(-0.92, 0.92, 0.92);
  handL.position.set(-0.66, 1.31, 0.45);
  handL.rotation.set(-0.32, Math.PI - 0.25, -0.18);

  group.add(
    basePlinth,
    baseTrim,
    baseGlowRing,
    baseInnerPlate,
    baseInnerRing,
    ...plinthClamps,
    ...legMeshes,
    pelvis,
    pelvisFrontArmor,
    torsoGroup,
    headGroup,
    shoulder,
    armMesh,
    hand,
    armLUpper,
    elbowL,
    elbowLRing,
    armLFore,
    armLGaundletRing,
    handL,
  );

  group.userData = {
    shoulder,
    hand,
    armMesh,
    handMat,
    setGrip: articulatedHand.setGrip,
    idle: {
      torso: torsoGroup,
      head: headGroup,
      chestCore,
      chestCoreRing,
      antennaBall,
      visor,
    },
  };
  decorateRobotAvatar(group, style);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}

/**
 * Realistic, anatomically curved Human player avatar (facing -Z toward the board).
 * Designed to look crisp and natural both from the default over-the-shoulder
 * camera angle (tailored wool blazer seams & nape, layered silky hair,
 * connected resting left arm with cuff buttons) and when orbiting 360° around
 * the front face (eyelid rims, corneal catchlights, tailored lapels, pocket
 * square, and detailed wristwatch).
 */
export function createHuman(
  style: HumanAvatarStyle = "classic",
): THREE.Group {
  const group = new THREE.Group();
  const textures = getProceduralTextures();
  const palette = HUMAN_AVATAR_PALETTES[style];

  // Lifelike physically based materials with procedural fabric/hair micro-detail
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: palette.skin,
    roughness: 0.52,
    metalness: 0.0,
    clearcoat: 0.07,
    clearcoatRoughness: 0.58,
    sheen: 0.22,
    sheenColor: new THREE.Color(palette.skinSheen),
    sheenRoughness: 0.72,
  });
  const skinFaceMat = new THREE.MeshPhysicalMaterial({
    color: palette.skinFace,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.54,
    sheen: 0.24,
    sheenColor: new THREE.Color(palette.skinFaceSheen),
    sheenRoughness: 0.7,
  });
  const skinShadeMat = new THREE.MeshPhysicalMaterial({
    color: palette.skinShade,
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.18,
    sheenColor: new THREE.Color(palette.skinShadeSheen),
    sheenRoughness: 0.75,
  });
  const jacketMat = new THREE.MeshPhysicalMaterial({
    color: palette.jacket,
    roughness: 0.76,
    metalness: 0.02,
    sheen: 0.38,
    sheenColor: new THREE.Color(palette.jacketSheen),
    sheenRoughness: 0.76,
    ...(textures.woolTwill ? { bumpMap: textures.woolTwill, bumpScale: 0.006 } : {}),
  });
  const jacketLapelMat = new THREE.MeshPhysicalMaterial({
    color: palette.jacketLapel,
    roughness: 0.68,
    metalness: 0.03,
    sheen: 0.34,
    sheenColor: new THREE.Color(palette.lapelSheen),
    sheenRoughness: 0.72,
    ...(textures.woolTwill ? { bumpMap: textures.woolTwill, bumpScale: 0.005 } : {}),
  });
  const jacketSeamMat = new THREE.MeshStandardMaterial({
    color: palette.jacketSeam,
    roughness: 0.85,
    metalness: 0.01,
  });
  const innerShirtMat = new THREE.MeshStandardMaterial({
    color: palette.shirt,
    roughness: 0.8,
    metalness: 0.0,
  });
  const pocketSquareMat = new THREE.MeshStandardMaterial({
    color: palette.pocket,
    roughness: 0.68,
    metalness: 0.0,
  });
  const buttonMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e293b,
    roughness: 0.28,
    metalness: 0.15,
    clearcoat: 0.6,
    clearcoatRoughness: 0.22,
  });
  const pantMat = new THREE.MeshPhysicalMaterial({
    color: palette.pants,
    roughness: 0.84,
    metalness: 0.01,
    sheen: 0.18,
    sheenColor: new THREE.Color(palette.pantsSheen),
    sheenRoughness: 0.84,
    ...(textures.woolTwill ? { bumpMap: textures.woolTwill, bumpScale: 0.004 } : {}),
  });
  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: palette.leather,
    roughness: 0.4,
    metalness: 0.06,
    clearcoat: 0.32,
    clearcoatRoughness: 0.32,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: palette.sole,
    roughness: 0.65,
    metalness: 0.02,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.86,
  });
  const watchDialMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.14,
    metalness: 0.2,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
  });
  const hairMat = new THREE.MeshPhysicalMaterial({
    color: palette.hair,
    roughness: 0.62,
    metalness: 0.0,
    sheen: 0.46,
    sheenColor: new THREE.Color(palette.hairSheen),
    sheenRoughness: 0.56,
    ...(textures.hairStrands ? { bumpMap: textures.hairStrands, bumpScale: 0.008 } : {}),
  });
  const hairHighlightMat = new THREE.MeshPhysicalMaterial({
    color: palette.hairHighlight,
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.48,
    sheenColor: new THREE.Color(palette.hairHighlightSheen),
    sheenRoughness: 0.5,
    ...(textures.hairStrands ? { bumpMap: textures.hairStrands, bumpScale: 0.008 } : {}),
  });
  const handMat = new THREE.MeshStandardMaterial({
    color: palette.skin,
    emissive: 0xff8a2a,
    emissiveIntensity: 0,
    roughness: 0.5,
    metalness: 0.0,
  });
  const eyeWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.12,
    metalness: 0.0,
    clearcoat: 0.9,
    clearcoatRoughness: 0.06,
  });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: palette.iris,
    roughness: 0.18,
    metalness: 0.02,
    clearcoat: 0.9,
    clearcoatRoughness: 0.05,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x090b10 });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lashMat = new THREE.MeshStandardMaterial({
    color: 0x1b120d,
    roughness: 0.72,
    metalness: 0.0,
  });
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: palette.lip,
    roughness: 0.46,
    metalness: 0.0,
    clearcoat: 0.16,
    clearcoatRoughness: 0.4,
  });

  // --- 1. Sculpted Lower Body: Tailored Trousers & Curved Modern Shoes ---
  const pelvis = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, 0.72],
        [0.24, 0.76],
        [0.34, 0.88],
        [0.33, 0.99],
        [0.0, 1.03],
      ],
      (x, y, z) => [x * 1.12, y, z * 0.72],
      32,
      20,
    ),
    pantMat,
  );

  // Sculpted shoe silhouette (facing -Z)
  const shoeShape = new THREE.Shape();
  shoeShape.moveTo(-0.092, -0.14);
  shoeShape.quadraticCurveTo(-0.108, 0.04, -0.09, 0.22);
  shoeShape.quadraticCurveTo(0.0, 0.29, 0.09, 0.22);
  shoeShape.quadraticCurveTo(0.108, 0.04, 0.092, -0.14);
  shoeShape.quadraticCurveTo(0.0, -0.18, -0.092, -0.14);
  const shoeUpperGeo = new THREE.ExtrudeGeometry(shoeShape, {
    depth: 0.088,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.016,
    bevelSegments: 3,
  });
  shoeUpperGeo.rotateX(-Math.PI / 2);
  const shoeSoleGeo = new THREE.ExtrudeGeometry(shoeShape, {
    depth: 0.024,
    curveSegments: 14,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  shoeSoleGeo.rotateX(-Math.PI / 2);

  const legMeshes: THREE.Object3D[] = [];
  for (const side of [-1, 1] as const) {
    const sx = side * 0.2;
    const leg = new THREE.Mesh(
      sculptedTube(
        [
          [sx * 0.92, 0.88, 0.01],
          [sx * 1.04, 0.62, -0.03],
          [sx * 1.06, 0.43, -0.05],
          [sx * 1.04, 0.24, 0.0],
          [sx * 1.02, 0.09, 0.0],
        ],
        (t) => {
          // Anatomical trouser taper: fuller thigh -> subtle knee -> tapered cuff
          if (t < 0.45) return THREE.MathUtils.lerp(0.145, 0.112, t / 0.45);
          return THREE.MathUtils.lerp(0.112, 0.078, (t - 0.45) / 0.55);
        },
        24,
        16,
        { scaleX: 0.96, scaleY: 1.06 },
      ),
      pantMat,
    );
    const shoe = new THREE.Mesh(shoeUpperGeo, leatherMat);
    shoe.position.set(sx * 1.02, 0.028, -0.05);
    shoe.rotation.y = -side * 0.06;
    const sole = new THREE.Mesh(shoeSoleGeo, soleMat);
    sole.position.set(sx * 1.02, 0.004, -0.05);
    sole.rotation.y = -side * 0.06;
    // Subtle shoe instep tongue / lace accent
    const lacePanel = new THREE.Mesh(
      roundedBox(0.064, 0.024, 0.088, 0.008, 2),
      jacketSeamMat,
    );
    lacePanel.position.set(sx * 1.02, 0.125, -0.105);
    lacePanel.rotation.set(0.32, -side * 0.06, 0);
    legMeshes.push(leg, shoe, sole, lacePanel);
  }

  // Leather belt & brushed steel buckle
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.355, 0.024, 12, 36),
    leatherMat,
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.72, 1);
  belt.position.y = 1.0;
  const beltBuckle = new THREE.Mesh(
    roundedBox(0.088, 0.064, 0.024, 0.01, 2),
    metalMat,
  );
  beltBuckle.position.set(0, 1.0, -0.268);

  // --- 2. Sculpted Anatomical Torso (Tailored Wool Blazer) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.0, 0);

  // Natural anatomical upper body: waist -> ribcage -> sculpted shoulders & back
  const torsoShell = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.04],
        [0.33, 0.02],
        [0.315, 0.16],
        [0.365, 0.36],
        [0.425, 0.56],
        [0.435, 0.68],
        [0.32, 0.76],
        [0.14, 0.8],
        [0.0, 0.81],
      ],
      (x, y, z, _angle, t) => {
        // Broader shoulders, natural front-to-back depth, subtle spinal & chest contour
        const shoulderWidth = 1.06 + Math.sin(Math.max(0, t - 0.35) * Math.PI * 1.25) * 0.12;
        const depthScale = 0.66;
        // Subtle anatomical shoulder-blade contour on back (+Z, seen by default camera!)
        const backCurve =
          z > 0 && t > 0.35 && t < 0.85
            ? Math.sin(((t - 0.35) / 0.5) * Math.PI) * (0.025 * Math.abs(Math.sin(Math.atan2(x, z) * 2)))
            : 0;
        const chestFullness = z < 0 && t > 0.35 && t < 0.82 ? -0.024 * Math.sin(((t - 0.35) / 0.47) * Math.PI) : 0;
        return [x * shoulderWidth, y, z * depthScale + backCurve + chestFullness];
      },
      44,
      36,
    ),
    jacketMat,
  );
  torsoGroup.add(torsoShell);

  // Sculpted blazer collar wrapping around the nape (+Z) and curving into front lapels (-Z)
  const collarWrap = new THREE.Mesh(
    sculptedTube(
      [
        [-0.08, 0.44, -0.27],
        [-0.14, 0.68, -0.21],
        [-0.17, 0.79, -0.06],
        [-0.13, 0.82, 0.12],
        [0.0, 0.825, 0.165],
        [0.13, 0.82, 0.12],
        [0.17, 0.79, -0.06],
        [0.14, 0.68, -0.21],
        [0.08, 0.44, -0.27],
      ],
      (t) => 0.032 + Math.sin(t * Math.PI) * 0.012,
      32,
      12,
      { scaleX: 1.35, scaleY: 0.65 },
    ),
    jacketLapelMat,
  );
  torsoGroup.add(collarWrap);

  // Tailored notched lapel flaps (-Z front)
  for (const side of [-1, 1] as const) {
    const lapelFlap = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.065, 0.36, -0.265],
          [side * 0.145, 0.54, -0.278],
          [side * 0.185, 0.68, -0.228],
        ],
        (t) => 0.024 + Math.sin(t * Math.PI) * 0.016,
        14,
        10,
        { scaleX: 1.45, scaleY: 0.42 },
      ),
      jacketLapelMat,
    );
    torsoGroup.add(lapelFlap);
  }

  // Left breast welt pocket + folded crisp white pocket square (-Z front)
  const pocketWelt = new THREE.Mesh(
    roundedBox(0.115, 0.02, 0.018, 0.005, 2),
    jacketLapelMat,
  );
  pocketWelt.position.set(0.215, 0.56, -0.268);
  pocketWelt.rotation.y = -0.34;
  pocketWelt.rotation.z = 0.08;
  const pocketSquare = new THREE.Mesh(
    roundedBox(0.088, 0.028, 0.012, 0.004, 2),
    pocketSquareMat,
  );
  pocketSquare.position.set(0.215, 0.578, -0.264);
  pocketSquare.rotation.y = -0.34;
  pocketSquare.rotation.z = 0.12;
  torsoGroup.add(pocketWelt, pocketSquare);

  // Two matte horn blazer front buttons
  for (const by of [0.27, 0.14]) {
    const btn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.012, 16),
      buttonMat,
    );
    btn.rotation.x = Math.PI / 2;
    btn.position.set(0.012, by, -0.238);
    torsoGroup.add(btn);
  }

  // Crisp white shirt collar peeking above blazer neckline
  const shirtCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.132, 0.018, 10, 28),
    innerShirtMat,
  );
  shirtCollar.rotation.x = Math.PI / 2;
  shirtCollar.scale.set(1.04, 1.08, 1.2);
  shirtCollar.position.set(0, 0.815, 0.005);
  torsoGroup.add(shirtCollar);

  // Crisp tailored center-back seam & upper shoulder yoke (+Z, prominently visible from default camera!)
  const backCenterSeam = new THREE.Mesh(
    sculptedTube(
      [
        [0, 0.04, 0.228],
        [0, 0.26, 0.246],
        [0, 0.52, 0.292],
        [0, 0.74, 0.224],
      ],
      () => 0.008,
      16,
      8,
      { scaleX: 0.75, scaleY: 0.6 },
    ),
    jacketSeamMat,
  );
  const backShoulderYoke = new THREE.Mesh(
    sculptedTube(
      [
        [-0.36, 0.69, 0.185],
        [-0.18, 0.72, 0.245],
        [0.0, 0.725, 0.258],
        [0.18, 0.72, 0.245],
        [0.36, 0.69, 0.185],
      ],
      () => 0.008,
      18,
      8,
      { scaleX: 0.7, scaleY: 0.65 },
    ),
    jacketSeamMat,
  );
  torsoGroup.add(backCenterSeam, backShoulderYoke);

  // Subtle tailored blazer hem
  const jacketHem = new THREE.Mesh(
    new THREE.TorusGeometry(0.352, 0.022, 10, 36),
    jacketLapelMat,
  );
  jacketHem.rotation.x = Math.PI / 2;
  jacketHem.scale.set(1.07, 0.68, 1);
  jacketHem.position.y = 0.02;
  torsoGroup.add(jacketHem);

  // Inner crew-neck chest front (direct child of human so animate()'s `chest.position.y = 1.44 + ...` aligns!)
  const chestGroup = new THREE.Group();
  chestGroup.position.set(0, 1.44, 0);
  const innerShirtPanel = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.34],
        [0.15, -0.32],
        [0.18, -0.05],
        [0.19, 0.22],
        [0.13, 0.34],
        [0.0, 0.36],
      ],
      (x, y, z) => [x * 0.92, y, z * 0.45 - 0.185],
      24,
      18,
    ),
    innerShirtMat,
  );
  chestGroup.add(innerShirtPanel);

  // Sculpted anatomical neck with subtle sternocleidomastoid taper
  const neck = new THREE.Mesh(
    smoothLathe(
      [
        [0.14, 1.76],
        [0.112, 1.84],
        [0.105, 1.94],
        [0.115, 2.02],
      ],
      28,
      16,
    ),
    skinMat,
  );

  // --- 3. Realistic Anatomical Human Head Group (pivots at world y = 2.14) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 2.14, -0.01);

  // Sculpted cranium, cheekbones, jawline & chin (facing -Z)
  const skull = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.21],
        [0.115, -0.19],
        [0.18, -0.11],
        [0.218, 0.0],
        [0.232, 0.11],
        [0.205, 0.21],
        [0.125, 0.275],
        [0.0, 0.295],
      ],
      (x, y, z, angle, t) => {
        // Taper jaw smoothly toward chin, gently elongate cranium front-to-back
        const jawNarrow = t < 0.38 ? THREE.MathUtils.lerp(0.74, 1.0, t / 0.38) : 1.0;
        const chinForward = t < 0.32 && z < 0 ? -Math.sin((t / 0.32) * Math.PI) * 0.032 : 0;
        const browRidge = t > 0.48 && t < 0.66 && z < 0 ? -0.014 : 0;
        // Subtle cheekbone fullness
        const cheek =
          t > 0.34 && t < 0.54 && z < 0
            ? Math.sin(((t - 0.34) / 0.2) * Math.PI) * Math.abs(Math.sin(angle)) * 0.01
            : 0;
        return [x * 0.96 * jawNarrow + Math.sign(x) * cheek, y, z * 1.08 + chinForward + browRidge];
      },
      40,
      32,
    ),
    skinFaceMat,
  );
  headGroup.add(skull);

  // Subtle jaw sub-node for idle animation compatibility
  const jaw = new THREE.Object3D();
  jaw.position.set(0, -0.13, -0.02);
  headGroup.add(jaw);

  // Sculpted ears with outer helix curve + shaded inner concha
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.212, 0.045, 0.01],
          [side * 0.238, 0.035, 0.03],
          [side * 0.242, -0.015, 0.025],
          [side * 0.222, -0.062, 0.008],
          [side * 0.205, -0.052, -0.008],
        ],
        (t) => 0.018 + Math.sin(t * Math.PI) * 0.008,
        14,
        10,
      ),
      skinMat,
    );
    const concha = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 12, 10),
      skinShadeMat,
    );
    concha.scale.set(0.45, 1.15, 0.72);
    concha.position.set(side * 0.214, -0.006, 0.012);
    headGroup.add(ear, concha);
  }

  // Sculpted nose bridge, tip & subtle nostril wings
  const noseBridge = new THREE.Mesh(
    sculptedTube(
      [
        [0, 0.035, -0.22],
        [0, -0.015, -0.258],
        [0, -0.045, -0.268],
        [0, -0.06, -0.245],
      ],
      (t) => 0.017 + Math.sin(t * Math.PI * 0.85) * 0.013,
      14,
      12,
      { scaleX: 1.05, scaleY: 0.9 },
    ),
    skinFaceMat,
  );
  headGroup.add(noseBridge);
  for (const side of [-1, 1] as const) {
    const nostrilWing = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 10, 8),
      skinMat,
    );
    nostrilWing.scale.set(1.05, 0.78, 0.92);
    nostrilWing.position.set(side * 0.021, -0.054, -0.244);
    headGroup.add(nostrilWing);
  }

  // Expressive eyes (grouped so `eyeL.scale.y = 0.68 * blink` blinks sclera + iris + pupil together!)
  function createEye(side: -1 | 1): THREE.Group {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.082, 0.038, -0.212);
    eyeGroup.rotation.y = -side * 0.16;

    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(0.034, 16, 12),
      eyeWhiteMat,
    );
    sclera.scale.set(1.18, 0.95, 0.55);

    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 14, 10),
      irisMat,
    );
    iris.scale.set(1.0, 1.0, 0.45);
    iris.position.set(0, 0, -0.016);

    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.0105, 10, 8),
      pupilMat,
    );
    pupil.scale.set(1.0, 1.0, 0.4);
    pupil.position.set(0, 0, -0.022);

    // Subtle corneal specular catchlight glint
    const catchlight = new THREE.Mesh(
      new THREE.SphereGeometry(0.0042, 8, 6),
      catchlightMat,
    );
    catchlight.position.set(-0.007, 0.007, -0.0245);

    eyeGroup.add(sclera, iris, pupil, catchlight);
    return eyeGroup;
  }

  const eyeL = createEye(-1);
  const eyeR = createEye(1);
  headGroup.add(eyeL, eyeR);

  // Subtle upper eyelid & lash line framing each eye (static on head so blink scales cleanly underneath)
  for (const side of [-1, 1] as const) {
    const lashLine = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.044, 0.05, -0.226],
          [side * 0.082, 0.062, -0.232],
          [side * 0.118, 0.048, -0.212],
        ],
        (t) => 0.0042 + Math.sin(t * Math.PI) * 0.0024,
        10,
        8,
      ),
      lashMat,
    );
    headGroup.add(lashLine);
  }

  // Curved natural eyebrows
  for (const side of [-1, 1] as const) {
    const brow = new THREE.Mesh(
      sculptedTube(
        [
          [side * 0.035, 0.095, -0.228],
          [side * 0.085, 0.106, -0.222],
          [side * 0.138, 0.092, -0.195],
        ],
        (t) => 0.011 + Math.sin(t * Math.PI) * 0.005,
        12,
        8,
        { scaleX: 1.0, scaleY: 0.65 },
      ),
      hairMat,
    );
    headGroup.add(brow);
  }

  // Natural curved upper & lower lips
  const upperLip = new THREE.Mesh(
    sculptedTube(
      [
        [-0.056, -0.105, -0.21],
        [-0.02, -0.097, -0.232],
        [0.0, -0.1, -0.235],
        [0.02, -0.097, -0.232],
        [0.056, -0.105, -0.21],
      ],
      (t) => 0.007 + Math.sin(t * Math.PI) * 0.006,
      14,
      8,
    ),
    lipMat,
  );
  const lowerLip = new THREE.Mesh(
    sculptedTube(
      [
        [-0.05, -0.108, -0.21],
        [0.0, -0.118, -0.232],
        [0.05, -0.108, -0.21],
      ],
      (t) => 0.007 + Math.sin(t * Math.PI) * 0.008,
      12,
      8,
    ),
    lipMat,
  );
  headGroup.add(upperLip, lowerLip);

  // Layered, contoured hair mass (sculpted down to the nape for realistic rear silhouette!)
  const hairGroup = new THREE.Group();
  const hairCap = new THREE.Mesh(
    sculptedLathe(
      [
        [0.0, -0.11],
        [0.155, -0.095],
        [0.225, -0.02],
        [0.248, 0.09],
        [0.24, 0.2],
        [0.165, 0.285],
        [0.0, 0.315],
      ],
      (x, y, z, _angle, t) => {
        // Pull back front hairline above forehead while keeping full nape coverage on +Z
        let nz = z * 1.1;
        if (z < 0 && t < 0.68) {
          nz += (0.68 - t) * 0.22;
        }
        return [x * 0.99, y + 0.015, nz + 0.018];
      },
      36,
      28,
    ),
    hairMat,
  );
  hairGroup.add(hairCap);

  // Flowing sculpted hair locks across crown, side part, temples, and nape
  const strandSpecs: { pts: [number, number, number][]; r: number; hi?: boolean }[] = [
    // Swept crown & front waves
    { pts: [[-0.14, 0.25, 0.05], [-0.08, 0.315, -0.08], [0.05, 0.28, -0.2], [0.16, 0.19, -0.18]], r: 0.032, hi: true },
    { pts: [[-0.08, 0.28, 0.1], [0.02, 0.33, -0.04], [0.14, 0.27, -0.16], [0.21, 0.16, -0.12]], r: 0.03 },
    { pts: [[-0.19, 0.19, -0.04], [-0.15, 0.26, -0.15], [-0.04, 0.25, -0.22]], r: 0.026, hi: true },
    { pts: [[0.04, 0.29, 0.14], [0.14, 0.28, 0.02], [0.22, 0.19, -0.08]], r: 0.028 },
    { pts: [[-0.12, 0.27, -0.02], [0.0, 0.325, -0.12], [0.11, 0.265, -0.2]], r: 0.025, hi: true },
    // Side temple tapers
    { pts: [[-0.2, 0.18, 0.04], [-0.235, 0.09, -0.01], [-0.22, -0.01, -0.04]], r: 0.024 },
    { pts: [[0.2, 0.18, 0.04], [0.235, 0.09, -0.01], [0.22, -0.01, -0.04]], r: 0.024 },
    { pts: [[-0.19, 0.16, 0.1], [-0.22, 0.05, 0.11], [-0.18, -0.05, 0.1]], r: 0.024, hi: true },
    { pts: [[0.19, 0.16, 0.1], [0.22, 0.05, 0.11], [0.18, -0.05, 0.1]], r: 0.024 },
    // Back crown & nape layered flow (prominently visible from default camera)
    { pts: [[-0.14, 0.24, 0.12], [-0.16, 0.1, 0.22], [-0.11, -0.05, 0.21]], r: 0.032, hi: true },
    { pts: [[-0.05, 0.28, 0.14], [-0.06, 0.12, 0.255], [-0.04, -0.07, 0.225]], r: 0.034 },
    { pts: [[0.05, 0.28, 0.14], [0.06, 0.12, 0.255], [0.04, -0.07, 0.225]], r: 0.034, hi: true },
    { pts: [[0.14, 0.24, 0.12], [0.16, 0.1, 0.22], [0.11, -0.05, 0.21]], r: 0.032 },
    { pts: [[0.0, 0.24, 0.19], [0.0, 0.08, 0.268], [0.0, -0.08, 0.22]], r: 0.028 },
  ];
  for (const s of strandSpecs) {
    const strand = new THREE.Mesh(
      sculptedTube(
        s.pts,
        (t) => s.r * (0.45 + Math.sin(t * Math.PI) * 0.72),
        14,
        10,
      ),
      s.hi ? hairHighlightMat : hairMat,
    );
    hairGroup.add(strand);
  }
  headGroup.add(hairGroup);

  // --- 4. Connected Shoulders & Right Animated Arm ---
  const shoulder = new THREE.Object3D();
  shoulder.position.set(0.45, 1.66, 0.0);

  // Smooth tailored deltoid shoulder caps on BOTH sides so arms blend seamlessly into torso
  for (const side of [-1, 1] as const) {
    const deltoid = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 22, 16),
      jacketMat,
    );
    deltoid.scale.set(0.95, 0.88, 0.92);
    deltoid.position.set(side * 0.44, 1.65, 0.0);
    group.add(deltoid);
  }

  // Sculpted unit-height tailored sleeve + cuff (y = -0.5 .. +0.5) stretched cleanly by animate()
  const armGeo = smoothLathe(
    [
      [0.058, -0.5],
      [0.072, -0.44],
      [0.08, -0.25],
      [0.088, 0.0],
      [0.098, 0.28],
      [0.105, 0.44],
      [0.088, 0.5],
    ],
    22,
    22,
  );
  const armMesh = new THREE.Mesh(armGeo, jacketMat);
  armMesh.position.copy(shoulder.position);

  const articulatedHand = createArticulatedHand(handMat, skinMat, false);
  const hand = articulatedHand.group;
  hand.position.set(0.5, 1.14, -1.0);
  const shirtCuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.074, 0.065, 20),
    innerShirtMat,
  );
  shirtCuff.rotation.x = Math.PI / 2;
  shirtCuff.position.z = 0.145;
  const watchBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.072, 0.011, 8, 20),
    leatherMat,
  );
  watchBand.rotation.x = Math.PI / 2;
  watchBand.position.z = 0.11;
  // Brushed-steel dress watch case & recessed navy dial on dorsal wrist
  const watchCase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.038, 0.016, 20),
    metalMat,
  );
  watchCase.position.set(0, 0.074, 0.11);
  const watchDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.018, 20),
    watchDialMat,
  );
  watchDial.position.set(0, 0.075, 0.11);
  hand.add(shirtCuff, watchBand, watchCase, watchDial);

  // --- 5. Connected, Natural Resting Left Arm (zero floating gap!) ---
  const armLSleeve = new THREE.Mesh(
    sculptedTube(
      [
        [-0.44, 1.65, 0.0],
        [-0.54, 1.44, -0.02],
        [-0.57, 1.24, -0.08],
        [-0.55, 1.06, -0.24],
        [-0.52, 0.97, -0.36],
      ],
      (t) => {
        // Deltoid -> bicep -> natural elbow bend -> tapered jacket cuff
        if (t < 0.5) return THREE.MathUtils.lerp(0.112, 0.088, t / 0.5);
        return THREE.MathUtils.lerp(0.088, 0.068, (t - 0.5) / 0.5);
      },
      26,
      16,
    ),
    jacketMat,
  );
  const leftCuff = new THREE.Mesh(
    new THREE.TorusGeometry(0.066, 0.012, 10, 20),
    innerShirtMat,
  );
  leftCuff.position.set(-0.515, 0.96, -0.375);
  leftCuff.rotation.set(0.45, -0.15, 0);

  // Subtle blazer cuff buttons on outer left sleeve
  const leftCuffButtons: THREE.Object3D[] = [];
  for (let i = 0; i < 2; i++) {
    const cuffBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.008, 12),
      buttonMat,
    );
    cuffBtn.rotation.z = Math.PI / 2;
    cuffBtn.position.set(-0.585, 0.995 + i * 0.026, -0.34 + i * 0.028);
    leftCuffButtons.push(cuffBtn);
  }

  const leftHandArticulated = createArticulatedHand(handMat, skinMat, false);
  leftHandArticulated.setGrip(0.32);
  const handL = leftHandArticulated.group;
  handL.scale.set(-0.88, 0.88, 0.88);
  handL.position.set(-0.5, 0.93, -0.46);
  handL.rotation.set(0.28, 0.2, -0.18);

  group.add(
    pelvis,
    ...legMeshes,
    belt,
    beltBuckle,
    torsoGroup,
    chestGroup,
    neck,
    headGroup,
    shoulder,
    armMesh,
    hand,
    armLSleeve,
    leftCuff,
    ...leftCuffButtons,
    handL,
  );

  group.userData = {
    shoulder,
    hand,
    armMesh,
    handMat,
    setGrip: articulatedHand.setGrip,
    idle: {
      torso: torsoGroup,
      head: headGroup,
      jaw,
      hair: hairGroup,
      chest: chestGroup,
      eyeL,
      eyeR,
    },
  };
  decorateHumanAvatar(group, style);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}
