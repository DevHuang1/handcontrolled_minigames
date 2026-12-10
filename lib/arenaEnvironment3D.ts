import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createGlowSpriteTexture } from "./arenaVfx3D";

export type ArenaEnvPreset =
  | "chess"
  | "checkers"
  | "wand"
  | "pong"
  | "airHockey"
  | "badminton";

type PresetPalette = {
  bgInner: string;
  bgMid: string;
  bgOuter: string;
  fogHex: number;
  fogNear: number;
  fogFar: number;
  accentHex: number;
  secondaryHex: number;
  sunHex: number;
  skyHex: number;
  groundHex: number;
  pillarHex: number;
  ringRadius: number;
  pillarCount: number;
  pillarHeight: number;
  ceilingHeight: number;
  envIntensity: number;
  moteCount: number;
};

const PRESET_PALETTES: Record<ArenaEnvPreset, PresetPalette> = {
  chess: {
    bgInner: "#1d2233",
    bgMid: "#0f131f",
    bgOuter: "#06080e",
    fogHex: 0x070a12,
    fogNear: 24,
    fogFar: 62,
    accentHex: 0x22d3ee,
    secondaryHex: 0xf59e0b,
    sunHex: 0xffe3b3,
    skyHex: 0x8fb4ff,
    groundHex: 0x2a1f16,
    pillarHex: 0x161b28,
    ringRadius: 12.6,
    pillarCount: 8,
    pillarHeight: 9.5,
    ceilingHeight: 8.6,
    envIntensity: 0.55,
    moteCount: 0, // Simulation3D already renders arenaVfx motes
  },
  checkers: {
    bgInner: "#211c1a",
    bgMid: "#10121b",
    bgOuter: "#06080f",
    fogHex: 0x070a12,
    fogNear: 18,
    fogFar: 44,
    accentHex: 0xf59e0b,
    secondaryHex: 0x38bdf8,
    sunHex: 0xffd9a0,
    skyHex: 0x9db8e8,
    groundHex: 0x33241a,
    pillarHex: 0x1a1c26,
    ringRadius: 11.4,
    pillarCount: 8,
    pillarHeight: 8.4,
    ceilingHeight: 7.4,
    envIntensity: 0.85,
    moteCount: 44,
  },
  wand: {
    bgInner: "#1b1236",
    bgMid: "#0c081e",
    bgOuter: "#04030a",
    fogHex: 0x05040d,
    fogNear: 17,
    fogFar: 42,
    accentHex: 0xa855f7,
    secondaryHex: 0x38bdf8,
    sunHex: 0xbfa8ff,
    skyHex: 0x7c6fd0,
    groundHex: 0x241a3a,
    pillarHex: 0x17122a,
    ringRadius: 11.2,
    pillarCount: 8,
    pillarHeight: 9.2,
    ceilingHeight: 8.0,
    envIntensity: 0.78,
    moteCount: 72,
  },
  pong: {
    bgInner: "#102736",
    bgMid: "#091522",
    bgOuter: "#040911",
    fogHex: 0x060b14,
    fogNear: 18,
    fogFar: 46,
    accentHex: 0x22d3ee,
    secondaryHex: 0xf97316,
    sunHex: 0xfff1d6,
    skyHex: 0x8fc3e8,
    groundHex: 0x1c2a30,
    pillarHex: 0x111c2b,
    ringRadius: 12.8,
    pillarCount: 8,
    pillarHeight: 8.4,
    ceilingHeight: 7.4,
    envIntensity: 0.9,
    moteCount: 42,
  },
  airHockey: {
    bgInner: "#0f2442",
    bgMid: "#081226",
    bgOuter: "#040812",
    fogHex: 0x050a14,
    fogNear: 18,
    fogFar: 44,
    accentHex: 0x38bdf8,
    secondaryHex: 0xf43f5e,
    sunHex: 0xffe8c4,
    skyHex: 0x8fb8e8,
    groundHex: 0x1e2432,
    pillarHex: 0x101a2e,
    ringRadius: 12.4,
    pillarCount: 8,
    pillarHeight: 8.2,
    ceilingHeight: 7.2,
    envIntensity: 0.95,
    moteCount: 48,
  },
  badminton: {
    bgInner: "#0f2b38",
    bgMid: "#081722",
    bgOuter: "#040a11",
    fogHex: 0x050b14,
    fogNear: 20,
    fogFar: 50,
    accentHex: 0x34d399,
    secondaryHex: 0x38bdf8,
    sunHex: 0xfff0d0,
    skyHex: 0x9fd4c8,
    groundHex: 0x22301f,
    pillarHex: 0x12202c,
    ringRadius: 14.0,
    pillarCount: 8,
    pillarHeight: 9.8,
    ceilingHeight: 8.8,
    envIntensity: 0.9,
    moteCount: 48,
  },
};

