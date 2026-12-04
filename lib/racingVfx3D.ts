import * as THREE from "three";
import { resolveRaceEnv, type RaceEnvId } from "./racingEnvironments";
import { RACE_MAX_SPEED } from "./racing";

/**
 * Pooled, high-performance 3D visual effects engine for the racing arenas.
 *
 * Includes:
 * - Nitro boost: twin animated afterburner cones, additive plasma exhaust
 *   trails, ignition shockwave ring, and dynamic under-tail glow light.
 * - Dirt & surface kickup: environment-aware earthy dust plumes (alpha-blended
 *   soft clouds) and bouncing 3D tumbling dirt/gravel clods when running wide
 *   onto track shoulders/verges or kicking up road grit.
 * - Drift & braking: rear tire white smoke plumes, persistent fading skidmark
 *   / dirt-rut decals, and bright red brake-light flare sprites.
 * - Collisions & scrapes: incandescent wall-scrape and car-to-car spark
 *   showers with gravity and ground bounce.
 * - Pickups & finish: radial N2O pickup collection burst and victory confetti.
 */

export type RaceCarVfxInput = {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch?: number;
  roll?: number;
  speed: number;
  yawRate: number;
  boosting: boolean;
  braking: boolean;
  /** 0 = track centerline, 1 = outer wall/verge. */
  lateralRatio: number;
  visible?: boolean;
};

export type RaceEnvSurfacePalette = {
  dirtCloudHex: number;
  dirtClodHex: number;
  skidDirtHex: number;
  roadDustHex: number;
  wetSpray: boolean;
  ambientDustRate: number;
};

export function resolveSurfacePalette(envId: RaceEnvId): RaceEnvSurfacePalette {
  switch (envId) {
    case "sunset-canyon":
      return {
        dirtCloudHex: 0xc97448,
        dirtClodHex: 0x7c3b20,
        skidDirtHex: 0x5c2a16,
        roadDustHex: 0xd99b6c,
        wetSpray: false,
        ambientDustRate: 1.45,
      };
    case "alpine-day":
      return {
        dirtCloudHex: 0x9e8462,
        dirtClodHex: 0x57432a,
        skidDirtHex: 0x3f3422,
        roadDustHex: 0xb8ad9c,
        wetSpray: false,
        ambientDustRate: 1.0,
      };
    case "coastal-circuit":
      return {
        dirtCloudHex: 0xd4be92,
        dirtClodHex: 0x998055,
        skidDirtHex: 0x6b5a3c,
        roadDustHex: 0xd8cdb8,
        wetSpray: false,
        ambientDustRate: 1.15,
      };
    case "nfs-london":
      return {
        dirtCloudHex: 0x94a3b8,
        dirtClodHex: 0x475569,
        skidDirtHex: 0x1e293b,
        roadDustHex: 0xcbd5e1,
        wetSpray: true,
        ambientDustRate: 1.35,
      };
    case "neon-night":
    case "nfs-cornerstone":
      return {
        dirtCloudHex: 0x64748b,
        dirtClodHex: 0x334155,
        skidDirtHex: 0x111827,
        roadDustHex: 0x7dd3fc,
        wetSpray: false,
        ambientDustRate: 0.75,
      };
    case "nfs-chicago":
    default:
      return {
        dirtCloudHex: 0x8f8578,
        dirtClodHex: 0x524b42,
        skidDirtHex: 0x2c2a27,
        roadDustHex: 0xa8a29e,
        wetSpray: false,
        ambientDustRate: 0.85,
      };
  }
}

