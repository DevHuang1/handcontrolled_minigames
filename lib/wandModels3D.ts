import * as THREE from "three";
import { createHuman } from "./avatarModels3D";

export type WizardSide = "player" | "opponent";

export type OrnateWandHandle = {
  group: THREE.Group;
  tip: THREE.Object3D;
  tipLight: THREE.PointLight;
  setSpellTint: (hex: number, boost?: number) => void;
  update: (dt: number, nowSec: number) => void;
};

export type WizardDuelistHandle = {
  rig: THREE.Group;
  wand: OrnateWandHandle;
  shoulder: THREE.Object3D;
  hand: THREE.Group;
  armMesh: THREE.Mesh;
  idle: {
    torso: THREE.Object3D;
    head: THREE.Object3D;
    eyeL: THREE.Object3D;
    eyeR: THREE.Object3D;
  };
  update: (dt: number, nowSec: number) => void;
};

export type WandSanctumHandle = {
  group: THREE.Group;
  update: (dt: number, nowSec: number) => void;
  dispose: () => void;
};

/**
 * Procedural 1024x1024 Grand Arcane Magic Circle CanvasTexture for the dueling dais.
 */
function createArcaneFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const cx = size / 2;
  const cy = size / 2;

  // Deep obsidian radial stone base
  const bg = ctx.createRadialGradient(cx, cy, 24, cx, cy, size * 0.5);
  bg.addColorStop(0, "#1d1738");
  bg.addColorStop(0.45, "#120e24");
  bg.addColorStop(0.85, "#0b0917");
  bg.addColorStop(1, "#07050f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle radial stonework spokes
  ctx.strokeStyle = "rgba(129, 140, 248, 0.14)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 90, cy + Math.sin(a) * 90);
    ctx.lineTo(cx + Math.cos(a) * 485, cy + Math.sin(a) * 485);
    ctx.stroke();
  }

  // Concentric gilded & luminous arcane rings
  const ringSpecs = [
    { r: 472, w: 6, color: "rgba(167, 139, 250, 0.65)" },
    { r: 446, w: 2.5, color: "rgba(56, 189, 248, 0.45)" },
    { r: 382, w: 4, color: "rgba(251, 191, 36, 0.42)" },
    { r: 356, w: 1.5, color: "rgba(167, 139, 250, 0.35)" },
    { r: 245, w: 3.5, color: "rgba(56, 189, 248, 0.45)" },
    { r: 155, w: 2.5, color: "rgba(244, 114, 182, 0.45)" },
    { r: 86, w: 3, color: "rgba(251, 191, 36, 0.55)" },
  ];
  for (const ring of ringSpecs) {
    ctx.beginPath();
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = ring.w;
    ctx.stroke();
  }

  // Inscribed 8-pointed arcane star (two offset squares)
  ctx.save();
  ctx.translate(cx, cy);
  for (const rot of [0, Math.PI / 4]) {
    ctx.save();
    ctx.rotate(rot);
    ctx.strokeStyle = "rgba(129, 140, 248, 0.42)";
    ctx.lineWidth = 3;
    const s = 266;
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.restore();
  }
  ctx.restore();

  // Inner hexagram (two opposing equilateral triangles)
  for (const rot of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i < 3; i += 1) {
      const a = rot + (i / 3) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(a) * 242;
      const y = cy + Math.sin(a) * 242;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.36)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Stylized geometric rune notches around the outer band
  ctx.strokeStyle = "rgba(251, 191, 36, 0.58)";
  ctx.lineWidth = 3;
  const runeCount = 32;
  for (let i = 0; i < runeCount; i += 1) {
    const a = (i / runeCount) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 414, cy + Math.sin(a) * 414);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    if (i % 4 === 0) {
      ctx.moveTo(0, -14);
      ctx.lineTo(9, 0);
      ctx.lineTo(0, 14);
      ctx.lineTo(-9, 0);
      ctx.closePath();
    } else if (i % 4 === 1) {
      ctx.moveTo(-7, -12);
      ctx.lineTo(0, 12);
      ctx.lineTo(7, -12);
    } else if (i % 4 === 2) {
      ctx.moveTo(0, -13);
      ctx.lineTo(0, 13);
      ctx.moveTo(-8, -4);
      ctx.lineTo(8, -4);
      ctx.moveTo(-6, 5);
      ctx.lineTo(6, 5);
    } else {
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Center dueling lane line
  ctx.strokeStyle = "rgba(196, 181, 253, 0.22)";
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cx, cy - 350);
  ctx.lineTo(cx, cy + 350);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds an ornate carved 3D arcane wand with helical metallic filigree,
 * pommel gemstone, flared pronged collar, levitating faceted crystal core,
 * counter-rotating gyroscopic rune rings, and a dynamic spell-tinted PointLight.
 */
