import * as THREE from "three";

export type ShotVisualStyle = "normal" | "drive" | "smash" | "drop";

export type RacketArenaVfx = {
  /** Record the current ball/shuttle position to update the glowing flight trail. */
  pushTrail: (
    x: number,
    y: number,
    z: number,
    style: ShotVisualStyle,
    visible: boolean,
  ) => void;
  clearTrail: () => void;
  /** Spawn an expanding 3D shockwave ring + particle burst at a hit or bounce point. */
  spawnHitBurst: (
    x: number,
    y: number,
    z: number,
    options: {
      color: number;
      flat?: boolean;
      count?: number;
      scale?: number;
      speed?: number;
    },
  ) => void;
  /** Spawn celebration confetti on point or match win. */
  spawnCelebration: (x: number, y: number, z: number, color: number) => void;
  /** Update the projected landing target ring on the court or table. */
  setLandingMarker: (
    visible: boolean,
    x?: number,
    y?: number,
    z?: number,
    urgency?: number,
  ) => void;
  /** Step all active particles, shockwaves, and marker pulse. */
  update: (dt: number, timeSec: number) => void;
  dispose: () => void;
};

const STYLE_COLORS: Record<ShotVisualStyle, number> = {
  normal: 0x38bdf8,
  drive: 0xfbbf24,
  smash: 0xf43f5e,
  drop: 0x34d399,
};

type Particle = {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
};

type Shockwave = {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
};

/**
 * Procedural crisp woven net texture for badminton and table tennis nets.
 */
