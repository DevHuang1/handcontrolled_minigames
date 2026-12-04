import * as THREE from "three";
import { createGlowSpriteTexture } from "./arenaVfx3D";
import type { Spell, WandEvent } from "./wandDuel";

type Particle = {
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
  r: number;
  g: number;
  b: number;
};

type Shockwave = {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  elapsed: number;
  duration: number;
  maxScale: number;
  vertical: boolean;
};

type DebrisChunk = {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  baseScale: number;
};

type ActiveProjectile = {
  spell: Spell;
  group: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  casterPos: THREE.Vector3;
  startedAt: number;
  duration: number;
  arcHeight: number;
  color: number;
  blocked: boolean;
  reflectedDamage: number;
  healed: number;
  empoweredHit: boolean;
  onImpact?: () => void;
};

type ActiveBeam = {
  kind: "lightning" | "solar" | "reflect";
  group: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  startedAt: number;
  duration: number;
  lastJitterAt: number;
  lines?: THREE.Line[];
  mats: THREE.Material[];
};

type SoulWisp = {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  ctrl: THREE.Vector3;
  end: THREE.Vector3;
  startedAt: number;
  duration: number;
};

type RisingAura = {
  group: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  startedAt: number;
  duration: number;
};

export type WandVfxController = {
  updateShields: (
    playerShield: boolean,
    playerReflect: boolean,
    opponentShield: boolean,
    opponentReflect: boolean,
    playerEmpowered: boolean,
    opponentEmpowered: boolean,
  ) => void;
  setActiveTurn: (side: "player" | "opponent" | null) => void;
  setCastingCircle: (
    visible: boolean,
    worldPos: THREE.Vector3,
    colorHex: number,
  ) => void;
  emitWandSpark: (worldPos: THREE.Vector3, colorHex: number) => void;
  spawnVictoryFireworks: (worldPos: THREE.Vector3, colorHex: number) => void;
  spawnSpell: (opts: {
    event: WandEvent;
    casterLocal: boolean;
    casterTip: THREE.Vector3;
    targetTip: THREE.Vector3;
    casterBody: THREE.Vector3;
    targetBody: THREE.Vector3;
    onImpact?: () => void;
  }) => void;
  getCameraShakeOffset: (out: THREE.Vector3) => THREE.Vector3;
  update: (dt: number, nowMs: number, nowSec: number) => void;
  dispose: () => void;
};

/**
 * Rich, pooled 3D Visual Effects engine for Wand Duel.
 * Handles all 12 spells with distinct 3D geometry, particle trails, shockwaves,
 * tumbling debris, shield shatter, mirror reflect rebounds, soul drain wisps,
 * solar volumetric beams, multi-branch chain lightning, casting circles, and
 * camera trauma shake.
 */