export function createOrnateWand(side: WizardSide): OrnateWandHandle {
  const isPlayer = side === "player";
  const baseTint = isPlayer ? 0x38bdf8 : 0xe879f9;
  const accentMetal = isPlayer ? 0xfbbf24 : 0xc084fc;
  const woodColor = isPlayer ? 0x3b2316 : 0x1b1326;

  const group = new THREE.Group();

  const woodMat = new THREE.MeshPhysicalMaterial({
    color: woodColor,
    roughness: 0.45,
    metalness: 0.08,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: accentMetal,
    roughness: 0.22,
    metalness: 0.88,
  });
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    emissive: baseTint,
    emissiveIntensity: 2.2,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 1.0,
    transmission: 0.25,
  });
  const ringGlowMat = new THREE.MeshStandardMaterial({
    color: baseTint,
    emissive: baseTint,
    emissiveIntensity: 1.7,
    roughness: 0.2,
    metalness: 0.4,
  });

  // 1. Sculpted tapered ergonomic wand shaft (LatheGeometry rotated along -Z)
  const lathePts = [
    new THREE.Vector2(0.0, 0.06),
    new THREE.Vector2(0.036, 0.04),
    new THREE.Vector2(0.028, -0.02),
    new THREE.Vector2(0.034, -0.14),
    new THREE.Vector2(0.027, -0.26),
    new THREE.Vector2(0.024, -0.45),
    new THREE.Vector2(0.019, -0.72),
    new THREE.Vector2(0.014, -0.9),
    new THREE.Vector2(0.0, -0.92),
  ];
  const shaftGeo = new THREE.LatheGeometry(lathePts, 18);
  shaftGeo.rotateX(-Math.PI / 2);
  const shaft = new THREE.Mesh(shaftGeo, woodMat);
  group.add(shaft);

  // 2. Pommel faceted gem + metallic collar
  const pommelGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.032, 0),
    crystalMat,
  );
  pommelGem.position.z = 0.075;
  const pommelCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.033, 0.008, 8, 18),
    metalMat,
  );
  pommelCollar.position.z = 0.04;
  group.add(pommelGem, pommelCollar);

  // 3. Flared ornate handguard & grip bands
  const handguard = new THREE.Mesh(
    new THREE.TorusGeometry(0.046, 0.01, 10, 20),
    metalMat,
  );
  handguard.position.z = -0.24;
  group.add(handguard);

  // 4. Helical metallic filigree spiraling around the shaft
  const helixPoints: THREE.Vector3[] = [];
  const helixSamples = 36;
  for (let i = 0; i <= helixSamples; i += 1) {
    const t = i / helixSamples;
    const angle = t * Math.PI * 2 * 3.2;
    const z = -0.26 - t * 0.56;
    const r = THREE.MathUtils.lerp(0.03, 0.018, t);
    helixPoints.push(
      new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, z),
    );
  }
  const helixCurve = new THREE.CatmullRomCurve3(helixPoints);
  const filigree = new THREE.Mesh(
    new THREE.TubeGeometry(helixCurve, 36, 0.0045, 6, false),
    metalMat,
  );
  group.add(filigree);

  // 5. Crown prongs cradling the levitating crystal focal tip
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const prong = new THREE.Mesh(
      new THREE.ConeGeometry(0.008, 0.11, 6),
      metalMat,
    );
    prong.position.set(Math.cos(a) * 0.03, Math.sin(a) * 0.03, -0.92);
    prong.rotation.x = -Math.PI / 2;
    prong.rotation.z = a;
    prong.rotation.y = 0.25;
    group.add(prong);
  }

  // 6. Tip assembly: levitating faceted crystal + 2 counter-rotating rune rings + light
  const tip = new THREE.Group();
  tip.position.set(0, 0, -1.02);

  const crystalCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.068, 0),
    crystalMat,
  );
  crystalCore.scale.set(0.82, 0.82, 1.38);

  const gyroOuter = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.008, 8, 28),
    ringGlowMat,
  );
  const gyroInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.006, 8, 24),
    metalMat,
  );
  gyroInner.rotation.x = Math.PI / 2;

  const tipLight = new THREE.PointLight(baseTint, 4.5, 5.5, 2);
  tip.add(crystalCore, gyroOuter, gyroInner, tipLight);
  group.add(tip);

  const targetColor = new THREE.Color(baseTint);
  const currentColor = new THREE.Color(baseTint);
  let targetBoost = 1.0;
  let currentBoost = 1.0;

  function setSpellTint(hex: number, boost = 1.0) {
    targetColor.setHex(hex);
    targetBoost = boost;
  }

  function update(dt: number, nowSec: number) {
    const lerpAlpha = 1 - Math.exp(-8 * dt);
    currentColor.lerp(targetColor, lerpAlpha);
    currentBoost = THREE.MathUtils.lerp(currentBoost, targetBoost, lerpAlpha);

    crystalMat.emissive.copy(currentColor);
    crystalMat.emissiveIntensity =
      (1.8 + Math.sin(nowSec * 4.5) * 0.35) * currentBoost;
    ringGlowMat.color.copy(currentColor);
    ringGlowMat.emissive.copy(currentColor);
    ringGlowMat.emissiveIntensity = 1.5 * currentBoost;
    tipLight.color.copy(currentColor);
    tipLight.intensity = (3.8 + Math.sin(nowSec * 5.2) * 0.6) * currentBoost;

    crystalCore.rotation.z += dt * 2.2 * currentBoost;
    crystalCore.rotation.x = Math.sin(nowSec * 2.6) * 0.22;
    gyroOuter.rotation.x += dt * 1.9 * currentBoost;
    gyroOuter.rotation.y += dt * 1.3 * currentBoost;
    gyroInner.rotation.y -= dt * 2.4 * currentBoost;
    gyroInner.rotation.z += dt * 1.5 * currentBoost;
  }

  return { group, tip, tipLight, setSpellTint, update };
}