function createRadialBackdropTexture(
  inner: string,
  mid: string,
  outer: string,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(
    size / 2,
    size * 0.34,
    size * 0.04,
    size / 2,
    size / 2,
    size * 0.72,
  );
  grad.addColorStop(0, inner);
  grad.addColorStop(0.28, mid);
  grad.addColorStop(0.62, outer);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Faint concentric studio rings give the backdrop parallax depth.
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = 1.5;
  for (let r = size * 0.14; r < size * 0.62; r += size * 0.09) {
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.4, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Deterministic speckle so flat gradients never band on large screens.
  let seed = 22222;
  const nextRandom = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  for (let i = 0; i < 2600; i += 1) {
    ctx.fillRect(nextRandom() * size, nextRandom() * size, 1.4, 1.4);
  }
  ctx.fillStyle = "rgba(0,0,0,0.09)";
  for (let i = 0; i < 1800; i += 1) {
    ctx.fillRect(nextRandom() * size, nextRandom() * size, 1.6, 1.6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural hardwood grain texture for boards and tabletops (browser-only).
 */
export function createWoodGrainTexture(
  baseHex: string,
  grainHex: string,
  repeat = 2,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = grainHex;
  for (let y = 0; y < size; y += 3) {
    ctx.globalAlpha = 0.08 + ((y * 17) % 10) * 0.014;
    ctx.lineWidth = 1 + (y % 2);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 32) {
      const wave = Math.sin((x / size) * Math.PI * 2 + y * 0.04) * 2.4;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle radial-grid studio floor texture that breaks up flat dark planes.
 */
export function createStudioFloorTexture(
  baseHex = "#0b1220",
  gridHex = "#1e293b",
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = gridHex;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1;
  const step = 32;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Fine-grain playfield surface texture (matte composite with deterministic
 * speckle and soft blotches) that breaks up flat table/court colors under
 * grazing light. Browser-only; returns null in Node/SSR/Vitest.
 */
export function createSurfaceGrainTexture(
  baseHex: string,
  speckleHex: string,
  repeat = 2,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  let seed = 987654321;
  const nextRandom = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Large soft tonal blotches.
  for (let i = 0; i < 26; i += 1) {
    const x = nextRandom() * size;
    const y = nextRandom() * size;
    const r = 30 + nextRandom() * 90;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(
      0,
      nextRandom() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)",
    );
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine speckle grain.
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = speckleHex;
  for (let i = 0; i < 5200; i += 1) {
    ctx.fillRect(nextRandom() * size, nextRandom() * size, 1.3, 1.3);
  }
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = "#000000";
  for (let i = 0; i < 3200; i += 1) {
    ctx.fillRect(nextRandom() * size, nextRandom() * size, 1.3, 1.3);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export type ArenaEnvironmentHandle = {
  group: THREE.Group;
  update: (deltaSeconds: number, nowSec: number) => void;
  dispose: () => void;
};

/**
 * Upgrades any Three.js arena with:
 * - ACES Filmic tone mapping + RoomEnvironment PMREM IBL
 * - Radial studio backdrop & atmospheric fog
 * - Peripheral architectural pillars with vertical accent light strips
 * - Overhead luminous arena halo ring + floor accent ring
 * - Gently orbiting atmospheric light motes
 */
export function createArenaEnvironment(
  scene: THREE.Scene,
  preset: ArenaEnvPreset,
  options?: {
    renderer?: THREE.WebGLRenderer;
    /** Skip overriding background/fog/IBL when the host manages them (e.g. Simulation3D light/dark theme). */
    backdropOnly?: boolean;
    floorY?: number;
  },
): ArenaEnvironmentHandle {
  const palette = PRESET_PALETTES[preset];
  const floorY = options?.floorY ?? -0.2;
  const group = new THREE.Group();
  group.name = `arena-env-${preset}`;
  scene.add(group);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  if (!options?.backdropOnly) {
    const bgTex = createRadialBackdropTexture(
      palette.bgInner,
      palette.bgMid,
      palette.bgOuter,
    );
    if (bgTex) {
      scene.background = bgTex;
      ownedTexs.push(bgTex);
    } else {
      scene.background = new THREE.Color(palette.fogHex);
    }
    scene.fog = new THREE.Fog(palette.fogHex, palette.fogNear, palette.fogFar);

    // Natural light model: cool sky dome above, warm ground bounce below,
    // plus a soft shadowless sun bounce opposite the key light. Per-arena
    // flat AmbientLights are turned down so this gradient does the work.
    const skyLight = new THREE.HemisphereLight(palette.skyHex, palette.groundHex, 0.55);
    group.add(skyLight);
    const sunBounce = new THREE.DirectionalLight(palette.sunHex, 0.5);
    sunBounce.position.set(-6, 3.5, -7);
    group.add(sunBounce);

    if (options?.renderer) {
      options.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      options.renderer.toneMappingExposure = 1.14;
      try {
        const pmrem = new THREE.PMREMGenerator(options.renderer);
        const envScene = new RoomEnvironment();
        const envTex = pmrem.fromScene(envScene, 0.04).texture;
        envScene.dispose();
        pmrem.dispose();
        scene.environment = envTex;
        scene.environmentIntensity = palette.envIntensity;
        ownedTexs.push(envTex);
      } catch {
        // Headless/software WebGL contexts may skip PMREM safely.
      }
    }
  }

  // Materials for architectural arena perimeter
  const pillarMat = new THREE.MeshStandardMaterial({
    color: palette.pillarHex,
    roughness: 0.42,
    metalness: 0.48,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.28,
    metalness: 0.78,
  });
  const accentGlowMat = new THREE.MeshBasicMaterial({
    color: palette.accentHex,
    transparent: true,
    opacity: 0.55,
  });
  const secondaryGlowMat = new THREE.MeshBasicMaterial({
    color: palette.secondaryHex,
    transparent: true,
    opacity: 0.28,
  });
  ownedMats.push(pillarMat, trimMat, accentGlowMat, secondaryGlowMat);

  // Architectural peripheral columns with vertical light strips
  const pillarGeo = new THREE.CylinderGeometry(
    0.26,
    0.34,
    palette.pillarHeight,
    12,
  );
  const plinthGeo = new THREE.CylinderGeometry(0.46, 0.56, 0.42, 12);
  const stripGeo = new THREE.BoxGeometry(0.06, palette.pillarHeight * 0.72, 0.06);
  ownedGeos.push(pillarGeo, plinthGeo, stripGeo);

  for (let i = 0; i < palette.pillarCount; i += 1) {
    // Offset angles by half-step so no column sits directly behind the center line
    const angle = ((i + 0.5) / palette.pillarCount) * Math.PI * 2;
    const x = Math.cos(angle) * palette.ringRadius;
    const z = Math.sin(angle) * palette.ringRadius;

    const col = new THREE.Group();
    col.position.set(x, floorY, z);
    col.lookAt(0, floorY, 0);

    const plinth = new THREE.Mesh(plinthGeo, trimMat);
    plinth.position.y = 0.21;
    const shaft = new THREE.Mesh(pillarGeo, pillarMat);
    shaft.position.y = palette.pillarHeight * 0.5;
    const strip = new THREE.Mesh(
      stripGeo,
      i % 2 === 0 ? accentGlowMat : secondaryGlowMat,
    );
    strip.position.set(0, palette.pillarHeight * 0.5, 0.3);
    col.add(plinth, shaft, strip);
    group.add(col);
  }

  // Overhead studio halo truss + subtle floor perimeter glow ring
  const upperHaloGeo = new THREE.TorusGeometry(
    palette.ringRadius * 0.96,
    0.055,
    10,
    72,
  );
  const upperTrimGeo = new THREE.TorusGeometry(
    palette.ringRadius,
    0.11,
    10,
    72,
  );
  const floorHaloGeo = new THREE.TorusGeometry(
    palette.ringRadius * 0.92,
    0.032,
    8,
    72,
  );
  ownedGeos.push(upperHaloGeo, upperTrimGeo, floorHaloGeo);

  const upperHalo = new THREE.Mesh(upperHaloGeo, accentGlowMat);
  upperHalo.rotation.x = Math.PI / 2;
  upperHalo.position.y = floorY + palette.ceilingHeight;

  const upperTrim = new THREE.Mesh(upperTrimGeo, trimMat);
  upperTrim.rotation.x = Math.PI / 2;
  upperTrim.position.y = floorY + palette.ceilingHeight + 0.14;

  const floorHalo = new THREE.Mesh(floorHaloGeo, secondaryGlowMat);
  floorHalo.rotation.x = Math.PI / 2;
  floorHalo.position.y = floorY + 0.03;

  group.add(upperHalo, upperTrim, floorHalo);

  // Gently orbiting atmospheric motes
  let motePoints: THREE.Points | null = null;
  let motePositions: Float32Array | null = null;
  let moteAngles: Float32Array | null = null;
  let moteRadii: Float32Array | null = null;
  let moteHeights: Float32Array | null = null;
  let moteSpeeds: Float32Array | null = null;
  let moteGeo: THREE.BufferGeometry | null = null;

  if (palette.moteCount > 0) {
    const count = palette.moteCount;
    const glowTex = createGlowSpriteTexture(64);
    if (glowTex) ownedTexs.push(glowTex);

    motePositions = new Float32Array(count * 3);
    const moteColors = new Float32Array(count * 3);
    moteAngles = new Float32Array(count);
    moteRadii = new Float32Array(count);
    moteHeights = new Float32Array(count);
    moteSpeeds = new Float32Array(count);
    const colA = new THREE.Color(palette.accentHex);
    const colB = new THREE.Color(palette.secondaryHex);

    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + (i % 5) * 0.19;
      const r = palette.ringRadius * (0.42 + ((i * 37) % 100) / 180);
      const h = floorY + 0.6 + ((i * 53) % 100) / 22;
      moteAngles[i] = a;
      moteRadii[i] = r;
      moteHeights[i] = h;
      moteSpeeds[i] = (0.04 + ((i * 19) % 10) * 0.008) * (i % 2 === 0 ? 1 : -1);
      motePositions[i * 3] = Math.cos(a) * r;
      motePositions[i * 3 + 1] = h;
      motePositions[i * 3 + 2] = Math.sin(a) * r;
      const c = i % 3 === 0 ? colB : colA;
      moteColors[i * 3] = c.r;
      moteColors[i * 3 + 1] = c.g;
      moteColors[i * 3 + 2] = c.b;
    }

    moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(motePositions, 3),
    );
    moteGeo.setAttribute("color", new THREE.BufferAttribute(moteColors, 3));
    ownedGeos.push(moteGeo);

    const moteMat = new THREE.PointsMaterial({
      size: preset === "wand" ? 0.2 : 0.16,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: preset === "wand" ? 0.7 : 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      ...(glowTex ? { map: glowTex } : {}),
    });
    ownedMats.push(moteMat);

    motePoints = new THREE.Points(moteGeo, moteMat);
    motePoints.frustumCulled = false;
    group.add(motePoints);
  }

  function update(deltaSeconds: number, nowSec: number) {
    upperHalo.rotation.z += deltaSeconds * 0.04;
    floorHalo.rotation.z -= deltaSeconds * 0.03;
    accentGlowMat.opacity = 0.44 + Math.sin(nowSec * 1.4) * 0.08;

    if (
      motePoints &&
      motePositions &&
      moteAngles &&
      moteRadii &&
      moteHeights &&
      moteSpeeds &&
      moteGeo
    ) {
      const count = moteAngles.length;
      for (let i = 0; i < count; i += 1) {
        const a = moteAngles[i] + nowSec * moteSpeeds[i];
        const r = moteRadii[i];
        motePositions[i * 3] = Math.cos(a) * r;
        motePositions[i * 3 + 1] =
          moteHeights[i] + Math.sin(nowSec * 0.85 + i) * 0.24;
        motePositions[i * 3 + 2] = Math.sin(a) * r;
      }
      moteGeo.attributes.position.needsUpdate = true;
    }
  }

  function dispose() {
    scene.remove(group);
    for (const geo of ownedGeos) geo.dispose();
    for (const mat of ownedMats) mat.dispose();
    for (const tex of ownedTexs) tex.dispose();
  }

  return { group, update, dispose };
}