export function createWandVfx(scene: THREE.Scene): WandVfxController {
  const root = new THREE.Group();
  root.name = "wand-vfx-root";
  scene.add(root);

  const glowTex = createGlowSpriteTexture(64);
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // Shared spell dynamic point light
  const spellLight = new THREE.PointLight(0x38bdf8, 0, 18, 1.8);
  spellLight.position.set(0, 2.5, 0);
  root.add(spellLight);
  let spellLightIntensity = 0;

  // Camera trauma shake
  let shakeTrauma = 0;
  function addShake(amount: number) {
    shakeTrauma = Math.min(1, shakeTrauma + amount);
  }

  // --- 1. Pooled Additive Particle System (420 sprites) ---
  const MAX_PARTICLES = 420;
  const particles: Particle[] = [];
  let particleCursor = 0;
  const pPos = new Float32Array(MAX_PARTICLES * 3);
  const pCol = new Float32Array(MAX_PARTICLES * 3);
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    particles.push({
      active: false,
      life: 0,
      maxLife: 1,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      drag: 0.98,
      r: 1,
      g: 1,
      b: 1,
    });
    pPos[i * 3 + 1] = -99;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 3));
  ownedGeos.push(pGeo);

  const pMat = new THREE.PointsMaterial({
    size: 0.34,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    ...(glowTex ? { map: glowTex } : {}),
  });
  ownedMats.push(pMat);
  const pPoints = new THREE.Points(pGeo, pMat);
  pPoints.frustumCulled = false;
  root.add(pPoints);

  const tmpColor = new THREE.Color();

  function spawnParticle(
    origin: THREE.Vector3,
    hex: number,
    opts?: {
      speed?: number;
      upBias?: number;
      life?: number;
      gravity?: number;
      spread?: number;
    },
  ) {
    const p = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    const spread = opts?.spread ?? 0.14;
    const speed = opts?.speed ?? 2.2;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    p.active = true;
    p.maxLife = (opts?.life ?? 0.55) * (0.7 + Math.random() * 0.6);
    p.life = p.maxLife;
    p.x = origin.x + (Math.random() - 0.5) * spread;
    p.y = origin.y + (Math.random() - 0.5) * spread;
    p.z = origin.z + (Math.random() - 0.5) * spread;
    const spd = speed * (0.45 + Math.random() * 0.85);
    p.vx = Math.sin(phi) * Math.cos(theta) * spd;
    p.vy = Math.cos(phi) * spd + (opts?.upBias ?? 0.6);
    p.vz = Math.sin(phi) * Math.sin(theta) * spd;
    p.gravity = opts?.gravity ?? -2.2;
    p.drag = 0.96;
    tmpColor.setHex(hex);
    p.r = tmpColor.r;
    p.g = tmpColor.g;
    p.b = tmpColor.b;
  }

  function spawnBurst(
    origin: THREE.Vector3,
    hex: number,
    count: number,
    opts?: { speed?: number; upBias?: number; life?: number; gravity?: number },
  ) {
    for (let i = 0; i < count; i += 1) {
      spawnParticle(origin, hex, opts);
    }
  }

  // --- 2. Pooled Shockwave Rings ---
  const ringGeo = new THREE.RingGeometry(0.24, 0.42, 36);
  ownedGeos.push(ringGeo);
  const shockwaves: Shockwave[] = [];
  let shockwaveCursor = 0;
  for (let i = 0; i < 12; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMats.push(mat);
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    shockwaves.push({
      mesh,
      mat,
      active: false,
      elapsed: 0,
      duration: 0.45,
      maxScale: 3.5,
      vertical: false,
    });
  }

  function spawnShockwave(
    origin: THREE.Vector3,
    hex: number,
    maxScale = 3.6,
    duration = 0.45,
    vertical = false,
  ) {
    const sw = shockwaves[shockwaveCursor];
    shockwaveCursor = (shockwaveCursor + 1) % shockwaves.length;
    sw.active = true;
    sw.elapsed = 0;
    sw.duration = duration;
    sw.maxScale = maxScale;
    sw.vertical = vertical;
    sw.mat.color.setHex(hex);
    sw.mat.opacity = 0.9;
    sw.mesh.position.copy(origin);
    if (!vertical) {
      sw.mesh.position.y = Math.max(0.06, sw.mesh.position.y);
      sw.mesh.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      sw.mesh.rotation.set(0, 0, 0);
    }
    sw.mesh.scale.setScalar(0.35);
    sw.mesh.visible = true;
  }

  // --- 3. Pooled Bouncing 3D Shards / Debris ---
  const debrisGeo = new THREE.OctahedronGeometry(0.11, 0);
  ownedGeos.push(debrisGeo);
  const debrisPool: DebrisChunk[] = [];
  let debrisCursor = 0;
  for (let i = 0; i < 24; i += 1) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      roughness: 0.35,
      metalness: 0.25,
    });
    ownedMats.push(mat);
    const mesh = new THREE.Mesh(debrisGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    debrisPool.push({
      mesh,
      mat,
      active: false,
      life: 0,
      maxLife: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      baseScale: 1,
    });
  }

  function spawnDebris(
    origin: THREE.Vector3,
    colorHex: number,
    emissiveHex: number,
    count = 12,
  ) {
    for (let i = 0; i < count; i += 1) {
      const d = debrisPool[debrisCursor];
      debrisCursor = (debrisCursor + 1) % debrisPool.length;
      d.active = true;
      d.maxLife = 0.65 + Math.random() * 0.55;
      d.life = d.maxLife;
      d.baseScale = 0.55 + Math.random() * 0.85;
      d.mesh.position.set(
        origin.x + (Math.random() - 0.5) * 0.3,
        Math.max(0.2, origin.y + (Math.random() - 0.5) * 0.3),
        origin.z + (Math.random() - 0.5) * 0.3,
      );
      const a = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 3.8;
      d.vx = Math.cos(a) * spd;
      d.vy = 2.2 + Math.random() * 4.2;
      d.vz = Math.sin(a) * spd;
      d.rx = (Math.random() - 0.5) * 14;
      d.ry = (Math.random() - 0.5) * 14;
      d.rz = (Math.random() - 0.5) * 14;
      d.mat.color.setHex(colorHex);
      d.mat.emissive.setHex(emissiveHex);
      d.mat.emissiveIntensity = 1.6;
      d.mesh.scale.setScalar(d.baseScale);
      d.mesh.visible = true;
    }
  }

  // --- 4. Upgraded 3D Shield Domes (Arcane Shield + Mirror Ward) & Empower Aura ---
  const domeGeo = new THREE.IcosahedronGeometry(1.22, 2);
  const mirrorGeo = new THREE.OctahedronGeometry(1.32, 1);
  const shieldOrbitGeo = new THREE.TorusGeometry(1.34, 0.024, 8, 40);
  const empowerRingGeo = new THREE.TorusGeometry(0.92, 0.022, 8, 36);
  ownedGeos.push(domeGeo, mirrorGeo, shieldOrbitGeo, empowerRingGeo);

  function createShieldRig(z: number) {
    const group = new THREE.Group();
    group.position.set(0, 1.25, z);
    group.visible = false;

    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.18,
      roughness: 0.08,
      metalness: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const orbitMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMats.push(shellMat, wireMat, orbitMat);

    const shell = new THREE.Mesh(domeGeo, shellMat);
    const wire = new THREE.Mesh(domeGeo, wireMat);
    wire.scale.setScalar(1.01);
    const orbit = new THREE.Mesh(shieldOrbitGeo, orbitMat);
    orbit.rotation.x = Math.PI / 2;

    const mirrorShell = new THREE.Mesh(mirrorGeo, shellMat);
    const mirrorWire = new THREE.Mesh(mirrorGeo, wireMat);
    mirrorShell.visible = false;
    mirrorWire.visible = false;

    group.add(shell, wire, orbit, mirrorShell, mirrorWire);
    root.add(group);
    return {
      group,
      shell,
      wire,
      orbit,
      mirrorShell,
      mirrorWire,
      shellMat,
      wireMat,
      orbitMat,
      isReflect: false,
    };
  }

  function createEmpowerRig(z: number) {
    const group = new THREE.Group();
    group.position.set(0, 0.25, z);
    group.visible = false;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedMats.push(mat);
    const ringA = new THREE.Mesh(empowerRingGeo, mat);
    ringA.rotation.x = Math.PI / 2;
    const ringB = new THREE.Mesh(empowerRingGeo, mat);
    ringB.rotation.x = Math.PI / 2;
    ringB.position.y = 0.95;
    ringB.scale.setScalar(0.82);
    group.add(ringA, ringB);
    root.add(group);
    return { group, ringA, ringB, mat };
  }

  const playerShieldRig = createShieldRig(4.7);
  const opponentShieldRig = createShieldRig(-4.7);
  const playerEmpowerRig = createEmpowerRig(4.7);
  const opponentEmpowerRig = createEmpowerRig(-4.7);

  // --- 5. Live 3D Casting Circle in front of the player's wand ---
  const castCircleGroup = new THREE.Group();
  castCircleGroup.visible = false;
  const castOuterGeo = new THREE.TorusGeometry(0.62, 0.018, 8, 36);
  const castInnerGeo = new THREE.TorusGeometry(0.44, 0.012, 6, 6);
  ownedGeos.push(castOuterGeo, castInnerGeo);
  const castCircleMat = new THREE.MeshBasicMaterial({
    color: 0xa78bfa,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(castCircleMat);
  const castOuter = new THREE.Mesh(castOuterGeo, castCircleMat);
  const castInner = new THREE.Mesh(castInnerGeo, castCircleMat);
  castCircleGroup.add(castOuter, castInner);
  root.add(castCircleGroup);

  // --- 5b. 3D Active Turn Floor Halo & Volumetric Spotlight ---
  const turnHaloGroup = new THREE.Group();
  turnHaloGroup.visible = false;
  const turnRingOuterGeo = new THREE.RingGeometry(1.18, 1.38, 48);
  const turnRingInnerGeo = new THREE.TorusGeometry(1.06, 0.022, 8, 40);
  const turnBeamGeo = new THREE.CylinderGeometry(1.05, 1.32, 3.8, 28, 1, true);
  ownedGeos.push(turnRingOuterGeo, turnRingInnerGeo, turnBeamGeo);
  const turnRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const turnBeamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.09,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(turnRingMat, turnBeamMat);
  const turnRingOuter = new THREE.Mesh(turnRingOuterGeo, turnRingMat);
  turnRingOuter.rotation.x = -Math.PI / 2;
  turnRingOuter.position.y = 0.05;
  const turnRingInner = new THREE.Mesh(turnRingInnerGeo, turnRingMat);
  turnRingInner.rotation.x = Math.PI / 2;
  turnRingInner.position.y = 0.08;
  const turnBeam = new THREE.Mesh(turnBeamGeo, turnBeamMat);
  turnBeam.position.y = 1.92;
  turnHaloGroup.add(turnRingOuter, turnRingInner, turnBeam);
  root.add(turnHaloGroup);

  function setActiveTurn(side: "player" | "opponent" | null) {
    if (!side) {
      turnHaloGroup.visible = false;
      return;
    }
    turnHaloGroup.visible = true;
    turnHaloGroup.position.set(0, 0, side === "player" ? 4.7 : -4.7);
    const hex = side === "player" ? 0x38bdf8 : 0xe879f9;
    turnRingMat.color.setHex(hex);
    turnBeamMat.color.setHex(hex);
  }

  function spawnVictoryFireworks(worldPos: THREE.Vector3, colorHex: number) {
    const palette = [colorHex, 0xfbbf24, 0x38bdf8, 0x34d399, 0xe879f9];
    for (let i = 0; i < 3; i += 1) {
      const burstPos = worldPos
        .clone()
        .add(new THREE.Vector3((i - 1) * 1.4, 2.2 + i * 0.45, (i % 2) * 0.5));
      spawnBurst(burstPos, palette[i % palette.length], 28, {
        speed: 4.5,
        upBias: 1.6,
        life: 1.05,
        gravity: -2.4,
      });
      spawnShockwave(burstPos, palette[(i + 1) % palette.length], 3.4, 0.55, true);
    }
    addShake(0.25);
  }

  // --- 6. Active Projectiles, Beams, Soul Wisps, Rising Auras, Molten Crater ---
  const projectiles: ActiveProjectile[] = [];
  const beams: ActiveBeam[] = [];
  const wisps: SoulWisp[] = [];
  const auras: RisingAura[] = [];

  const craterGeo = new THREE.RingGeometry(0.15, 1.35, 32);
  ownedGeos.push(craterGeo);
  const craterMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(craterMat);
  const craterMesh = new THREE.Mesh(craterGeo, craterMat);
  craterMesh.rotation.x = -Math.PI / 2;
  craterMesh.visible = false;
  root.add(craterMesh);
  let craterElapsed = -1;

  function disposeGroup(g: THREE.Group) {
    root.remove(g);
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material)
          ? obj.material
          : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }

  function buildLightningPoints(
    start: THREE.Vector3,
    end: THREE.Vector3,
    jitterAmt: number,
    segments = 14,
  ): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const p = start.clone().lerp(end, t);
      if (i > 0 && i < segments) {
        const taper = Math.sin(t * Math.PI);
        p.x += (Math.random() - 0.5) * jitterAmt * taper;
        p.y += (Math.random() - 0.5) * jitterAmt * 0.7 * taper;
        p.z += (Math.random() - 0.5) * jitterAmt * 0.45 * taper;
      }
      pts.push(p);
    }
    return pts;
  }

  function spawnBeamEffect(
    kind: "lightning" | "solar" | "reflect",
    start: THREE.Vector3,
    end: THREE.Vector3,
    nowMs: number,
  ) {
    const group = new THREE.Group();
    const mats: THREE.Material[] = [];

    if (kind === "lightning") {
      const lines: THREE.Line[] = [];
      const colors = [0xffffff, 0xc4b5fd, 0x818cf8, 0x38bdf8];
      const jitters = [0.55, 0.95, 1.2, 0.8];
      for (let i = 0; i < 4; i += 1) {
        const mat = new THREE.LineBasicMaterial({
          color: colors[i],
          transparent: true,
          opacity: i === 0 ? 1 : 0.82,
          blending: THREE.AdditiveBlending,
        });
        mats.push(mat);
        const geo = new THREE.BufferGeometry().setFromPoints(
          buildLightningPoints(start, end, jitters[i], 14),
        );
        const line = new THREE.Line(geo, mat);
        group.add(line);
        lines.push(line);
      }
      root.add(group);
      beams.push({
        kind,
        group,
        start: start.clone(),
        end: end.clone(),
        startedAt: nowMs,
        duration: 380,
        lastJitterAt: nowMs,
        lines,
        mats,
      });
      return;
    }

    // Volumetric cylinder beam for Solar Beam or Mirror Reflect rebound
    const dir = end.clone().sub(start);
    const len = Math.max(0.1, dir.length());
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const isSolar = kind === "solar";

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerMat = new THREE.MeshBasicMaterial({
      color: isSolar ? 0xfacc15 : 0xe879f9,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    mats.push(coreMat, outerMat);

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isSolar ? 0.11 : 0.06,
        isSolar ? 0.11 : 0.06,
        len,
        12,
      ),
      coreMat,
    );
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isSolar ? 0.34 : 0.18,
        isSolar ? 0.34 : 0.18,
        len,
        14,
      ),
      outerMat,
    );
    group.add(core, outer);

    if (isSolar) {
      // Rotating solar halo rings spaced along the beam
      for (let i = 1; i <= 4; i += 1) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.45 + (i % 2) * 0.15, 0.025, 8, 24),
          outerMat,
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = -len * 0.5 + (i / 5) * len;
        group.add(ring);
      }
    }

    group.position.copy(mid);
    group.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize(),
    );
    root.add(group);
    beams.push({
      kind,
      group,
      start: start.clone(),
      end: end.clone(),
      startedAt: nowMs,
      duration: isSolar ? 460 : 360,
      lastJitterAt: nowMs,
      mats,
    });
  }

  function spawnRisingAura(
    bodyPos: THREE.Vector3,
    primaryHex: number,
    secondaryHex: number,
    nowMs: number,
  ) {
    const group = new THREE.Group();
    group.position.set(bodyPos.x, 0.12, bodyPos.z);
    const mats: THREE.MeshBasicMaterial[] = [];

    for (let i = 0; i < 3; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: i === 0 ? primaryHex : secondaryHex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      mats.push(mat);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.82 - i * 0.14, 0.028, 8, 32),
        mat,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = i * 0.45;
      group.add(ring);
    }

    root.add(group);
    auras.push({
      group,
      mats,
      startedAt: nowMs,
      duration: 720,
    });
  }

  function spawnSoulWisps(
    from: THREE.Vector3,
    to: THREE.Vector3,
    nowMs: number,
  ) {
    for (let i = 0; i < 4; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xc084fc : 0x34d399,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mat);
      mesh.position.copy(from);
      root.add(mesh);
      const side = (i % 2 === 0 ? 1 : -1) * (1.2 + i * 0.35);
      const ctrl = from
        .clone()
        .lerp(to, 0.5)
        .add(new THREE.Vector3(side, 1.3 + i * 0.25, 0));
      wisps.push({
        mesh,
        start: from.clone(),
        ctrl,
        end: to.clone(),
        startedAt: nowMs + i * 65,
        duration: 520,
      });
    }
  }

  function buildProjectileGroup(spell: Spell): {
    group: THREE.Group;
    color: number;
  } {
    const group = new THREE.Group();
    if (spell === "bolt") {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 14, 12),
        new THREE.MeshBasicMaterial({ color: 0xfff7cc }),
      );
      const corona = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.28, 1),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(core, corona);
      return { group, color: 0xf59e0b };
    }
    if (spell === "frost") {
      // Cluster of 5 spinning faceted ice shards
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.5,
        roughness: 0.1,
        metalness: 0.15,
      });
      const offsets: [number, number, number][] = [
        [0, 0, 0],
        [0.24, 0.14, 0.12],
        [-0.24, 0.14, 0.12],
        [0.18, -0.18, 0.18],
        [-0.18, -0.18, 0.18],
      ];
      for (const [x, y, z] of offsets) {
        const shard = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.13, 0),
          mat.clone(),
        );
        shard.scale.set(0.55, 0.55, 1.85);
        shard.position.set(x, y, z);
        group.add(shard);
      }
      return { group, color: 0x67e8f9 };
    }
    if (spell === "meteor") {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.52, 1),
        new THREE.MeshStandardMaterial({
          color: 0x2b1315,
          emissive: 0xf97316,
          emissiveIntensity: 1.9,
          roughness: 0.65,
        }),
      );
      const aura = new THREE.Mesh(
        new THREE.SphereGeometry(0.72, 16, 12),
        new THREE.MeshBasicMaterial({
          color: 0xfb7185,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      group.add(rock, aura);
      return { group, color: 0xfb7185 };
    }
    if (spell === "drain") {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 14, 12),
        new THREE.MeshBasicMaterial({ color: 0x1e1036 }),
      );
      const ringA = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.025, 8, 24),
        new THREE.MeshBasicMaterial({
          color: 0xc084fc,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
        }),
      );
      const ringB = ringA.clone();
      ringB.rotation.x = Math.PI / 2;
      group.add(core, ringA, ringB);
      return { group, color: 0xc084fc };
    }
    if (spell === "void") {
      const singularity = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 14),
        new THREE.MeshBasicMaterial({ color: 0x05020f }),
      );
      const accretion = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.045, 8, 32),
        new THREE.MeshBasicMaterial({
          color: 0x818cf8,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
        }),
      );
      accretion.rotation.x = Math.PI / 2.6;
      group.add(singularity, accretion);
      return { group, color: 0x818cf8 };
    }
    // Phoenix Flame: sweeping V-shaped flaming wings
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.72, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a }),
    );
    core.rotation.x = Math.PI / 2;
    for (const s of [-1, 1] as const) {
      const wingCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, -0.15),
        new THREE.Vector3(s * 0.55, 0.16, 0.15),
        new THREE.Vector3(s * 1.15, 0.34, 0.55),
      ]);
      const wing = new THREE.Mesh(
        new THREE.TubeGeometry(wingCurve, 14, 0.095, 8, false),
        wingMat.clone(),
      );
      group.add(wing);
    }
    group.add(core);
    return { group, color: 0xfb923c };
  }

  function handleImpactVfx(
    spell: Spell,
    end: THREE.Vector3,
    casterPos: THREE.Vector3,
    color: number,
    blocked: boolean,
    reflectedDamage: number,
    healed: number,
    empoweredHit: boolean,
    nowMs: number,
  ) {
    const impactColor = blocked ? 0x67e8f9 : color;
    spellLight.position.copy(end);
    spellLight.color.setHex(impactColor);
    spellLightIntensity = spell === "meteor" || empoweredHit ? 28 : 16;

    if (blocked) {
      spawnBurst(end, 0x67e8f9, 26, { speed: 4.2, life: 0.55 });
      spawnShockwave(end, 0x67e8f9, 3.6, 0.42, true);
      spawnDebris(end, 0xbae6fd, 0x38bdf8, 10);
      addShake(0.22);
      if (reflectedDamage > 0) {
        spawnBeamEffect("reflect", end, casterPos, nowMs);
        spawnBurst(casterPos, 0xe879f9, 22, { speed: 3.6, life: 0.5 });
        spawnShockwave(casterPos, 0xe879f9, 3.0, 0.4, false);
        addShake(0.28);
      }
      return;
    }

    if (spell === "meteor") {
      spawnBurst(end, 0xfb7185, 42, { speed: 5.5, upBias: 2.2, life: 0.85 });
      spawnBurst(end, 0xfbbf24, 24, { speed: 4.2, upBias: 1.6, life: 0.7 });
      spawnShockwave(new THREE.Vector3(end.x, 0.08, end.z), 0xf97316, 6.2, 0.65, false);
      spawnShockwave(new THREE.Vector3(end.x, 0.1, end.z), 0xfb7185, 4.2, 0.48, false);
      spawnDebris(end, 0x2b1315, 0xf97316, 18);
      craterMesh.position.set(end.x, 0.05, end.z);
      craterMesh.visible = true;
      craterElapsed = 0;
      addShake(0.75);
      return;
    }

    if (spell === "frost") {
      spawnBurst(end, 0x67e8f9, 30, { speed: 4.0, life: 0.65 });
      spawnShockwave(new THREE.Vector3(end.x, 0.08, end.z), 0x67e8f9, 4.4, 0.5, false);
      spawnDebris(end, 0xe0f2fe, 0x38bdf8, 12);
      addShake(0.28);
      return;
    }

    if (spell === "void") {
      spawnBurst(end, 0x818cf8, 36, { speed: 4.6, life: 0.72 });
      spawnShockwave(end, 0x818cf8, 4.6, 0.48, true);
      spawnShockwave(new THREE.Vector3(end.x, 0.08, end.z), 0x6366f1, 4.8, 0.56, false);
      addShake(0.42);
      return;
    }

    if (spell === "phoenix") {
      spawnBurst(end, 0xfb923c, 36, { speed: 4.8, upBias: 1.8, life: 0.72 });
      spawnBurst(end, 0xfef08a, 18, { speed: 3.4, upBias: 1.2, life: 0.58 });
      spawnShockwave(new THREE.Vector3(end.x, 0.08, end.z), 0xfb923c, 5.2, 0.55, false);
      if (healed > 0) {
        spawnRisingAura(casterPos, 0xfb923c, 0x34d399, nowMs);
      }
      addShake(0.48);
      return;
    }

    if (spell === "drain") {
      spawnBurst(end, 0xc084fc, 24, { speed: 3.4, life: 0.55 });
      spawnShockwave(end, 0xc084fc, 3.0, 0.4, true);
      if (healed > 0) {
        spawnSoulWisps(end, casterPos, nowMs);
      }
      addShake(0.22);
      return;
    }

    // Default (bolt)
    spawnBurst(end, color, empoweredHit ? 32 : 20, { speed: 3.8, life: 0.52 });
    spawnShockwave(end, color, empoweredHit ? 3.8 : 2.8, 0.4, true);
    addShake(empoweredHit ? 0.36 : 0.18);
  }

  function updateShields(
    playerShield: boolean,
    playerReflect: boolean,
    opponentShield: boolean,
    opponentReflect: boolean,
    playerEmpowered: boolean,
    opponentEmpowered: boolean,
  ) {
    const syncShield = (
      rig: ReturnType<typeof createShieldRig>,
      active: boolean,
      isReflect: boolean,
    ) => {
      rig.group.visible = active;
      rig.isReflect = isReflect;
      rig.shell.visible = active && !isReflect;
      rig.wire.visible = active && !isReflect;
      rig.mirrorShell.visible = active && isReflect;
      rig.mirrorWire.visible = active && isReflect;
      const baseHex = isReflect ? 0xe879f9 : 0x38bdf8;
      const wireHex = isReflect ? 0xf5d0fe : 0x67e8f9;
      rig.shellMat.color.setHex(baseHex);
      rig.shellMat.emissive.setHex(baseHex);
      rig.wireMat.color.setHex(wireHex);
      rig.orbitMat.color.setHex(wireHex);
    };

    syncShield(playerShieldRig, playerShield, playerReflect);
    syncShield(opponentShieldRig, opponentShield, opponentReflect);
    playerEmpowerRig.group.visible = playerEmpowered;
    opponentEmpowerRig.group.visible = opponentEmpowered;
  }

  function setCastingCircle(
    visible: boolean,
    worldPos: THREE.Vector3,
    colorHex: number,
  ) {
    castCircleGroup.visible = visible;
    if (!visible) return;
    castCircleGroup.position.copy(worldPos);
    castCircleGroup.position.z -= 0.42;
    castCircleMat.color.setHex(colorHex);
  }

  function emitWandSpark(worldPos: THREE.Vector3, colorHex: number) {
    spawnParticle(worldPos, colorHex, {
      speed: 1.1,
      upBias: 0.9,
      life: 0.42,
      gravity: -0.4,
      spread: 0.08,
    });
  }

  function spawnSpell(opts: {
    event: WandEvent;
    casterLocal: boolean;
    casterTip: THREE.Vector3;
    targetTip: THREE.Vector3;
    casterBody: THREE.Vector3;
    targetBody: THREE.Vector3;
    onImpact?: () => void;
  }) {
    const {
      event,
      casterTip,
      casterBody,
      targetBody,
      onImpact,
    } = opts;
    const nowMs = performance.now();
    const spell = event.spell;

    if (spell === "meditate") {
      spawnRisingAura(casterBody, 0x38bdf8, 0x818cf8, nowMs);
      spawnBurst(casterBody, 0x38bdf8, 34, {
        speed: 1.9,
        upBias: 3.1,
        life: 0.9,
        gravity: 0.35,
      });
      spawnBurst(casterTip, 0x60a5fa, 18, {
        speed: 1.6,
        upBias: 1.5,
        life: 0.65,
        gravity: 0.1,
      });
      spawnShockwave(
        new THREE.Vector3(casterBody.x, 0.08, casterBody.z),
        0x38bdf8,
        4.4,
        0.58,
        false,
      );
      spellLight.position.copy(casterBody);
      spellLight.color.setHex(0x38bdf8);
      spellLightIntensity = 18;
      return;
    }

    if (event.empoweredHit) {
      spawnShockwave(casterTip, 0x2dd4bf, 2.8, 0.36, true);
      spawnBurst(casterTip, 0x2dd4bf, 18, { speed: 2.8, life: 0.45 });
    }

    if (spell === "shield") {
      spawnBurst(casterBody, 0x38bdf8, 28, { speed: 2.8, upBias: 1.4, life: 0.65 });
      spawnShockwave(new THREE.Vector3(casterBody.x, 0.08, casterBody.z), 0x38bdf8, 3.8, 0.48, false);
      return;
    }

    if (spell === "reflect") {
      spawnBurst(casterBody, 0xe879f9, 32, { speed: 3.1, upBias: 1.5, life: 0.68 });
      spawnShockwave(new THREE.Vector3(casterBody.x, 0.08, casterBody.z), 0xe879f9, 4.0, 0.52, false);
      return;
    }

    if (spell === "heal") {
      spawnRisingAura(casterBody, 0x34d399, 0xfef08a, nowMs);
      spawnBurst(casterBody, 0x34d399, 32, { speed: 1.8, upBias: 2.8, life: 0.85, gravity: 0.4 });
      spawnShockwave(new THREE.Vector3(casterBody.x, 0.08, casterBody.z), 0x34d399, 3.8, 0.55, false);
      return;
    }

    if (spell === "surge") {
      spawnRisingAura(casterBody, 0x2dd4bf, 0xfacc15, nowMs);
      spawnBurst(casterBody, 0x2dd4bf, 36, { speed: 2.6, upBias: 3.0, life: 0.8, gravity: 0.2 });
      spawnShockwave(new THREE.Vector3(casterBody.x, 0.08, casterBody.z), 0x2dd4bf, 4.2, 0.52, false);
      addShake(0.16);
      return;
    }

    // Instant beam spells: Chain Lightning & Solar Beam
    if (spell === "lightning" || spell === "solar") {
      spawnBeamEffect(spell, casterTip, targetBody, nowMs);
      const beamHex = spell === "solar" ? 0xfacc15 : 0xa78bfa;
      spawnBurst(casterTip, beamHex, 14, { speed: 2.4, life: 0.35 });
      handleImpactVfx(
        spell,
        targetBody,
        casterBody,
        beamHex,
        event.blocked,
        event.reflectedDamage ?? 0,
        event.healed ?? 0,
        event.empoweredHit === true,
        nowMs,
      );
      addShake(spell === "solar" ? 0.5 : 0.4);
      onImpact?.();
      return;
    }

    // Projectile spells: bolt, frost, meteor, drain, void, phoenix
    const { group, color } = buildProjectileGroup(spell);
    const start =
      spell === "meteor"
        ? new THREE.Vector3(targetBody.x, 8.2, targetBody.z * 0.25)
        : casterTip.clone();
    const end = targetBody.clone();
    group.position.copy(start);
    if (event.empoweredHit) {
      group.scale.setScalar(1.32);
    }
    root.add(group);

    spawnBurst(casterTip, color, 12, { speed: 2.2, life: 0.35 });

    const duration =
      spell === "meteor"
        ? 560
        : spell === "phoenix"
          ? 520
          : spell === "void"
            ? 500
            : spell === "frost"
              ? 440
              : spell === "drain"
                ? 460
                : 350;
    const arcHeight =
      spell === "meteor"
        ? 1.4
        : spell === "phoenix"
          ? 0.45
          : spell === "frost"
            ? 0.5
            : 0.25;

    projectiles.push({
      spell,
      group,
      start,
      end,
      casterPos: casterBody.clone(),
      startedAt: nowMs,
      duration,
      arcHeight,
      color,
      blocked: event.blocked,
      reflectedDamage: event.reflectedDamage ?? 0,
      healed: event.healed ?? 0,
      empoweredHit: event.empoweredHit === true,
      onImpact,
    });
  }

  function getCameraShakeOffset(out: THREE.Vector3): THREE.Vector3 {
    if (shakeTrauma <= 0.001) {
      return out.set(0, 0, 0);
    }
    const mag = shakeTrauma * shakeTrauma * 0.38;
    return out.set(
      (Math.random() - 0.5) * 2 * mag,
      (Math.random() - 0.5) * 1.6 * mag,
      (Math.random() - 0.5) * mag,
    );
  }

  function update(dt: number, nowMs: number, nowSec: number) {
    // Decay camera trauma & spell light
    shakeTrauma = Math.max(0, shakeTrauma - dt * 2.1);
    spellLightIntensity = Math.max(0, spellLightIntensity - dt * 36);
    spellLight.intensity = spellLightIntensity;

    // Animate shields & empower auras
    const shieldPulse = 1 + Math.sin(nowSec * 4.2) * 0.035;
    for (const rig of [playerShieldRig, opponentShieldRig]) {
      if (!rig.group.visible) continue;
      rig.group.scale.setScalar(shieldPulse);
      rig.wire.rotation.y += dt * 0.45;
      rig.mirrorWire.rotation.y -= dt * 0.9;
      rig.orbit.rotation.z += dt * (rig.isReflect ? 1.8 : 0.9);
    }
    for (const emp of [playerEmpowerRig, opponentEmpowerRig]) {
      if (!emp.group.visible) continue;
      emp.ringA.rotation.z += dt * 2.4;
      emp.ringB.rotation.z -= dt * 3.1;
      emp.ringB.position.y = 0.85 + Math.sin(nowSec * 5) * 0.25;
      if (Math.random() < 0.35) {
        spawnParticle(
          new THREE.Vector3(
            emp.group.position.x + (Math.random() - 0.5) * 0.9,
            0.3 + Math.random() * 1.4,
            emp.group.position.z + (Math.random() - 0.5) * 0.9,
          ),
          0x2dd4bf,
          { speed: 0.4, upBias: 1.6, life: 0.45, gravity: 0.2 },
        );
      }
    }

    // Animate 3D Active Turn Halo
    if (turnHaloGroup.visible) {
      turnRingInner.rotation.z += dt * 1.4;
      turnRingOuter.rotation.z -= dt * 0.8;
      const pulse = 1 + Math.sin(nowSec * 3.8) * 0.04;
      turnRingOuter.scale.setScalar(pulse);
      turnBeamMat.opacity = 0.07 + Math.sin(nowSec * 3.2) * 0.025;
    }

    // Animate live 3D casting circle
    if (castCircleGroup.visible) {
      castOuter.rotation.z += dt * 1.8;
      castInner.rotation.z -= dt * 2.6;
      const s = 0.92 + Math.sin(nowSec * 7) * 0.08;
      castCircleGroup.scale.setScalar(s);
    }

    // Update projectiles
    for (let i = projectiles.length - 1; i >= 0; i -= 1) {
      const p = projectiles[i];
      const t = Math.min(1, (nowMs - p.startedAt) / p.duration);
      const pos = p.start.clone().lerp(p.end, t);
      pos.y += Math.sin(t * Math.PI) * p.arcHeight;
      p.group.position.copy(pos);

      if (p.spell === "phoenix") {
        p.group.lookAt(p.end);
      } else {
        p.group.rotation.x += dt * 5.2;
        p.group.rotation.y += dt * 6.5;
      }

      spellLight.position.copy(pos);
      spellLight.color.setHex(p.color);
      spellLightIntensity = Math.max(spellLightIntensity, 12);

      // Continuous particle trail
      const trailCount = p.spell === "meteor" || p.spell === "phoenix" ? 3 : 2;
      for (let k = 0; k < trailCount; k += 1) {
        spawnParticle(pos, p.color, {
          speed: 0.9,
          upBias: p.spell === "meteor" ? 1.2 : 0.2,
          life: 0.36,
          gravity: p.spell === "void" ? 0 : -0.6,
          spread: p.spell === "phoenix" ? 0.65 : 0.16,
        });
      }

      if (t >= 1) {
        disposeGroup(p.group);
        projectiles.splice(i, 1);
        handleImpactVfx(
          p.spell,
          p.end,
          p.casterPos,
          p.color,
          p.blocked,
          p.reflectedDamage,
          p.healed,
          p.empoweredHit,
          nowMs,
        );
        p.onImpact?.();
      }
    }

    // Update beams
    for (let i = beams.length - 1; i >= 0; i -= 1) {
      const b = beams[i];
      const t = (nowMs - b.startedAt) / b.duration;
      if (t >= 1) {
        disposeGroup(b.group);
        beams.splice(i, 1);
        continue;
      }
      if (b.kind === "lightning" && b.lines && nowMs - b.lastJitterAt > 42) {
        b.lastJitterAt = nowMs;
        const jitters = [0.55, 0.95, 1.2, 0.8];
        b.lines.forEach((line, idx) => {
          line.geometry.dispose();
          line.geometry = new THREE.BufferGeometry().setFromPoints(
            buildLightningPoints(b.start, b.end, jitters[idx] ?? 0.8, 14),
          );
        });
      }
      const fade = 1 - t;
      for (const m of b.mats) {
        if ("opacity" in m) {
          (m as THREE.Material & { opacity: number }).opacity = fade;
        }
      }
      if (b.kind === "solar") {
        b.group.scale.set(1 + t * 0.5, 1, 1 + t * 0.5);
      }
    }

    // Update soul drain wisps arcing back to caster
    for (let i = wisps.length - 1; i >= 0; i -= 1) {
      const w = wisps[i];
      if (nowMs < w.startedAt) continue;
      const t = Math.min(1, (nowMs - w.startedAt) / w.duration);
      const inv = 1 - t;
      w.mesh.position.set(
        inv * inv * w.start.x + 2 * inv * t * w.ctrl.x + t * t * w.end.x,
        inv * inv * w.start.y + 2 * inv * t * w.ctrl.y + t * t * w.end.y,
        inv * inv * w.start.z + 2 * inv * t * w.ctrl.z + t * t * w.end.z,
      );
      spawnParticle(w.mesh.position, 0xc084fc, {
        speed: 0.4,
        life: 0.25,
        gravity: 0,
      });
      if (t >= 1) {
        spawnBurst(w.end, 0x34d399, 6, { speed: 1.5, upBias: 1.0, life: 0.35 });
        root.remove(w.mesh);
        w.mesh.geometry.dispose();
        (w.mesh.material as THREE.Material).dispose();
        wisps.splice(i, 1);
      }
    }

    // Update rising heal/surge auras
    for (let i = auras.length - 1; i >= 0; i -= 1) {
      const a = auras[i];
      const t = (nowMs - a.startedAt) / a.duration;
      if (t >= 1) {
        disposeGroup(a.group);
        auras.splice(i, 1);
        continue;
      }
      a.group.position.y = 0.15 + t * 2.1;
      a.group.rotation.y += dt * 4.5;
      const s = 0.85 + Math.sin(t * Math.PI) * 0.35;
      a.group.scale.setScalar(s);
      for (const m of a.mats) {
        m.opacity = (1 - t) * 0.85;
      }
    }

    // Update shockwaves
    for (const sw of shockwaves) {
      if (!sw.active) continue;
      sw.elapsed += dt;
      const t = sw.elapsed / sw.duration;
      if (t >= 1) {
        sw.active = false;
        sw.mesh.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        sw.mesh.scale.setScalar(0.35 + ease * sw.maxScale);
        sw.mat.opacity = (1 - t) * 0.88;
      }
    }

    // Update molten crater
    if (craterElapsed >= 0) {
      craterElapsed += dt;
      const t = craterElapsed / 2.6;
      if (t >= 1) {
        craterElapsed = -1;
        craterMesh.visible = false;
      } else {
        craterMat.opacity = (1 - t) * (0.6 + Math.sin(nowSec * 9) * 0.12);
      }
    }

    // Update bouncing 3D debris
    for (const d of debrisPool) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 11.5 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y < 0.08) {
        d.mesh.position.y = 0.08;
        d.vy = Math.abs(d.vy) * 0.42;
        d.vx *= 0.72;
        d.vz *= 0.72;
      }
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const lr = d.life / d.maxLife;
      d.mesh.scale.setScalar(d.baseScale * Math.min(1, lr * 1.4));
      d.mat.emissiveIntensity = lr * 1.8;
    }

    // Update pooled particles
    let anyActive = false;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = particles[i];
      if (!p.active) continue;
      anyActive = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        pPos[i * 3 + 1] = -99;
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= p.drag;
      p.vz *= p.drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy = Math.abs(p.vy) * 0.35;
      }
      const fade = p.life / p.maxLife;
      pPos[i * 3] = p.x;
      pPos[i * 3 + 1] = p.y;
      pPos[i * 3 + 2] = p.z;
      pCol[i * 3] = p.r * fade;
      pCol[i * 3 + 1] = p.g * fade;
      pCol[i * 3 + 2] = p.b * fade;
    }
    if (anyActive) {
      pGeo.attributes.position.needsUpdate = true;
      pGeo.attributes.color.needsUpdate = true;
    }
  }

  function dispose() {
    for (const p of projectiles) disposeGroup(p.group);
    projectiles.length = 0;
    for (const b of beams) disposeGroup(b.group);
    beams.length = 0;
    for (const w of wisps) {
      root.remove(w.mesh);
      w.mesh.geometry.dispose();
      (w.mesh.material as THREE.Material).dispose();
    }
    wisps.length = 0;
    for (const a of auras) disposeGroup(a.group);
    auras.length = 0;
    scene.remove(root);
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    glowTex?.dispose();
  }

  return {
    updateShields,
    setActiveTurn,
    setCastingCircle,
    emitWandSpark,
    spawnVictoryFireworks,
    spawnSpell,
    getCameraShakeOffset,
    update,
    dispose,
  };
}