/**
 * Builds an upgraded 3D Arcane Wizard Duelist with sculpted wizard mantle,
 * gilded rune pauldrons, pointed archmage hat (player) or horned obsidian
 * sorcerer crown (opponent), floating orbiting arcane halo behind the shoulders,
 * and an ornate wand attached to the articulated casting hand.
 */
export function createWizardDuelist(side: WizardSide): WizardDuelistHandle {
  const isPlayer = side === "player";
  const rig = createHuman(isPlayer ? "scholar" : "cyber");

  const robePrimary = isPlayer ? 0x162447 : 0x26102d;
  const robeInner = isPlayer ? 0x0d1730 : 0x17081c;
  const trimGold = isPlayer ? 0xfbbf24 : 0xd946ef;
  const runeGlow = isPlayer ? 0x38bdf8 : 0xf43f5e;

  const robeMat = new THREE.MeshPhysicalMaterial({
    color: robePrimary,
    roughness: 0.72,
    metalness: 0.08,
    sheen: 0.55,
    sheenColor: new THREE.Color(isPlayer ? 0x60a5fa : 0xe879f9),
    sheenRoughness: 0.55,
    side: THREE.DoubleSide,
  });
  const robeDarkMat = new THREE.MeshStandardMaterial({
    color: robeInner,
    roughness: 0.8,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: trimGold,
    roughness: 0.24,
    metalness: 0.86,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: runeGlow,
    emissive: runeGlow,
    emissiveIntensity: 1.6,
    roughness: 0.18,
  });

  const idle = rig.userData.idle as {
    torso: THREE.Object3D;
    head: THREE.Object3D;
    eyeL: THREE.Object3D;
    eyeR: THREE.Object3D;
  };
  const shoulder = rig.userData.shoulder as THREE.Object3D;
  const hand = rig.userData.hand as THREE.Group;
  const armMesh = rig.userData.armMesh as THREE.Mesh;

  // 1. Flowing wizard robe skirt around lower body
  const skirtGeo = new THREE.CylinderGeometry(0.36, 0.54, 0.94, 24, 1, true);
  const skirt = new THREE.Mesh(skirtGeo, robeMat);
  skirt.position.set(0, 0.52, 0.02);
  const skirtHem = new THREE.Mesh(
    new THREE.TorusGeometry(0.54, 0.018, 8, 32),
    goldMat,
  );
  skirtHem.rotation.x = Math.PI / 2;
  skirtHem.position.set(0, 0.06, 0.02);
  rig.add(skirt, skirtHem);

  // 2. Draped Arcane Shoulder Mantle + High Collar + Front Rune Stole (attached to torso)
  const mantleGeo = new THREE.CylinderGeometry(0.24, 0.54, 0.34, 24, 1, true);
  const mantle = new THREE.Mesh(mantleGeo, robeMat);
  mantle.position.set(0, 0.64, 0.01);
  const mantleTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.535, 0.016, 8, 32),
    goldMat,
  );
  mantleTrim.rotation.x = Math.PI / 2;
  mantleTrim.position.set(0, 0.48, 0.01);

  // Sculpted back cape billowing slightly behind the wizard (+Z in rig local space)
  const capeGeo = new THREE.CylinderGeometry(
    0.34,
    0.58,
    1.15,
    18,
    1,
    true,
    -Math.PI * 0.38,
    Math.PI * 0.76,
  );
  const cape = new THREE.Mesh(capeGeo, robeDarkMat);
  cape.position.set(0, 0.14, 0.14);
  cape.rotation.x = 0.14;

  // High arcane collar rising behind the neck
  const highCollarGeo = new THREE.CylinderGeometry(
    0.26,
    0.2,
    0.22,
    18,
    1,
    true,
    -Math.PI * 0.42,
    Math.PI * 0.84,
  );
  const highCollar = new THREE.Mesh(highCollarGeo, robeMat);
  highCollar.position.set(0, 0.88, 0.04);
  const collarGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.045, 0),
    glowMat,
  );
  collarGem.position.set(0, 0.74, -0.25);

  // Sculpted glowing rune pauldrons on both shoulders
  for (const s of [-1, 1] as const) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      robeMat,
    );
    pauldron.scale.set(1.05, 0.68, 1.15);
    pauldron.rotation.z = -s * 0.35;
    pauldron.position.set(s * 0.47, 0.68, 0);

    const pauldronRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.175, 0.012, 8, 22),
      goldMat,
    );
    pauldronRim.rotation.x = Math.PI / 2;
    pauldronRim.rotation.y = s * 0.35;
    pauldronRim.position.set(s * 0.47, 0.65, 0);

    const pauldronGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.032, 0),
      glowMat,
    );
    pauldronGem.position.set(s * 0.55, 0.72, -0.02);

    idle.torso.add(pauldron, pauldronRim, pauldronGem);
  }

  idle.torso.add(mantle, mantleTrim, cape, highCollar, collarGem);

  // 3. Headgear (attached to head): Archmage Pointed Hat vs. Obsidian Sorcerer Crown
  if (isPlayer) {
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.22, 0.02);
    hatGroup.rotation.x = -0.08;

    const brimGeo = new THREE.CylinderGeometry(0.24, 0.44, 0.045, 28);
    const brim = new THREE.Mesh(brimGeo, robeMat);
    const brimRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.012, 8, 32),
      goldMat,
    );
    brimRim.rotation.x = Math.PI / 2;
    brimRim.position.y = -0.02;

    const hatBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.242, 0.065, 24),
      goldMat,
    );
    hatBand.position.y = 0.045;

    const spireLower = new THREE.Mesh(
      new THREE.ConeGeometry(0.23, 0.46, 22),
      robeMat,
    );
    spireLower.position.set(0, 0.26, 0.02);
    spireLower.rotation.x = 0.14;

    const spireTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.095, 0.28, 16),
      robeMat,
    );
    spireTip.position.set(0, 0.51, 0.12);
    spireTip.rotation.x = 0.55;

    const hatGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.04, 0),
      glowMat,
    );
    hatGem.position.set(0, 0.06, -0.245);

    hatGroup.add(brim, brimRim, hatBand, spireLower, spireTip, hatGem);
    idle.head.add(hatGroup);
  } else {
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.18, 0.0);

    const circlet = new THREE.Mesh(
      new THREE.TorusGeometry(0.235, 0.018, 10, 28),
      goldMat,
    );
    circlet.rotation.x = Math.PI / 2;
    crownGroup.add(circlet);

    // Swept obsidian sorcerer horns
    for (const s of [-1, 1] as const) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.17, 0.02, -0.14),
        new THREE.Vector3(s * 0.28, 0.18, -0.06),
        new THREE.Vector3(s * 0.24, 0.38, 0.04),
      ]);
      const horn = new THREE.Mesh(
        new THREE.TubeGeometry(hornCurve, 14, 0.024, 8, false),
        goldMat,
      );
      crownGroup.add(horn);
    }

    // Floating dark-crimson crystal hovering above the brow
    const crownCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.052, 0),
      glowMat,
    );
    crownCrystal.scale.set(0.75, 1.35, 0.75);
    crownCrystal.position.set(0, 0.22, -0.16);
    crownGroup.add(crownCrystal);
    idle.head.add(crownGroup);
  }

  // 4. Floating Orbiting Arcane Halo behind the wizard's shoulders
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.68, 0.42);

  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.012, 8, 40),
    goldMat,
  );
  const haloInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.008, 6, 6),
    glowMat,
  );
  haloGroup.add(haloOuter, haloInner);

  const haloOrbs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.036, 0),
      glowMat,
    );
    orb.position.set(Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0);
    haloOuter.add(orb);
    haloOrbs.push(orb);
  }
  idle.torso.add(haloGroup);

  // 5. Attach Ornate Wand to the wizard's casting hand
  const wand = createOrnateWand(side);
  hand.add(wand.group);

  rig.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  function update(dt: number, nowSec: number) {
    wand.update(dt, nowSec);
    haloOuter.rotation.z += dt * (isPlayer ? 0.45 : -0.45);
    haloInner.rotation.z -= dt * (isPlayer ? 0.7 : -0.7);
    haloGroup.position.y = 0.68 + Math.sin(nowSec * 2.1) * 0.035;
    for (const orb of haloOrbs) {
      orb.rotation.y += dt * 2.0;
    }
  }

  return {
    rig,
    wand,
    shoulder,
    hand,
    armMesh,
    idle,
    update,
  };
}