function createRadialGlowTexture(size = 64): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255,255,255,1.0)");
  grad.addColorStop(0.24, "rgba(255,255,255,0.92)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.32)");
  grad.addColorStop(0.85, "rgba(255,255,255,0.05)");
  grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSoftCloudTexture(size = 64): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const blobs = [
    [0.5, 0.5, 0.42, 0.85],
    [0.37, 0.48, 0.28, 0.55],
    [0.64, 0.52, 0.26, 0.55],
    [0.5, 0.36, 0.25, 0.5],
    [0.48, 0.64, 0.24, 0.45],
  ] as const;
  for (const [bx, by, br, alpha] of blobs) {
    const cx = bx * size;
    const cy = by * size;
    const r = br * size;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0.0, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.45})`);
    grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

type GlowParticle = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  groundY: number;
  bounce: number;
  r: number;
  g: number;
  b: number;
};

type CloudParticle = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  r: number;
  g: number;
  b: number;
};

type DirtClod = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  ax: number;
  ay: number;
  az: number;
  scale: number;
  groundY: number;
};

type SkidMark = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  length: number;
  width: number;
  color: THREE.Color;
};

type ShockwaveRing = {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  elapsed: number;
  duration: number;
  startScale: number;
  endScale: number;
};

type ConfettiPiece = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  ax: number;
  ay: number;
  az: number;
  groundY: number;
};

type RibbonTrail = {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicMaterial;
  positions: Float32Array;
  colors: Float32Array;
  history: Array<{ x: number; y: number; z: number; rx: number; rz: number; alpha: number }>;
};

type CarRig = {
  root: THREE.Group;
  leftOuterCone: THREE.Mesh;
  leftInnerCone: THREE.Mesh;
  rightOuterCone: THREE.Mesh;
  rightInnerCone: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  underGlow: THREE.Mesh;
  underGlowMat: THREE.MeshBasicMaterial;
  nitroLight: THREE.PointLight | null;
  leftBrakeFlare: THREE.Sprite;
  rightBrakeFlare: THREE.Sprite;
  brakeMat: THREE.SpriteMaterial;
  headlightPool: THREE.Mesh | null;
  ribbonLeft: RibbonTrail;
  ribbonRight: RibbonTrail;
  wasBoosting: boolean;
  wasBraking: boolean;
  nitroIntensity: number;
  backfireFlash: number;
  emitAccumNitro: number;
  emitAccumDirt: number;
  emitAccumSmoke: number;
  emitAccumSkid: number;
  emitAccumBrakeTrail: number;
  lastSkidX: number;
  lastSkidZ: number;
  hasLastSkid: boolean;
};

export type RacingVfxController = {
  root: THREE.Group;
  surface: RaceEnvSurfacePalette;
  updateCars: (cars: readonly RaceCarVfxInput[], dt: number, nowSec: number) => void;
  spawnSparks: (x: number, y: number, z: number, intensity?: number, normalX?: number, normalZ?: number) => void;
  spawnNitroPickupBurst: (x: number, y: number, z: number) => void;
  spawnFinishConfetti: (x: number, y: number, z: number) => void;
  update: (dt: number, nowSec?: number) => void;
  dispose: () => void;
};

const CONFETTI_COLORS = [
  0x22d3ee,
  0xfb7185,
  0xfacc15,
  0x4ade80,
  0xc084fc,
  0xfb923c,
] as const;

export function createRacingVfx({
  scene,
  envId,
  lowPower = false,
}: {
  scene: THREE.Scene;
  envId: RaceEnvId;
  lowPower?: boolean;
}): RacingVfxController {
  // Ensure envId resolves cleanly even if a fallback is needed
  const envTheme = resolveRaceEnv(envId);
  const surface = resolveSurfacePalette(envTheme.id);

  const root = new THREE.Group();
  root.name = "racing-vfx-root";
  scene.add(root);

  const glowTexture = createRadialGlowTexture(64);
  const cloudTexture = createSoftCloudTexture(64);
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const tmpColor = new THREE.Color();
  const tmpMatrix = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpScale = new THREE.Vector3();

  // --- 1. Additive Glow Particle Pool (Nitro flames/trails, sparks, pickup bursts) ---
  const glowCapacity = lowPower ? 260 : 540;
  const glowPositions = new Float32Array(glowCapacity * 3);
  const glowColors = new Float32Array(glowCapacity * 3);
  const glowPool: GlowParticle[] = Array.from({ length: glowCapacity }, () => ({
    active: false,
    life: 0,
    maxLife: 1,
    x: 0,
    y: -9999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: 0,
    drag: 0,
    groundY: 0,
    bounce: 0,
    r: 1,
    g: 1,
    b: 1,
  }));
  for (let i = 0; i < glowCapacity; i++) {
    glowPositions[i * 3 + 1] = -9999;
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(glowPositions, 3));
  glowGeo.setAttribute("color", new THREE.BufferAttribute(glowColors, 3));
  ownedGeometries.push(glowGeo);
  const glowMat = new THREE.PointsMaterial({
    size: lowPower ? 0.65 : 0.78,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    ...(glowTexture ? { map: glowTexture } : {}),
  });
  ownedMaterials.push(glowMat);
  const glowPoints = new THREE.Points(glowGeo, glowMat);
  glowPoints.frustumCulled = false;
  root.add(glowPoints);
  let glowCursor = 0;

  function emitGlow(params: Omit<GlowParticle, "active" | "life">): void {
    const p = glowPool[glowCursor];
    glowCursor = (glowCursor + 1) % glowCapacity;
    p.active = true;
    p.life = params.maxLife;
    p.maxLife = params.maxLife;
    p.x = params.x;
    p.y = params.y;
    p.z = params.z;
    p.vx = params.vx;
    p.vy = params.vy;
    p.vz = params.vz;
    p.gravity = params.gravity;
    p.drag = params.drag;
    p.groundY = params.groundY;
    p.bounce = params.bounce;
    p.r = params.r;
    p.g = params.g;
    p.b = params.b;
  }

  // --- 2. Alpha-Blended Cloud Particle Pool (Dirt dust, tire drift smoke, rain mist) ---
  const cloudCapacity = lowPower ? 200 : 420;
  const cloudPositions = new Float32Array(cloudCapacity * 3);
  const cloudColors = new Float32Array(cloudCapacity * 3);
  const cloudPool: CloudParticle[] = Array.from({ length: cloudCapacity }, () => ({
    active: false,
    life: 0,
    maxLife: 1,
    x: 0,
    y: -9999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    drag: 2.2,
    r: 0.8,
    g: 0.7,
    b: 0.6,
  }));
  for (let i = 0; i < cloudCapacity; i++) {
    cloudPositions[i * 3 + 1] = -9999;
  }
  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute("position", new THREE.BufferAttribute(cloudPositions, 3));
  cloudGeo.setAttribute("color", new THREE.BufferAttribute(cloudColors, 3));
  ownedGeometries.push(cloudGeo);
  const cloudMat = new THREE.PointsMaterial({
    size: lowPower ? 1.55 : 1.9,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    ...(cloudTexture ? { map: cloudTexture } : {}),
  });
  ownedMaterials.push(cloudMat);
  const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
  cloudPoints.frustumCulled = false;
  root.add(cloudPoints);
  let cloudCursor = 0;

  function emitCloud(params: Omit<CloudParticle, "active" | "life">): void {
    const p = cloudPool[cloudCursor];
    cloudCursor = (cloudCursor + 1) % cloudCapacity;
    p.active = true;
    p.life = params.maxLife;
    p.maxLife = params.maxLife;
    p.x = params.x;
    p.y = params.y;
    p.z = params.z;
    p.vx = params.vx;
    p.vy = params.vy;
    p.vz = params.vz;
    p.drag = params.drag;
    p.r = params.r;
    p.g = params.g;
    p.b = params.b;
  }

  // --- 3. 3D Tumbling Dirt Clods / Gravel Chunks (InstancedMesh) ---
  const clodCapacity = lowPower ? 40 : 96;
  const clodGeo = new THREE.DodecahedronGeometry(0.11, 0);
  ownedGeometries.push(clodGeo);
  const clodMat = new THREE.MeshStandardMaterial({
    color: surface.dirtClodHex,
    roughness: 0.94,
    metalness: 0.04,
  });
  ownedMaterials.push(clodMat);
  const clodMesh = new THREE.InstancedMesh(clodGeo, clodMat, clodCapacity);
  clodMesh.frustumCulled = false;
  clodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < clodCapacity; i++) {
    clodMesh.setMatrixAt(i, hiddenMatrix);
  }
  clodMesh.instanceMatrix.needsUpdate = true;
  root.add(clodMesh);

  const clodPool: DirtClod[] = Array.from({ length: clodCapacity }, () => ({
    active: false,
    life: 0,
    maxLife: 1,
    x: 0,
    y: -9999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    ax: 0,
    ay: 0,
    az: 0,
    scale: 1,
    groundY: 0,
  }));
  let clodCursor = 0;

  function emitClod(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    groundY: number,
  ): void {
    const c = clodPool[clodCursor];
    clodCursor = (clodCursor + 1) % clodCapacity;
    c.active = true;
    c.maxLife = 0.55 + Math.random() * 0.45;
    c.life = c.maxLife;
    c.x = x;
    c.y = y;
    c.z = z;
    c.vx = vx;
    c.vy = vy;
    c.vz = vz;
    c.rx = Math.random() * Math.PI * 2;
    c.ry = Math.random() * Math.PI * 2;
    c.rz = Math.random() * Math.PI * 2;
    c.ax = (Math.random() - 0.5) * 18;
    c.ay = (Math.random() - 0.5) * 18;
    c.az = (Math.random() - 0.5) * 18;
    c.scale = 0.6 + Math.random() * 0.9;
    c.groundY = groundY;
  }

  // --- 4. Persistent Fading Tire Skidmarks & Dirt Ruts (InstancedMesh) ---
  const skidCapacity = lowPower ? 64 : 180;
  const skidGeo = new THREE.PlaneGeometry(1, 1);
  skidGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(skidGeo);
  const skidMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  ownedMaterials.push(skidMat);
  const skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, skidCapacity);
  skidMesh.frustumCulled = false;
  skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const baseSkidColor = new THREE.Color(0x14161a);
  for (let i = 0; i < skidCapacity; i++) {
    skidMesh.setMatrixAt(i, hiddenMatrix);
    skidMesh.setColorAt(i, baseSkidColor);
  }
  skidMesh.instanceMatrix.needsUpdate = true;
  if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
  root.add(skidMesh);

  const skidPool: SkidMark[] = Array.from({ length: skidCapacity }, () => ({
    active: false,
    life: 0,
    maxLife: 4.5,
    x: 0,
    y: -9999,
    z: 0,
    heading: 0,
    length: 1.4,
    width: 0.34,
    color: new THREE.Color(0x14161a),
  }));
  let skidCursor = 0;

  function emitSkid(
    x: number,
    y: number,
    z: number,
    heading: number,
    length: number,
    hexColor: number,
  ): void {
    const s = skidPool[skidCursor];
    skidCursor = (skidCursor + 1) % skidCapacity;
    s.active = true;
    s.maxLife = lowPower ? 3.2 : 5.0;
    s.life = s.maxLife;
    s.x = x;
    s.y = y + 0.045;
    s.z = z;
    s.heading = heading;
    s.length = Math.max(0.7, Math.min(2.6, length));
    s.width = 0.32;
    s.color.setHex(hexColor);
  }

  // --- 5. Expanding Shockwave Rings (Nitro ignition & pickup bursts) ---
  const ringGeo = new THREE.RingGeometry(0.45, 0.72, 28);
  ownedGeometries.push(ringGeo);
  const shockwavePool: ShockwaveRing[] = [];
  let shockwaveCursor = 0;
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    shockwavePool.push({
      mesh,
      mat,
      active: false,
      elapsed: 0,
      duration: 0.42,
      startScale: 0.4,
      endScale: 3.4,
    });
  }

  function emitShockwave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    flatOnGround: boolean,
    heading = 0,
    endScale = 3.4,
  ): void {
    const ring = shockwavePool[shockwaveCursor];
    shockwaveCursor = (shockwaveCursor + 1) % shockwavePool.length;
    ring.active = true;
    ring.elapsed = 0;
    ring.duration = flatOnGround ? 0.5 : 0.34;
    ring.startScale = 0.35;
    ring.endScale = endScale;
    ring.mat.color.setHex(colorHex);
    ring.mat.opacity = 0.92;
    ring.mesh.position.set(x, y, z);
    if (flatOnGround) {
      ring.mesh.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      ring.mesh.rotation.set(0, heading, 0);
    }
    ring.mesh.scale.setScalar(ring.startScale);
    ring.mesh.visible = true;
  }

  // --- 6. Victory Confetti (InstancedMesh) ---
  const confettiCapacity = lowPower ? 36 : 84;
  const confettiGeo = new THREE.PlaneGeometry(0.24, 0.14);
  ownedGeometries.push(confettiGeo);
  const confettiMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
  });
  ownedMaterials.push(confettiMat);
  const confettiMesh = new THREE.InstancedMesh(
    confettiGeo,
    confettiMat,
    confettiCapacity,
  );
  confettiMesh.frustumCulled = false;
  confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < confettiCapacity; i++) {
    confettiMesh.setMatrixAt(i, hiddenMatrix);
    confettiMesh.setColorAt(
      i,
      new THREE.Color(CONFETTI_COLORS[i % CONFETTI_COLORS.length]),
    );
  }
  confettiMesh.instanceMatrix.needsUpdate = true;
  if (confettiMesh.instanceColor) confettiMesh.instanceColor.needsUpdate = true;
  root.add(confettiMesh);

  const confettiPool: ConfettiPiece[] = Array.from(
    { length: confettiCapacity },
    () => ({
      active: false,
      life: 0,
      maxLife: 3.0,
      x: 0,
      y: -9999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      ax: 0,
      ay: 0,
      az: 0,
      groundY: 0,
    }),
  );

  // --- 7. Per-Car Rigs (Twin Nitro Cones + Tail Glow + Brake Flares) ---
  const outerConeGeo = new THREE.ConeGeometry(0.24, 1.85, 12, 1, true);
  // Orient cone tip toward -Z (trailing behind the car) and base at origin
  outerConeGeo.translate(0, -0.925, 0);
  outerConeGeo.rotateX(Math.PI / 2);
  const innerConeGeo = new THREE.ConeGeometry(0.13, 1.25, 10, 1, true);
  innerConeGeo.translate(0, -0.625, 0);
  innerConeGeo.rotateX(Math.PI / 2);
  ownedGeometries.push(outerConeGeo, innerConeGeo);

  const carRigs = new Map<string, CarRig>();

  const underGlowGeo = new THREE.PlaneGeometry(2.6, 3.8);
  underGlowGeo.rotateX(-Math.PI / 2);
  const headlightGeo = new THREE.PlaneGeometry(3.8, 9.5);
  headlightGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(underGlowGeo, headlightGeo);
  const isDarkTheme = !envTheme.outdoor || envTheme.id === "nfs-london";
  const RIBBON_SEGMENTS = lowPower ? 8 : 14;

  function createRibbonTrail(): RibbonTrail {
    const vertCount = RIBBON_SEGMENTS * 2;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    ownedGeometries.push(geo);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    ownedMaterials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
    return {
      mesh,
      geo,
      mat,
      positions,
      colors,
      history: [],
    };
  }

  function updateRibbonTrail(
    trail: RibbonTrail,
    x: number,
    y: number,
    z: number,
    rightX: number,
    rightZ: number,
    active: boolean,
    dt: number,
  ): void {
    if (active) {
      trail.history.unshift({ x, y, z, rx: rightX, rz: rightZ, alpha: 1 });
      if (trail.history.length > RIBBON_SEGMENTS) {
        trail.history.length = RIBBON_SEGMENTS;
      }
    }
    for (let i = trail.history.length - 1; i >= 0; i--) {
      trail.history[i].alpha -= dt * (active ? 2.4 : 4.8);
      if (trail.history[i].alpha <= 0) {
        trail.history.splice(i, 1);
      }
    }
    if (trail.history.length < 2) {
      trail.mesh.visible = false;
      return;
    }
    trail.mesh.visible = true;
    const count = trail.history.length;
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const pt = trail.history[Math.min(i, count - 1)];
      const frac = 1 - i / Math.max(1, RIBBON_SEGMENTS - 1);
      const halfW = 0.14 * frac * Math.max(0, pt.alpha);
      const fade = Math.max(0, pt.alpha) * frac;
      const vi = i * 6;
      trail.positions[vi] = pt.x - pt.rx * halfW;
      trail.positions[vi + 1] = pt.y;
      trail.positions[vi + 2] = pt.z - pt.rz * halfW;
      trail.positions[vi + 3] = pt.x + pt.rx * halfW;
      trail.positions[vi + 4] = pt.y;
      trail.positions[vi + 5] = pt.z + pt.rz * halfW;
      // Bright cyan-white core fading to electric blue
      const cr = 0.22 * fade + 0.55 * fade * fade;
      const cg = 0.78 * fade + 0.2 * fade * fade;
      const cb = 1.0 * fade;
      trail.colors[vi] = cr;
      trail.colors[vi + 1] = cg;
      trail.colors[vi + 2] = cb;
      trail.colors[vi + 3] = cr;
      trail.colors[vi + 4] = cg;
      trail.colors[vi + 5] = cb;
    }
    trail.geo.attributes.position.needsUpdate = true;
    trail.geo.attributes.color.needsUpdate = true;
  }

  function getOrCreateCarRig(id: string): CarRig {
    const existing = carRigs.get(id);
    if (existing) return existing;

    const rigRoot = new THREE.Group();
    rigRoot.name = `car-vfx-${id}`;
    rigRoot.rotation.order = "YXZ";

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const underGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      ...(glowTexture ? { map: glowTexture } : {}),
    });
    const brakeMat = new THREE.SpriteMaterial({
      color: 0xff2244,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      ...(glowTexture ? { map: glowTexture } : {}),
    });
    ownedMaterials.push(outerMat, innerMat, underGlowMat, brakeMat);

    const leftOuterCone = new THREE.Mesh(outerConeGeo, outerMat);
    const leftInnerCone = new THREE.Mesh(innerConeGeo, innerMat);
    const rightOuterCone = new THREE.Mesh(outerConeGeo, outerMat);
    const rightInnerCone = new THREE.Mesh(innerConeGeo, innerMat);
    leftOuterCone.position.set(-0.34, 0.3, -1.78);
    leftInnerCone.position.set(-0.34, 0.3, -1.76);
    rightOuterCone.position.set(0.34, 0.3, -1.78);
    rightInnerCone.position.set(0.34, 0.3, -1.76);
    leftOuterCone.visible = false;
    leftInnerCone.visible = false;
    rightOuterCone.visible = false;
    rightInnerCone.visible = false;

    const underGlow = new THREE.Mesh(underGlowGeo, underGlowMat);
    underGlow.position.set(0, 0.06, -1.5);
    underGlow.visible = false;

    const leftBrakeFlare = new THREE.Sprite(brakeMat);
    const rightBrakeFlare = new THREE.Sprite(brakeMat);
    leftBrakeFlare.position.set(-0.56, 0.52, -1.76);
    rightBrakeFlare.position.set(0.56, 0.52, -1.76);
    leftBrakeFlare.scale.set(0.85, 0.62, 1);
    rightBrakeFlare.scale.set(0.85, 0.62, 1);
    leftBrakeFlare.visible = false;
    rightBrakeFlare.visible = false;

    let headlightPool: THREE.Mesh | null = null;
    if (isDarkTheme) {
      const hlMat = new THREE.MeshBasicMaterial({
        color: envTheme.id === "nfs-london" ? 0xdbeafe : 0xe0f2fe,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        ...(glowTexture ? { map: glowTexture } : {}),
      });
      ownedMaterials.push(hlMat);
      headlightPool = new THREE.Mesh(headlightGeo, hlMat);
      headlightPool.position.set(0, 0.07, 5.4);
      rigRoot.add(headlightPool);
    }

    const nitroLight = lowPower ? null : new THREE.PointLight(0x38bdf8, 0, 11.5, 1.7);
    if (nitroLight) {
      nitroLight.position.set(0, 0.65, -2.4);
      rigRoot.add(nitroLight);
    }

    rigRoot.add(
      leftOuterCone,
      leftInnerCone,
      rightOuterCone,
      rightInnerCone,
      underGlow,
      leftBrakeFlare,
      rightBrakeFlare,
    );
    root.add(rigRoot);

    const rig: CarRig = {
      root: rigRoot,
      leftOuterCone,
      leftInnerCone,
      rightOuterCone,
      rightInnerCone,
      outerMat,
      innerMat,
      underGlow,
      underGlowMat,
      nitroLight,
      leftBrakeFlare,
      rightBrakeFlare,
      brakeMat,
      headlightPool,
      ribbonLeft: createRibbonTrail(),
      ribbonRight: createRibbonTrail(),
      wasBoosting: false,
      wasBraking: false,
      nitroIntensity: 0,
      backfireFlash: 0,
      emitAccumNitro: 0,
      emitAccumDirt: 0,
      emitAccumSmoke: 0,
      emitAccumSkid: 0,
      emitAccumBrakeTrail: 0,
      lastSkidX: 0,
      lastSkidZ: 0,
      hasLastSkid: false,
    };
    carRigs.set(id, rig);
    return rig;
  }

  // --- Public Spawners ---
  function spawnSparks(
    x: number,
    y: number,
    z: number,
    intensity = 0.7,
    normalX = 0,
    normalZ = 0,
  ): void {
    const clamped = Math.max(0.15, Math.min(1.2, intensity));
    const count = Math.round((lowPower ? 10 : 22) * clamped);
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * Math.PI * 1.4;
      const baseAngle =
        normalX !== 0 || normalZ !== 0
          ? Math.atan2(normalX, normalZ) + spread
          : Math.random() * Math.PI * 2;
      const speed = (4.5 + Math.random() * 11.5) * clamped;
      const hot = Math.random();
      emitGlow({
        maxLife: 0.24 + Math.random() * 0.34,
        x: x + (Math.random() - 0.5) * 0.35,
        y: y + 0.35 + Math.random() * 0.35,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: Math.sin(baseAngle) * speed,
        vy: 2.8 + Math.random() * 6.2 * clamped,
        vz: Math.cos(baseAngle) * speed,
        gravity: 19,
        drag: 1.4,
        groundY: y + 0.06,
        bounce: 0.45,
        r: 1.0,
        g: hot > 0.45 ? 0.72 + hot * 0.28 : 0.42 + hot * 0.4,
        b: hot > 0.75 ? 0.55 : 0.08,
      });
    }
  }

  function spawnNitroPickupBurst(x: number, y: number, z: number): void {
    emitShockwave(x, y + 0.25, z, 0x38bdf8, true, 0, 4.6);
    const count = lowPower ? 16 : 32;
    const palette = [0x38bdf8, 0x7dd3fc, 0x22c55e, 0xec4899, 0x3b82f6];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.25;
      const speed = 2.6 + Math.random() * 6.4;
      tmpColor.setHex(palette[i % palette.length]);
      emitGlow({
        maxLife: 0.38 + Math.random() * 0.35,
        x: x + Math.cos(angle) * 0.3,
        y: y + 1.1 + (Math.random() - 0.5) * 0.4,
        z: z + Math.sin(angle) * 0.3,
        vx: Math.cos(angle) * speed,
        vy: 2.2 + Math.random() * 4.5,
        vz: Math.sin(angle) * speed,
        gravity: 6.5,
        drag: 2.4,
        groundY: y + 0.08,
        bounce: 0.25,
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
      });
    }
  }

  function spawnFinishConfetti(x: number, y: number, z: number): void {
    emitShockwave(x, y + 0.2, z, 0xfacc15, true, 0, 6.2);
    for (let i = 0; i < confettiCapacity; i++) {
      const p = confettiPool[i];
      p.active = true;
      p.maxLife = 2.6 + Math.random() * 1.8;
      p.life = p.maxLife;
      const angle = Math.random() * Math.PI * 2;
      const spread = 1.8 + Math.random() * 7.5;
      p.x = x + Math.cos(angle) * (0.4 + Math.random() * 1.4);
      p.y = y + 1.2 + Math.random() * 1.2;
      p.z = z + Math.sin(angle) * (0.4 + Math.random() * 1.4);
      p.vx = Math.cos(angle) * spread;
      p.vy = 6.5 + Math.random() * 8.5;
      p.vz = Math.sin(angle) * spread;
      p.rx = Math.random() * Math.PI * 2;
      p.ry = Math.random() * Math.PI * 2;
      p.rz = Math.random() * Math.PI * 2;
      p.ax = (Math.random() - 0.5) * 14;
      p.ay = (Math.random() - 0.5) * 14;
      p.az = (Math.random() - 0.5) * 14;
      p.groundY = y + 0.08;
    }
  }

  // --- Per-Frame Car Emission ---
  function updateCars(
    cars: readonly RaceCarVfxInput[],
    dt: number,
    nowSec: number,
  ): void {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const dirtCloudColor = new THREE.Color(surface.dirtCloudHex);
    const roadDustColor = new THREE.Color(surface.roadDustHex);

    for (const car of cars) {
      const rig = getOrCreateCarRig(car.id);
      const isVisible = car.visible !== false;
      rig.root.visible = isVisible;
      rig.root.position.set(car.x, car.y, car.z);
      rig.root.rotation.y = car.heading;
      rig.root.rotation.x = car.pitch ?? 0;
      rig.root.rotation.z = car.roll ?? 0;

      const sinH = Math.sin(car.heading);
      const cosH = Math.cos(car.heading);
      const rightX = cosH;
      const rightZ = -sinH;
      const speedRatio = Math.max(0, Math.min(1.5, car.speed / RACE_MAX_SPEED));

      // --- A. Nitro Afterburner Cones, Under-Glow, Ribbons & Exhaust Backfire ---
      const targetNitro = car.boosting ? 1 : 0;
      rig.nitroIntensity +=
        (targetNitro - rig.nitroIntensity) * Math.min(1, safeDt * 16);

      if (car.boosting && !rig.wasBoosting) {
        // Ignition shockwave right behind the exhausts
        emitShockwave(
          car.x - sinH * 1.95,
          car.y + 0.42,
          car.z - cosH * 1.95,
          0x38bdf8,
          false,
          car.heading,
          2.8,
        );
      }
      // Exhaust backfire pop on nitro release or sudden high-speed braking
      const triggerBackfire =
        (!car.boosting && rig.wasBoosting && car.speed > 16) ||
        (car.braking && !rig.wasBraking && car.speed > 26);
      if (triggerBackfire) {
        rig.backfireFlash = 1;
        for (const side of [-0.34, 0.34]) {
          for (let k = 0; k < (lowPower ? 3 : 6); k++) {
            const ex = car.x - sinH * 1.92 + rightX * side;
            const ez = car.z - cosH * 1.92 + rightZ * side;
            emitGlow({
              maxLife: 0.12 + Math.random() * 0.1,
              x: ex,
              y: car.y + 0.32,
              z: ez,
              vx: -sinH * (8 + Math.random() * 7) + (Math.random() - 0.5) * 2,
              vy: 0.6 + Math.random() * 1.4,
              vz: -cosH * (8 + Math.random() * 7) + (Math.random() - 0.5) * 2,
              gravity: 4,
              drag: 5,
              groundY: car.y + 0.06,
              bounce: 0,
              r: 1.0,
              g: 0.5 + Math.random() * 0.35,
              b: 0.08,
            });
          }
        }
      }
      rig.wasBoosting = car.boosting;
      rig.wasBraking = car.braking;
      rig.backfireFlash = Math.max(0, rig.backfireFlash - safeDt * 7.5);

      const flamePower = Math.max(rig.nitroIntensity, rig.backfireFlash * 0.72);
      const isBackfireColor = rig.backfireFlash > rig.nitroIntensity;
      const showFlame = flamePower > 0.03 && isVisible;
      rig.leftOuterCone.visible = showFlame;
      rig.leftInnerCone.visible = showFlame;
      rig.rightOuterCone.visible = showFlame;
      rig.rightInnerCone.visible = showFlame;
      if (showFlame) {
        const flicker =
          0.86 +
          0.14 * Math.sin(nowSec * 58 + car.x * 2.1) +
          0.08 * Math.cos(nowSec * 93);
        const len = (0.75 + speedRatio * 0.72) * flamePower * flicker;
        const rad = (0.8 + flamePower * 0.36) * (0.92 + flicker * 0.1);
        rig.leftOuterCone.scale.set(rad, rad, len);
        rig.rightOuterCone.scale.set(rad, rad, len);
        rig.leftInnerCone.scale.set(rad * 0.85, rad * 0.85, len * 0.88);
        rig.rightInnerCone.scale.set(rad * 0.85, rad * 0.85, len * 0.88);
        rig.outerMat.color.setHex(isBackfireColor ? 0xf97316 : 0x0ea5e9);
        rig.innerMat.color.setHex(isBackfireColor ? 0xfef08a : 0xe0f2fe);
        rig.outerMat.opacity = 0.76 * flamePower;
        rig.innerMat.opacity = 0.96 * flamePower;
      }
      rig.underGlow.visible = rig.nitroIntensity > 0.05 && isVisible;
      if (rig.underGlow.visible) {
        rig.underGlowMat.opacity = 0.42 * rig.nitroIntensity;
      }
      if (rig.nitroLight) {
        rig.nitroLight.color.setHex(isBackfireColor ? 0xf97316 : 0x38bdf8);
        rig.nitroLight.intensity =
          flamePower * (4.2 + Math.sin(nowSec * 45) * 0.7);
      }

      // Twin 3D nitro light-ribbon trails behind rear exhausts
      const ribbonActive = car.boosting && car.speed > 6 && isVisible;
      updateRibbonTrail(
        rig.ribbonLeft,
        car.x - sinH * 1.9 - rightX * 0.36,
        car.y + 0.32,
        car.z - cosH * 1.9 - rightZ * 0.36,
        rightX,
        rightZ,
        ribbonActive,
        safeDt,
      );
      updateRibbonTrail(
        rig.ribbonRight,
        car.x - sinH * 1.9 + rightX * 0.36,
        car.y + 0.32,
        car.z - cosH * 1.9 + rightZ * 0.36,
        rightX,
        rightZ,
        ribbonActive,
        safeDt,
      );

      if (car.boosting && car.speed > 4) {
        const rate = lowPower ? 40 : 92;
        rig.emitAccumNitro += safeDt * rate;
        while (rig.emitAccumNitro >= 1) {
          rig.emitAccumNitro -= 1;
          const side = Math.random() < 0.5 ? -0.34 : 0.34;
          const ex = car.x - sinH * 1.92 + rightX * side;
          const ey = car.y + 0.32 + (Math.random() - 0.5) * 0.08;
          const ez = car.z - cosH * 1.92 + rightZ * side;
          const jetSpeed = 10.5 + Math.random() * 9.5;
          const hot = Math.random();
          emitGlow({
            maxLife: 0.16 + Math.random() * 0.15,
            x: ex,
            y: ey,
            z: ez,
            vx:
              sinH * (car.speed * 0.35 - jetSpeed) +
              (Math.random() - 0.5) * 1.5,
            vy: 0.4 + Math.random() * 0.9,
            vz:
              cosH * (car.speed * 0.35 - jetSpeed) +
              (Math.random() - 0.5) * 1.5,
            gravity: -0.6,
            drag: 4.5,
            groundY: car.y + 0.06,
            bounce: 0,
            r: hot > 0.62 ? 0.92 : 0.15,
            g: hot > 0.62 ? 0.98 : 0.74 + hot * 0.24,
            b: 1.0,
          });
        }
      } else {
        rig.emitAccumNitro = 0;
      }

      // --- B. Brake Light Flares & Taillight Streaks ---
      const brakeGlow = car.braking && car.speed > 1.5 ? 0.95 : 0;
      const showBrake = brakeGlow > 0.05 && isVisible;
      rig.leftBrakeFlare.visible = showBrake;
      rig.rightBrakeFlare.visible = showBrake;
      if (showBrake) {
        rig.brakeMat.opacity = brakeGlow;
      }
      if (car.braking && car.speed > 14 && isVisible) {
        rig.emitAccumBrakeTrail += safeDt * (lowPower ? 14 : 30);
        while (rig.emitAccumBrakeTrail >= 1) {
          rig.emitAccumBrakeTrail -= 1;
          const side = Math.random() < 0.5 ? -0.56 : 0.56;
          emitGlow({
            maxLife: 0.14 + Math.random() * 0.08,
            x: car.x - sinH * 1.76 + rightX * side,
            y: car.y + 0.52,
            z: car.z - cosH * 1.76 + rightZ * side,
            vx: -sinH * 2.5,
            vy: 0.1,
            vz: -cosH * 2.5,
            gravity: 0,
            drag: 4,
            groundY: car.y + 0.06,
            bounce: 0,
            r: 1.0,
            g: 0.12,
            b: 0.22,
          });
        }
      } else {
        rig.emitAccumBrakeTrail = 0;
      }

      // --- C. Dirt / Verge / Surface Dust & Gravel Kickup ---
      const onVerge = car.lateralRatio >= 0.66;
      const vergeStrength = onVerge
        ? Math.min(1, (car.lateralRatio - 0.66) / 0.34)
        : 0;
      const highSpeedDust =
        car.speed > 14 ? ((car.speed - 14) / RACE_MAX_SPEED) * 0.35 : 0;
      const dirtIntensity = Math.min(
        1.25,
        (vergeStrength * 1.15 + highSpeedDust) * surface.ambientDustRate,
      );

      if (car.speed > 6 && dirtIntensity > 0.08) {
        const dirtRate = (lowPower ? 18 : 42) * dirtIntensity;
        rig.emitAccumDirt += safeDt * dirtRate;
        while (rig.emitAccumDirt >= 1) {
          rig.emitAccumDirt -= 1;
          const side = Math.random() < 0.5 ? -0.78 : 0.78;
          const wx = car.x - sinH * 1.15 + rightX * side;
          const wy = car.y + 0.16;
          const wz = car.z - cosH * 1.15 + rightZ * side;
          const col = onVerge ? dirtCloudColor : roadDustColor;
          const shade = 0.82 + Math.random() * 0.28;
          const kickBack = 2.4 + speedRatio * 5.2;
          emitCloud({
            maxLife: onVerge
              ? 0.55 + Math.random() * 0.45
              : 0.32 + Math.random() * 0.26,
            x: wx + (Math.random() - 0.5) * 0.22,
            y: wy,
            z: wz + (Math.random() - 0.5) * 0.22,
            vx:
              -sinH * kickBack +
              rightX * (Math.random() - 0.5) * 2.4,
            vy:
              (onVerge ? 1.8 : 0.9) +
              Math.random() * (onVerge ? 2.4 : 1.1),
            vz:
              -cosH * kickBack +
              rightZ * (Math.random() - 0.5) * 2.4,
            drag: 2.6,
            r: Math.min(1, col.r * shade),
            g: Math.min(1, col.g * shade),
            b: Math.min(1, col.b * shade),
          });

          // Launch 3D tumbling dirt/gravel clods when running wide on the verge
          if (onVerge && Math.random() < (lowPower ? 0.35 : 0.65)) {
            const clodKick = 3.2 + speedRatio * 6.5;
            emitClod(
              wx,
              car.y + 0.14,
              wz,
              -sinH * clodKick + rightX * (Math.random() - 0.5) * 3.8,
              2.6 + Math.random() * 4.2,
              -cosH * clodKick + rightZ * (Math.random() - 0.5) * 3.8,
              car.y + 0.06,
            );
          }
        }
      } else {
        rig.emitAccumDirt = 0;
      }

      // --- D. Drift & Hard-Braking Tire Smoke ---
      const absYaw = Math.abs(car.yawRate);
      const drifting = absYaw > 0.62 && car.speed > 13;
      const hardBraking = car.braking && car.speed > 12;
      const smokeStrength = drifting
        ? Math.min(1, (absYaw - 0.55) / 1.1)
        : hardBraking
          ? Math.min(0.85, car.speed / RACE_MAX_SPEED)
          : 0;

      if (smokeStrength > 0.08) {
        const smokeRate = (lowPower ? 16 : 38) * smokeStrength;
        rig.emitAccumSmoke += safeDt * smokeRate;
        while (rig.emitAccumSmoke >= 1) {
          rig.emitAccumSmoke -= 1;
          const side = Math.random() < 0.5 ? -0.78 : 0.78;
          const wx = car.x - sinH * 1.08 + rightX * side;
          const wz = car.z - cosH * 1.08 + rightZ * side;
          const tone = surface.wetSpray ? 0.84 : 0.9 + Math.random() * 0.1;
          emitCloud({
            maxLife: 0.45 + Math.random() * 0.4,
            x: wx + (Math.random() - 0.5) * 0.18,
            y: car.y + 0.18,
            z: wz + (Math.random() - 0.5) * 0.18,
            vx: -sinH * 1.6 + rightX * (Math.random() - 0.5) * 1.8,
            vy: 1.1 + Math.random() * 1.4,
            vz: -cosH * 1.6 + rightZ * (Math.random() - 0.5) * 1.8,
            drag: 2.9,
            r: tone,
            g: tone,
            b: surface.wetSpray ? Math.min(1, tone + 0.06) : tone,
          });
        }
      } else {
        rig.emitAccumSmoke = 0;
      }

      // --- E. Ground Tire Skidmarks / Dirt Ruts ---
      const leavingMarks = drifting || hardBraking || (onVerge && car.speed > 10);
      if (leavingMarks) {
        const distSinceLast = rig.hasLastSkid
          ? Math.hypot(car.x - rig.lastSkidX, car.z - rig.lastSkidZ)
          : 99;
        if (distSinceLast >= 1.15) {
          const segLen = Math.min(2.2, Math.max(1.15, distSinceLast));
          const markColor = onVerge ? surface.skidDirtHex : 0x111318;
          for (const side of [-0.76, 0.76]) {
            const mx = car.x - sinH * 1.0 + rightX * side;
            const mz = car.z - cosH * 1.0 + rightZ * side;
            emitSkid(mx, car.y, mz, car.heading, segLen, markColor);
          }
          rig.lastSkidX = car.x;
          rig.lastSkidZ = car.z;
          rig.hasLastSkid = true;
        }
      } else {
        rig.hasLastSkid = false;
      }
    }
  }

  // --- Per-Frame Physics & Buffer Integration ---
  function update(dt: number): void {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));

    // 1. Update additive glow particles
    let glowDirty = false;
    for (let i = 0; i < glowCapacity; i++) {
      const p = glowPool[i];
      if (!p.active) continue;
      glowDirty = true;
      p.life -= safeDt;
      if (p.life <= 0) {
        p.active = false;
        glowPositions[i * 3 + 1] = -9999;
        continue;
      }
      const damp = Math.exp(-p.drag * safeDt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;
      if (p.bounce > 0 && p.y < p.groundY) {
        p.y = p.groundY;
        p.vy = Math.abs(p.vy) * p.bounce;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
      const fade = Math.max(0, p.life / p.maxLife);
      glowPositions[i * 3] = p.x;
      glowPositions[i * 3 + 1] = p.y;
      glowPositions[i * 3 + 2] = p.z;
      glowColors[i * 3] = p.r * fade;
      glowColors[i * 3 + 1] = p.g * fade;
      glowColors[i * 3 + 2] = p.b * fade;
    }
    if (glowDirty) {
      glowGeo.attributes.position.needsUpdate = true;
      glowGeo.attributes.color.needsUpdate = true;
    }

    // 2. Update cloud particles (dirt dust & tire smoke)
    let cloudDirty = false;
    for (let i = 0; i < cloudCapacity; i++) {
      const p = cloudPool[i];
      if (!p.active) continue;
      cloudDirty = true;
      p.life -= safeDt;
      if (p.life <= 0) {
        p.active = false;
        cloudPositions[i * 3 + 1] = -9999;
        continue;
      }
      const damp = Math.exp(-p.drag * safeDt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;
      p.x += p.vx * safeDt;
      p.y += (p.vy + 0.45) * safeDt;
      p.z += p.vz * safeDt;
      const fade = Math.max(0, p.life / p.maxLife);
      cloudPositions[i * 3] = p.x;
      cloudPositions[i * 3 + 1] = p.y;
      cloudPositions[i * 3 + 2] = p.z;
      cloudColors[i * 3] = p.r * (0.45 + 0.55 * fade);
      cloudColors[i * 3 + 1] = p.g * (0.45 + 0.55 * fade);
      cloudColors[i * 3 + 2] = p.b * (0.45 + 0.55 * fade);
    }
    if (cloudDirty) {
      cloudGeo.attributes.position.needsUpdate = true;
      cloudGeo.attributes.color.needsUpdate = true;
    }

    // 3. Update 3D tumbling dirt clods
    let clodsDirty = false;
    for (let i = 0; i < clodCapacity; i++) {
      const c = clodPool[i];
      if (!c.active) continue;
      clodsDirty = true;
      c.life -= safeDt;
      if (c.life <= 0) {
        c.active = false;
        clodMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      c.vy -= 17.5 * safeDt;
      c.x += c.vx * safeDt;
      c.y += c.vy * safeDt;
      c.z += c.vz * safeDt;
      if (c.y < c.groundY) {
        c.y = c.groundY;
        c.vy = Math.abs(c.vy) * 0.36;
        c.vx *= 0.65;
        c.vz *= 0.65;
      }
      c.rx += c.ax * safeDt;
      c.ry += c.ay * safeDt;
      c.rz += c.az * safeDt;
      const lifeRatio = Math.min(1, (c.life / c.maxLife) * 1.4);
      const s = c.scale * lifeRatio;
      tmpPos.set(c.x, c.y, c.z);
      tmpEuler.set(c.rx, c.ry, c.rz);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(s, s * 0.78, s);
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      clodMesh.setMatrixAt(i, tmpMatrix);
    }
    if (clodsDirty) {
      clodMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Update skidmarks / dirt ruts
    let skidDirty = false;
    for (let i = 0; i < skidCapacity; i++) {
      const s = skidPool[i];
      if (!s.active) continue;
      skidDirty = true;
      s.life -= safeDt;
      if (s.life <= 0) {
        s.active = false;
        skidMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const fade = Math.min(1, s.life / 1.2);
      tmpPos.set(s.x, s.y, s.z);
      tmpEuler.set(0, s.heading, 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(s.width * (0.65 + 0.35 * fade), 1, s.length);
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      skidMesh.setMatrixAt(i, tmpMatrix);
      skidMesh.setColorAt(i, s.color);
    }
    if (skidDirty) {
      skidMesh.instanceMatrix.needsUpdate = true;
      if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
    }

    // 5. Update shockwave rings
    for (const ring of shockwavePool) {
      if (!ring.active) continue;
      ring.elapsed += safeDt;
      const t = ring.elapsed / ring.duration;
      if (t >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        ring.mesh.scale.setScalar(
          ring.startScale + (ring.endScale - ring.startScale) * ease,
        );
        ring.mat.opacity = (1 - t) * 0.88;
      }
    }

    // 6. Update victory confetti
    let confettiDirty = false;
    for (let i = 0; i < confettiCapacity; i++) {
      const c = confettiPool[i];
      if (!c.active) continue;
      confettiDirty = true;
      c.life -= safeDt;
      if (c.life <= 0) {
        c.active = false;
        confettiMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const drag = Math.exp(-1.2 * safeDt);
      c.vx *= drag;
      c.vz *= drag;
      c.vy -= 9.5 * safeDt;
      c.x += c.vx * safeDt;
      c.y += c.vy * safeDt;
      c.z += c.vz * safeDt;
      if (c.y < c.groundY) {
        c.y = c.groundY;
        c.vy = 0;
        c.vx *= 0.8;
        c.vz *= 0.8;
      }
      c.rx += c.ax * safeDt;
      c.ry += c.ay * safeDt;
      c.rz += c.az * safeDt;
      const s = Math.min(1, (c.life / c.maxLife) * 2);
      tmpPos.set(c.x, c.y, c.z);
      tmpEuler.set(c.rx, c.ry, c.rz);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(s, s, s);
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      confettiMesh.setMatrixAt(i, tmpMatrix);
    }
    if (confettiDirty) {
      confettiMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose(): void {
    scene.remove(root);
    for (const geo of ownedGeometries) geo.dispose();
    for (const mat of ownedMaterials) mat.dispose();
    glowTexture?.dispose();
    cloudTexture?.dispose();
    carRigs.clear();
  }

  return {
    root,
    surface,
    updateCars,
    spawnSparks,
    spawnNitroPickupBurst,
    spawnFinishConfetti,
    update,
    dispose,
  };
}