export function createNetMeshTexture(
  cellsX = 36,
  cellsY = 10,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(10, 18, 30, 0.24)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(226, 232, 240, 0.72)";
  ctx.lineWidth = 2;
  const stepX = canvas.width / cellsX;
  const stepY = canvas.height / cellsY;
  for (let i = 0; i <= cellsX; i += 1) {
    const x = i * stepX;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let j = 0; j <= cellsY; j += 1) {
    const y = j * stepY;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Shared 3D VFX system for Badminton and Ping Pong arenas:
 *  - glowing speed-colored flight trail
 *  - pooled impact spark bursts and shockwave rings
 *  - pulsing landing-zone reticle for 3D depth perception
 */
export function createRacketArenaVfx(
  scene: THREE.Scene,
  options: {
    trailLength?: number;
    trailRadius?: number;
    markerRadius?: number;
    lowPower?: boolean;
  } = {},
): RacketArenaVfx {
  const lowPower = options.lowPower === true;
  const trailLength = lowPower ? 12 : (options.trailLength ?? 20);
  const trailRadius = options.trailRadius ?? 0.055;
  const markerRadius = options.markerRadius ?? 0.28;

  const root = new THREE.Group();
  scene.add(root);

  // Flight trail (pooled glowing orbs with smooth size & opacity falloff)
  const trailGeo = new THREE.SphereGeometry(trailRadius, 10, 8);
  const trailMeshes: THREE.Mesh[] = [];
  const trailPoints: { x: number; y: number; z: number }[] = [];
  let trailColor = STYLE_COLORS.normal;
  for (let i = 0; i < trailLength; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: trailColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(trailGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    trailMeshes.push(mesh);
  }

  // Pooled impact sparks
  const particleCount = lowPower ? 36 : 72;
  const particleGeo = new THREE.OctahedronGeometry(0.045, 0);
  const particles: Particle[] = [];
  for (let i = 0; i < particleCount; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(particleGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    particles.push({
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.4,
      gravity: 7,
      baseScale: 1,
    });
  }
  let particleCursor = 0;

  // Pooled shockwave rings
  const ringCount = lowPower ? 6 : 12;
  const ringGeo = new THREE.RingGeometry(0.74, 1.0, 28);
  const rings: Shockwave[] = [];
  for (let i = 0; i < ringCount; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    root.add(mesh);
    rings.push({
      mesh,
      life: 0,
      maxLife: 0.35,
      startScale: 0.14,
      endScale: 0.72,
    });
  }
  let ringCursor = 0;

  // Pulsing landing predictor reticle
  const markerGroup = new THREE.Group();
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(markerRadius * 0.72, markerRadius, 32),
    outerRingMat,
  );
  outerRing.rotation.x = -Math.PI / 2;
  const innerDiscMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerDisc = new THREE.Mesh(
    new THREE.CircleGeometry(markerRadius * 0.55, 24),
    innerDiscMat,
  );
  innerDisc.rotation.x = -Math.PI / 2;
  markerGroup.add(outerRing, innerDisc);
  markerGroup.visible = false;
  root.add(markerGroup);
  let markerUrgency = 0;

  function clearTrail() {
    trailPoints.length = 0;
    for (const mesh of trailMeshes) {
      mesh.visible = false;
    }
  }

  function pushTrail(
    x: number,
    y: number,
    z: number,
    style: ShotVisualStyle,
    visible: boolean,
  ) {
    if (!visible) {
      clearTrail();
      return;
    }
    trailColor = STYLE_COLORS[style];
    if (trailPoints.length > 0) {
      const head = trailPoints[0];
      if (Math.hypot(x - head.x, y - head.y, z - head.z) > 2.2) {
        trailPoints.length = 0;
      }
    }
    trailPoints.unshift({ x, y, z });
    if (trailPoints.length > trailLength) trailPoints.length = trailLength;

    const smashMul = style === "smash" ? 1.45 : style === "drive" ? 1.18 : 1;
    for (let i = 0; i < trailLength; i += 1) {
      const mesh = trailMeshes[i];
      const pt = trailPoints[i];
      if (!pt) {
        mesh.visible = false;
        continue;
      }
      const frac = 1 - i / trailLength;
      mesh.visible = true;
      mesh.position.set(pt.x, pt.y, pt.z);
      mesh.scale.setScalar(Math.max(0.18, frac * smashMul));
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(trailColor);
      mat.opacity = frac * frac * (style === "smash" ? 0.65 : 0.44);
    }
  }

  function spawnHitBurst(
    x: number,
    y: number,
    z: number,
    opts: {
      color: number;
      flat?: boolean;
      count?: number;
      scale?: number;
      speed?: number;
    },
  ) {
    const scale = opts.scale ?? 1;
    const speed = opts.speed ?? 3.4;
    const count = Math.min(
      particleCount,
      Math.max(4, Math.round((opts.count ?? 12) * (lowPower ? 0.6 : 1))),
    );

    const ring = rings[ringCursor];
    ringCursor = (ringCursor + 1) % rings.length;
    ring.mesh.position.set(x, y, z);
    ring.mesh.rotation.set(opts.flat ? -Math.PI / 2 : 0, 0, 0);
    ring.startScale = 0.12 * scale;
    ring.endScale = 0.68 * scale;
    ring.maxLife = 0.34;
    ring.life = ring.maxLife;
    ring.mesh.scale.setScalar(ring.startScale);
    ring.mesh.visible = true;
    const ringMat = ring.mesh.material as THREE.MeshBasicMaterial;
    ringMat.color.setHex(opts.color);
    ringMat.opacity = 0.85;

    for (let i = 0; i < count; i += 1) {
      const p = particles[particleCursor];
      particleCursor = (particleCursor + 1) % particles.length;
      const theta = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const elev = opts.flat
        ? 0.35 + Math.random() * 0.65
        : (Math.random() - 0.35) * 1.1;
      const mag = speed * (0.55 + Math.random() * 0.65);
      p.mesh.position.set(x, y, z);
      p.vx = Math.cos(theta) * mag;
      p.vy = Math.sin(elev) * mag + (opts.flat ? 1.2 : 0.6);
      p.vz = Math.sin(theta) * mag * (opts.flat ? 1 : 0.65);
      p.gravity = 7.5;
      p.maxLife = 0.28 + Math.random() * 0.22;
      p.life = p.maxLife;
      p.baseScale = (0.65 + Math.random() * 0.65) * scale;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      const pMat = p.mesh.material as THREE.MeshBasicMaterial;
      pMat.color.setHex(i % 3 === 0 ? 0xffffff : opts.color);
      pMat.opacity = 0.95;
    }
  }

  function spawnCelebration(x: number, y: number, z: number, color: number) {
    const palette = [color, 0xfbbf24, 0x38bdf8, 0xf8fafc, 0x34d399];
    const count = lowPower ? 16 : 30;
    for (let i = 0; i < count; i += 1) {
      const p = particles[particleCursor];
      particleCursor = (particleCursor + 1) % particles.length;
      const theta = Math.random() * Math.PI * 2;
      const mag = 1.8 + Math.random() * 3.8;
      p.mesh.position.set(x, y, z);
      p.vx = Math.cos(theta) * mag;
      p.vy = 2.6 + Math.random() * 3.2;
      p.vz = Math.sin(theta) * mag;
      p.gravity = 5.2;
      p.maxLife = 0.85 + Math.random() * 0.45;
      p.life = p.maxLife;
      p.baseScale = 1.0 + Math.random() * 0.7;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      const pMat = p.mesh.material as THREE.MeshBasicMaterial;
      pMat.color.setHex(palette[i % palette.length]);
      pMat.opacity = 1;
    }
  }

  function setLandingMarker(
    visible: boolean,
    x = 0,
    y = 0.02,
    z = 0,
    urgency = 0,
  ) {
    markerGroup.visible = visible;
    if (!visible) return;
    markerGroup.position.set(x, y, z);
    markerUrgency = Math.max(0, Math.min(1, urgency));
  }

  function update(dt: number, timeSec: number) {
    for (const p of particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 9;
      const frac = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.baseScale * frac);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = frac;
    }

    for (const r of rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      const eased = 1 - (1 - prog) * (1 - prog);
      r.mesh.scale.setScalar(
        r.startScale + (r.endScale - r.startScale) * eased,
      );
      (r.mesh.material as THREE.MeshBasicMaterial).opacity =
        (1 - prog) * 0.85;
    }

    if (markerGroup.visible) {
      const pulse = 1 + Math.sin(timeSec * 10) * 0.08;
      outerRing.scale.setScalar(pulse * (1.15 - markerUrgency * 0.25));
      innerDisc.scale.setScalar(0.55 + markerUrgency * 0.55);
      const color = markerUrgency > 0.7 ? 0xfbbf24 : 0x38bdf8;
      outerRingMat.color.setHex(color);
      innerDiscMat.color.setHex(color);
      outerRingMat.opacity = 0.45 + markerUrgency * 0.45;
      innerDiscMat.opacity = 0.14 + markerUrgency * 0.22;
    }
  }

  function dispose() {
    trailGeo.dispose();
    particleGeo.dispose();
    ringGeo.dispose();
    outerRing.geometry.dispose();
    innerDisc.geometry.dispose();
    outerRingMat.dispose();
    innerDiscMat.dispose();
    for (const m of trailMeshes) (m.material as THREE.Material).dispose();
    for (const p of particles) (p.mesh.material as THREE.Material).dispose();
    for (const r of rings) (r.mesh.material as THREE.Material).dispose();
    scene.remove(root);
  }

  return {
    pushTrail,
    clearTrail,
    spawnHitBurst,
    spawnCelebration,
    setLandingMarker,
    update,
    dispose,
  };
}