/**
 * Builds the upgraded Arcane Sanctum 3D Arena:
 * - Multi-tiered obsidian & gold-inlaid dueling dais with high-res Magic Circle
 * - Two illuminated dueling pedestals for Player & Opponent
 * - 6 hovering crystal obelisks around the perimeter
 * - 4 flickering arcane braziers along the flanks
 * - Slowly rotating overhead golden astrolabe rings
 */
export function createWandSanctum(scene: THREE.Scene): WandSanctumHandle {
  const group = new THREE.Group();
  group.name = "wand-sanctum";
  scene.add(group);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  const floorTex = createArcaneFloorTexture();
  if (floorTex) ownedTexs.push(floorTex);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x161229,
    roughness: 0.76,
    metalness: 0.22,
  });
  const daisTopMat = new THREE.MeshStandardMaterial({
    color: floorTex ? 0xffffff : 0x1a1432,
    ...(floorTex ? { map: floorTex } : {}),
    roughness: 0.58,
    metalness: 0.28,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    roughness: 0.28,
    metalness: 0.85,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const magentaGlowMat = new THREE.MeshStandardMaterial({
    color: 0xe879f9,
    emissive: 0xc026d3,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const violetGlowMat = new THREE.MeshStandardMaterial({
    color: 0xa78bfa,
    emissive: 0x7c3aed,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });
  ownedMats.push(
    stoneMat,
    daisTopMat,
    goldMat,
    cyanGlowMat,
    magentaGlowMat,
    violetGlowMat,
  );

  // 1. Multi-tiered dueling dais
  const lowerStepGeo = new THREE.CylinderGeometry(9.6, 10.2, 0.28, 64);
  const upperDaisGeo = new THREE.CylinderGeometry(8.9, 9.25, 0.22, 64);
  const magicDiskGeo = new THREE.CircleGeometry(8.85, 64);
  const outerRimGeo = new THREE.TorusGeometry(8.92, 0.075, 12, 80);
  const innerRuneRingGeo = new THREE.TorusGeometry(7.2, 0.032, 8, 80);
  ownedGeos.push(
    lowerStepGeo,
    upperDaisGeo,
    magicDiskGeo,
    outerRimGeo,
    innerRuneRingGeo,
  );

  const lowerStep = new THREE.Mesh(lowerStepGeo, stoneMat);
  lowerStep.position.y = -0.34;
  lowerStep.receiveShadow = true;

  const upperDais = new THREE.Mesh(upperDaisGeo, stoneMat);
  upperDais.position.y = -0.11;
  upperDais.receiveShadow = true;

  const magicDisk = new THREE.Mesh(magicDiskGeo, daisTopMat);
  magicDisk.rotation.x = -Math.PI / 2;
  magicDisk.position.y = 0.005;
  magicDisk.receiveShadow = true;

  const outerRim = new THREE.Mesh(outerRimGeo, goldMat);
  outerRim.rotation.x = Math.PI / 2;
  outerRim.position.y = 0.01;

  const innerRuneRing = new THREE.Mesh(innerRuneRingGeo, violetGlowMat);
  innerRuneRing.rotation.x = Math.PI / 2;
  innerRuneRing.position.y = 0.016;

  group.add(lowerStep, upperDais, magicDisk, outerRim, innerRuneRing);

  // 2. Sculpted Dueling Pedestals for Player (z=+4.7) and Opponent (z=-4.7)
  const pedGeo = new THREE.CylinderGeometry(1.18, 1.38, 0.1, 32);
  const pedRingGeo = new THREE.TorusGeometry(1.22, 0.026, 8, 36);
  ownedGeos.push(pedGeo, pedRingGeo);

  for (const [z, mat] of [
    [4.7, cyanGlowMat],
    [-4.7, magentaGlowMat],
  ] as const) {
    const ped = new THREE.Mesh(pedGeo, stoneMat);
    ped.position.set(0, -0.04, z);
    ped.receiveShadow = true;
    const pedRing = new THREE.Mesh(pedRingGeo, mat);
    pedRing.rotation.x = Math.PI / 2;
    pedRing.position.set(0, 0.02, z);
    group.add(ped, pedRing);
  }

  // 3. Six Hovering Crystal Obelisks around the sanctum perimeter
  const obeliskBodyGeo = new THREE.CylinderGeometry(0.22, 0.36, 2.4, 6);
  const obeliskBandGeo = new THREE.TorusGeometry(0.28, 0.025, 6, 6);
  const crystalGeo = new THREE.OctahedronGeometry(0.28, 0);
  ownedGeos.push(obeliskBodyGeo, obeliskBandGeo, crystalGeo);

  const obelisks: {
    root: THREE.Group;
    crystal: THREE.Mesh;
    baseY: number;
    phase: number;
  }[] = [];

  for (let i = 0; i < 6; i += 1) {
    // Offset angles so none block the center camera view
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const radius = 8.45;
    const root = new THREE.Group();
    const baseY = 1.65 + (i % 2) * 0.35;
    root.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
    root.lookAt(0, baseY, 0);

    const body = new THREE.Mesh(obeliskBodyGeo, stoneMat);
    body.castShadow = true;
    const bandMat = i % 2 === 0 ? cyanGlowMat : magentaGlowMat;
    const bandA = new THREE.Mesh(obeliskBandGeo, bandMat);
    bandA.rotation.x = Math.PI / 2;
    bandA.position.y = 0.45;
    const bandB = new THREE.Mesh(obeliskBandGeo, goldMat);
    bandB.rotation.x = Math.PI / 2;
    bandB.position.y = -0.35;

    const crystal = new THREE.Mesh(crystalGeo, bandMat);
    crystal.scale.set(0.8, 1.55, 0.8);
    crystal.position.y = 1.65;

    root.add(body, bandA, bandB, crystal);
    group.add(root);
    obelisks.push({ root, crystal, baseY, phase: i * 1.05 });
  }

  // 4. Four Arcane Braziers along the arena flanks with flickering flames
  const brazierStandGeo = new THREE.CylinderGeometry(0.18, 0.34, 1.15, 10);
  const brazierBowlGeo = new THREE.CylinderGeometry(0.42, 0.2, 0.28, 12);
  const flameOuterGeo = new THREE.ConeGeometry(0.24, 0.72, 10);
  const flameCoreGeo = new THREE.ConeGeometry(0.12, 0.45, 8);
  ownedGeos.push(
    brazierStandGeo,
    brazierBowlGeo,
    flameOuterGeo,
    flameCoreGeo,
  );

  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(flameOuterMat, flameCoreMat);

  const flames: { outer: THREE.Mesh; core: THREE.Mesh; phase: number }[] = [];
  const brazierCoords: [number, number][] = [
    [-5.6, 2.8],
    [5.6, 2.8],
    [-5.6, -2.8],
    [5.6, -2.8],
  ];
  brazierCoords.forEach(([x, z], idx) => {
    const stand = new THREE.Mesh(brazierStandGeo, stoneMat);
    stand.position.set(x, 0.56, z);
    stand.castShadow = true;
    const bowl = new THREE.Mesh(brazierBowlGeo, goldMat);
    bowl.position.set(x, 1.24, z);
    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    outer.position.set(x, 1.68, z);
    const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    core.position.set(x, 1.56, z);
    group.add(stand, bowl, outer, core);
    flames.push({ outer, core, phase: idx * 1.7 });
  });

  // 5. Overhead Rotating Arcane Astrolabe
  const astroGroup = new THREE.Group();
  astroGroup.position.set(0, 7.6, 0);
  const astroRingAGeo = new THREE.TorusGeometry(6.8, 0.045, 8, 72);
  const astroRingBGeo = new THREE.TorusGeometry(5.6, 0.032, 8, 64);
  ownedGeos.push(astroRingAGeo, astroRingBGeo);

  const astroRingA = new THREE.Mesh(astroRingAGeo, goldMat);
  astroRingA.rotation.x = Math.PI / 2 + 0.16;
  const astroRingB = new THREE.Mesh(astroRingBGeo, violetGlowMat);
  astroRingB.rotation.x = Math.PI / 2 - 0.22;
  astroGroup.add(astroRingA, astroRingB);
  group.add(astroGroup);

  function update(dt: number, nowSec: number) {
    innerRuneRing.rotation.z += dt * 0.14;
    astroRingA.rotation.z += dt * 0.08;
    astroRingB.rotation.z -= dt * 0.13;
    astroRingB.rotation.y += dt * 0.05;

    for (const ob of obelisks) {
      ob.root.position.y = ob.baseY + Math.sin(nowSec * 1.25 + ob.phase) * 0.22;
      ob.crystal.rotation.y += dt * 1.1;
      ob.crystal.position.y = 1.68 + Math.sin(nowSec * 2.4 + ob.phase) * 0.09;
    }

    for (const fl of flames) {
      const flicker = 0.88 + Math.sin(nowSec * 11 + fl.phase) * 0.14 + Math.cos(nowSec * 17 + fl.phase) * 0.08;
      fl.outer.scale.set(1, flicker, 1);
      fl.core.scale.set(1, 0.9 + (flicker - 0.88) * 0.8, 1);
      fl.outer.rotation.y += dt * 1.8;
    }
  }

  function dispose() {
    scene.remove(group);
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTexs) t.dispose();
  }

  return { group, update, dispose };
}
