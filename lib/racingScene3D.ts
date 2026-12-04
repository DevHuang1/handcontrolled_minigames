import * as THREE from "three";
import { createStudioFloorTexture } from "./arenaEnvironment3D";
import {
  RACE_TRACKS,
  trackCenter,
  trackCurvatureAt,
  trackOffset,
  trackTangent,
  type RaceTrackId,
} from "./racing";
import {
  resolveRaceEnv,
  type RaceEnvId,
  type RaceEnvTheme,
} from "./racingEnvironments";
import {
  getTrackRoadHeightAt,
  getTrackRoadPoseAt,
  loadFittedRaceMap,
  loadTrackMap,
} from "./racingMapGlb";

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createSkyTexture(theme: RaceEnvTheme): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, theme.skyTopCss);
  grad.addColorStop(0.52, theme.skyHorizonCss);
  grad.addColorStop(1, theme.groundBaseCss);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createOutdoorGroundTexture(
  theme: RaceEnvTheme,
  repeat = 28,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = theme.groundBaseCss;
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRandom(0x5e170);
  for (let i = 0; i < 1400; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 6.5;
    ctx.globalAlpha = 0.05 + rand() * 0.14;
    ctx.fillStyle = i % 4 === 0 ? "#ffffff" : theme.groundAccentCss;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Procedural tarmac texture with aggregate grain, rubber racing groove, and subtle seams. */
function createAsphaltTexture(
  theme: RaceEnvTheme,
  totalLength: number,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const base = new THREE.Color(theme.asphaltHex);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 256, 256);

  // Darker dual tire-rubber racing grooves along the middle lanes
  for (const cx of [92, 164]) {
    const groove = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
    groove.addColorStop(0, "rgba(0,0,0,0)");
    groove.addColorStop(0.5, "rgba(0,0,0,0.22)");
    groove.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = groove;
    ctx.fillRect(cx - 34, 0, 68, 256);
  }

  // Subtle shoulder weathering
  for (const edgeX of [0, 224]) {
    const edge = ctx.createLinearGradient(edgeX, 0, edgeX + 32, 0);
    edge.addColorStop(0, edgeX === 0 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0)");
    edge.addColorStop(1, edgeX === 0 ? "rgba(0,0,0,0)" : "rgba(255,255,255,0.06)");
    ctx.fillStyle = edge;
    ctx.fillRect(edgeX, 0, 32, 256);
  }

  // Fine asphalt mineral aggregate speckles
  const rand = seededRandom(0x9a5f417);
  for (let i = 0; i < 3200; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(255,255,255,${0.03 + rand() * 0.06})`
      : `rgba(0,0,0,${0.05 + rand() * 0.1})`;
    ctx.fillRect(x, y, 1.5, 2 + rand() * 2);
  }

  // Faint transverse tarmac expansion joints
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(0, 126, 256, 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, Math.max(40, Math.round(totalLength / 18)));
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Procedural high-contrast chevron texture for sharp corner warning boards. */
function createChevronTexture(
  primaryHex: number,
  secondaryHex: number,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const bg = new THREE.Color(secondaryHex);
  const fg = new THREE.Color(primaryHex);
  ctx.fillStyle = `#${bg.getHexString()}`;
  ctx.fillRect(0, 0, 128, 64);

  ctx.fillStyle = `#${fg.getHexString()}`;
  for (let i = -1; i < 4; i += 1) {
    const x = i * 42;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x + 42, 32);
    ctx.lineTo(x + 22, 64);
    ctx.lineTo(x, 64);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Subtle painted road-surface double-chevron arrow pointing toward canvas top (+Z after plane flip). */
function createRoadArrowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const drawChevron = (tipY: number, fillStyle: string) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(64, tipY);
    ctx.lineTo(112, tipY + 52);
    ctx.lineTo(95, tipY + 66);
    ctx.lineTo(64, tipY + 32);
    ctx.lineTo(33, tipY + 66);
    ctx.lineTo(16, tipY + 52);
    ctx.closePath();
    ctx.shadowColor = "rgba(2, 6, 23, 0.35)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.restore();
  };

  // Leading chevron slightly crisper than the trailing echo for instant direction read
  drawChevron(26, "rgba(224, 242, 254, 0.62)");
  drawChevron(96, "rgba(186, 230, 253, 0.34)");

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Subtle instanced road-surface direction chevrons along the racing centerline.
 * Spaced sparsely on straights and tighter through bends so turns and city
 * intersections are always easy to read without cluttering the track.
 */
function createRoadDirectionArrows(
  trackId: RaceTrackId,
  importedMap: boolean,
  disposables: THREE.Texture[],
): { mesh: THREE.InstancedMesh; updateHeights: () => void } | null {
  const trackMeta = RACE_TRACKS[trackId];
  const sprint = Boolean(trackMeta.sprint);
  const startAngle = sprint ? (trackMeta.startAngle ?? 0) : 0;
  const endAngle = sprint ? (trackMeta.finishAngle ?? Math.PI) : Math.PI * 2;
  const span = Math.max(0.01, endAngle - startAngle);
  const raceLength = Math.max(100, trackMeta.raceLength ?? trackMeta.totalLength);

  const marginMeters = 20;
  const marginAngle = (marginMeters / raceLength) * span;
  const minAngle = startAngle + marginAngle;
  const maxAngle = endAngle - marginAngle;
  if (!(maxAngle > minAngle)) return null;

  const placements: { angle: number; x: number; z: number; yaw: number }[] = [];
  const stepMeters = 4;
  const stepAngle = (stepMeters / raceLength) * span;
  let metersSinceLast = 999;

  for (let angle = minAngle; angle <= maxAngle; angle += stepAngle) {
    const curv = Math.abs(trackCurvatureAt(angle, trackId));
    const aheadCurv = Math.abs(
      trackCurvatureAt(Math.min(maxAngle, angle + stepAngle * 5), trackId),
    );
    const peakCurv = Math.max(curv, aheadCurv);
    const sharpTurn = peakCurv > 0.0135;
    const inTurn = peakCurv > 0.007;
    const spacing = sharpTurn ? 12 : inTurn ? 22 : 44;
    if (metersSinceLast < spacing) {
      metersSinceLast += stepMeters;
      continue;
    }
    metersSinceLast = 0;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    placements.push({
      angle,
      x: center.x,
      z: center.z,
      yaw: Math.atan2(tangent.x, tangent.z),
    });
  }

  if (placements.length === 0) return null;

  const arrowTex = createRoadArrowTexture();
  if (arrowTex) disposables.push(arrowTex);

  const width = Math.min(3.8, Math.max(2.4, trackMeta.halfWidth * 0.46));
  const length = width * 1.42;
  const geo = new THREE.PlaneGeometry(width, length);
  // Lay flat on XZ facing +Y up, with canvas top pointing along +Z (forward)
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);

  const mat = new THREE.MeshBasicMaterial({
    color: importedMap ? 0x38bdf8 : 0xffffff,
    map: arrowTex,
    transparent: true,
    opacity: importedMap ? 0.88 : 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const dummy = new THREE.Object3D();
  dummy.rotation.order = "YXZ";

  const updateHeights = () => {
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      if (importedMap) {
        const pose = getTrackRoadPoseAt(trackId, p.x, p.z, p.angle, p.yaw);
        dummy.position.set(p.x, pose.y + 0.09, p.z);
        dummy.rotation.set(pose.pitch, p.yaw, pose.roll);
      } else {
        dummy.position.set(p.x, 0.052, p.z);
        dummy.rotation.set(0, p.yaw, 0);
      }
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  updateHeights();
  return { mesh, updateHeights };
}

/** High-visibility glowing directional chevron board texture pointing left or right. */
function createDirectionalSignTexture(
  direction: "left" | "right",
  severe: boolean,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#050a18";
  ctx.fillRect(0, 0, 512, 192);

  // Glowing border frame
  const primary = severe ? "#facc15" : "#22d3ee";
  const accent = severe ? "#f97316" : "#38bdf8";
  ctx.strokeStyle = primary;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 176);

  // Triple large directional chevrons
  for (let i = 0; i < 3; i += 1) {
    const cx = 116 + i * 140;
    ctx.beginPath();
    if (direction === "left") {
      ctx.moveTo(cx + 42, 28);
      ctx.lineTo(cx - 26, 96);
      ctx.lineTo(cx + 42, 164);
      ctx.lineTo(cx + 2, 164);
      ctx.lineTo(cx - 66, 96);
      ctx.lineTo(cx + 2, 28);
    } else {
      ctx.moveTo(cx - 42, 28);
      ctx.lineTo(cx + 26, 96);
      ctx.lineTo(cx - 42, 164);
      ctx.lineTo(cx - 2, 164);
      ctx.lineTo(cx + 66, 96);
      ctx.lineTo(cx - 2, 28);
    }
    ctx.closePath();
    ctx.fillStyle = i === 1 ? "#ffffff" : i === 0 ? primary : accent;
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * High-visibility illuminated directional chevron boards and overhead turn
 * banners for sharp corners on imported city/stadium sprints (such as the
 * harsh left swirl before Cornerstone's finish line).
 */
function createImportedCornerArrows(
  trackId: RaceTrackId,
  disposables: THREE.Texture[],
): { group: THREE.Group; updateHeights: () => void } | null {
  const trackMeta = RACE_TRACKS[trackId];
  if (!trackMeta.sprint) return null;
  const startAngle = trackMeta.startAngle ?? 0;
  const endAngle = trackMeta.finishAngle ?? Math.PI;
  const span = Math.max(0.01, endAngle - startAngle);
  const raceLength = Math.max(100, trackMeta.raceLength ?? trackMeta.totalLength);
  const stepMeters = 5;
  const stepAngle = (stepMeters / raceLength) * span;
  const halfWidth = trackMeta.halfWidth;

  type SignPlacement = {
    angle: number;
    x: number;
    z: number;
    yaw: number;
    direction: "left" | "right";
    severe: boolean;
    overhead: boolean;
  };
  const placements: SignPlacement[] = [];
  let metersSinceSide = 999;
  let metersSinceOverhead = 999;

  for (
    let angle = startAngle + (25 / raceLength) * span;
    angle <= endAngle - (12 / raceLength) * span;
    angle += stepAngle
  ) {
    const curv = trackCurvatureAt(angle, trackId);
    const aheadCurv = trackCurvatureAt(
      Math.min(endAngle, angle + stepAngle * 4),
      trackId,
    );
    const dominant =
      Math.abs(aheadCurv) > Math.abs(curv) ? aheadCurv : curv;
    const absCurv = Math.abs(dominant);
    metersSinceSide += stepMeters;
    metersSinceOverhead += stepMeters;
    if (absCurv < 0.0115) continue;

    const severe = absCurv > 0.016;
    const direction: "left" | "right" = dominant > 0 ? "left" : "right";
    const outsideSign = dominant > 0 ? -1 : 1;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;

    // Outer-wall glowing chevron boards facing oncoming drivers
    const sideSpacing = severe ? 11 : 18;
    if (metersSinceSide >= sideSpacing) {
      metersSinceSide = 0;
      const lat = outsideSign * (halfWidth + 1.15);
      const bx = center.x + nx * lat;
      const bz = center.z + nz * lat;
      const faceX = -tangent.x * 0.78 - nx * outsideSign * 0.62;
      const faceZ = -tangent.z * 0.78 - nz * outsideSign * 0.62;
      placements.push({
        angle,
        x: bx,
        z: bz,
        yaw: Math.atan2(faceX, faceZ),
        direction,
        severe,
        overhead: false,
      });
    }

    // Overhead glowing directional banner at entry & apex of harsh turns/swirls
    if (severe && metersSinceOverhead >= 26) {
      metersSinceOverhead = 0;
      placements.push({
        angle,
        x: center.x,
        z: center.z,
        yaw: Math.atan2(-tangent.x, -tangent.z),
        direction,
        severe: true,
        overhead: true,
      });
    }
  }

  if (placements.length === 0) return null;

  const group = new THREE.Group();
  const texLeftStd = createDirectionalSignTexture("left", false);
  const texRightStd = createDirectionalSignTexture("right", false);
  const texLeftSev = createDirectionalSignTexture("left", true);
  const texRightSev = createDirectionalSignTexture("right", true);
  for (const t of [texLeftStd, texRightStd, texLeftSev, texRightSev]) {
    if (t) disposables.push(t);
  }

  const matFor = (dir: "left" | "right", sev: boolean) =>
    new THREE.MeshBasicMaterial({
      map:
        dir === "left"
          ? sev
            ? texLeftSev
            : texLeftStd
          : sev
            ? texRightSev
            : texRightStd,
      side: THREE.DoubleSide,
    });
  const mats = {
    leftStd: matFor("left", false),
    rightStd: matFor("right", false),
    leftSev: matFor("left", true),
    rightSev: matFor("right", true),
  };
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.7,
    roughness: 0.35,
  });

  const sideBoardGeo = new THREE.PlaneGeometry(4.4, 1.75);
  const overheadBoardGeo = new THREE.PlaneGeometry(5.6, 1.85);
  const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 2.6, 6);

  const entries: { obj: THREE.Object3D; angle: number; yOffset: number }[] = [];

  for (const p of placements) {
    const holder = new THREE.Group();
    const mat =
      p.direction === "left"
        ? p.severe
          ? mats.leftSev
          : mats.leftStd
        : p.severe
          ? mats.rightSev
          : mats.rightStd;
    if (p.overhead) {
      const board = new THREE.Mesh(overheadBoardGeo, mat);
      holder.add(board);
      holder.position.set(p.x, 4.35, p.z);
      holder.rotation.y = p.yaw;
      group.add(holder);
      entries.push({ obj: holder, angle: p.angle, yOffset: 4.35 });
    } else {
      const board = new THREE.Mesh(sideBoardGeo, mat);
      board.position.y = 2.1;
      const postL = new THREE.Mesh(postGeo, postMat);
      postL.position.set(-1.3, 1.1, -0.06);
      const postR = new THREE.Mesh(postGeo, postMat);
      postR.position.set(1.3, 1.1, -0.06);
      holder.add(board, postL, postR);
      holder.position.set(p.x, 0, p.z);
      holder.rotation.y = p.yaw;
      group.add(holder);
      entries.push({ obj: holder, angle: p.angle, yOffset: 0 });
    }
  }

  const updateHeights = () => {
    for (const e of entries) {
      const y = getTrackRoadHeightAt(trackId, e.angle);
      e.obj.position.y = y + e.yOffset;
    }
  };
  updateHeights();
  return { group, updateHeights };
}

/** Procedural lit window-grid facade texture for Midnight Neon skyscrapers. */
function createSkyscraperTexture(
  accentHex: number,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#080d1a";
  ctx.fillRect(0, 0, 128, 256);

  const rand = seededRandom(accentHex ^ 0x13579);
  const accent = `#${new THREE.Color(accentHex).getHexString()}`;
  for (let row = 0; row < 28; row += 1) {
    for (let col = 0; col < 10; col += 1) {
      if (rand() < 0.38) continue;
      const roll = rand();
      ctx.fillStyle =
        roll < 0.16 ? accent : roll < 0.5 ? "#bae6fd" : "#fde68a";
      ctx.globalAlpha = 0.35 + rand() * 0.55;
      ctx.fillRect(6 + col * 12, 5 + row * 9, 7, 4.5);
    }
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Procedural rippled water texture for Emerald Coast ocean bay. */
function createOceanTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#0284c7";
  ctx.fillRect(0, 0, 256, 256);
  const rand = seededRandom(0x0cea4);
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 10 + rand() * 26;
    ctx.fillStyle = i % 2 === 0 ? "rgba(186,230,253,0.18)" : "rgba(3,105,161,0.22)";
    ctx.fillRect(x, y, w, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(36, 36);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTrackBand(
  trackId: RaceTrackId,
  offset: number,
  width: number,
  y: number,
  material: THREE.Material,
  segments: number,
): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const frac = i / segments;
    const angle = frac * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    for (const side of [-1, 1]) {
      const lateral = offset + side * width * 0.5;
      positions.push(center.x + nx * lateral, y, center.z + nz * lateral);
      uvs.push(side === -1 ? 0 : 1, frac);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

/** Builds a vertical ribbon wall (concrete jersey barrier base or guardrail) along the track edge. */
function createVerticalBarrierRibbon(
  trackId: RaceTrackId,
  offset: number,
  yBottom: number,
  yTop: number,
  material: THREE.Material,
  segments: number,
): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    const x = center.x + nx * offset;
    const z = center.z + nz * offset;
    positions.push(x, yBottom, z, x, yTop, z);
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function createAlternatingCurbs(
  trackId: RaceTrackId,
  halfWidth: number,
  theme: RaceEnvTheme,
  segments: number,
): THREE.Group {
  const group = new THREE.Group();
  const matA = new THREE.MeshStandardMaterial({
    color: theme.curbPrimaryHex,
    roughness: 0.68,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: theme.curbSecondaryHex,
    roughness: 0.68,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  for (const side of [-1, 1]) {
    const offset = side * (halfWidth - 0.55);
    const posA: number[] = [];
    const idxA: number[] = [];
    const posB: number[] = [];
    const idxB: number[] = [];
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = trackCenter(a0, trackId);
      const t0 = trackTangent(a0, trackId);
      const c1 = trackCenter(a1, trackId);
      const t1 = trackTangent(a1, trackId);
      const n0x = t0.z;
      const n0z = -t0.x;
      const n1x = t1.z;
      const n1z = -t1.x;
      const pos = i % 2 === 0 ? posA : posB;
      const idx = i % 2 === 0 ? idxA : idxB;
      const base = pos.length / 3;
      const inner = offset - 0.36;
      const outer = offset + 0.36;
      const yInner = side > 0 ? 0.03 : 0.075;
      const yOuter = side > 0 ? 0.075 : 0.03;
      pos.push(
        c0.x + n0x * inner,
        yInner,
        c0.z + n0z * inner,
        c0.x + n0x * outer,
        yOuter,
        c0.z + n0z * outer,
        c1.x + n1x * inner,
        yInner,
        c1.z + n1z * inner,
        c1.x + n1x * outer,
        yOuter,
        c1.z + n1z * outer,
      );
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    for (const [pos, idx, mat] of [
      [posA, idxA, matA],
      [posB, idxB, matB],
    ] as const) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

/** Detailed F1-style Start/Finish gantry with truss towers, 5 start light pods, and checkered line. */
function createStartLine(
  trackId: RaceTrackId,
  halfWidth: number,
  theme: RaceEnvTheme,
  startAngle = 0,
): THREE.Group {
  const group = new THREE.Group();
  const tangent = trackTangent(startAngle, trackId);
  const center = trackCenter(startAngle, trackId);
  group.position.set(center.x, 0.055, center.z);
  group.rotation.y = Math.atan2(tangent.x, tangent.z);

  const tiles = Math.max(18, Math.round(halfWidth));
  const cell = (halfWidth * 2) / tiles;
  const white = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.7,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
  });
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < tiles; i += 1) {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(cell, 0.018, 0.65),
        (i + row) % 2 === 0 ? white : dark,
      );
      tile.position.set(
        -halfWidth + cell * (i + 0.5),
        0,
        (row - 0.5) * 0.65,
      );
      tile.receiveShadow = true;
      group.add(tile);
    }
  }

  // Truss support towers on both sides
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.3,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    metalness: 0.45,
    roughness: 0.38,
  });
  const accentMat = new THREE.MeshBasicMaterial({
    color: theme.outerRailHex,
  });
  const redLightMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
  });

  const gantryHeight = 8.4;
  for (const side of [-1, 1]) {
    const baseX = side * (halfWidth + 1.3);
    // Concrete footing
    const footing = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.1, 2.6),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 }),
    );
    footing.position.set(baseX, 0.55, 0);
    footing.castShadow = true;
    group.add(footing);

    // Dual vertical truss columns
    for (const zOff of [-0.75, 0.75]) {
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, gantryHeight, 0.42),
        steelMat,
      );
      col.position.set(baseX, gantryHeight * 0.5, zOff);
      col.castShadow = true;
      group.add(col);
    }
    // Horizontal cross-braces on towers
    for (let h = 2; h <= 7; h += 2.2) {
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.24, 1.6),
        steelMat,
      );
      brace.position.set(baseX, h, 0);
      group.add(brace);
    }
  }

  // Main overhead timing bridge deck
  const span = halfWidth * 2 + 4.4;
  const bridgeBody = new THREE.Mesh(
    new THREE.BoxGeometry(span, 1.7, 2.2),
    fasciaMat,
  );
  bridgeBody.position.set(0, gantryHeight + 0.55, 0);
  bridgeBody.castShadow = true;
  group.add(bridgeBody);

  // Illuminated top & bottom accent strips along both faces of the gantry
  for (const zFace of [-1.13, 1.13]) {
    for (const yStrip of [gantryHeight - 0.18, gantryHeight + 1.28]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(span - 0.4, 0.14, 0.06),
        accentMat,
      );
      strip.position.set(0, yStrip, zFace);
      group.add(strip);
    }
  }

  // 5 F1-style start light pods hanging beneath the bridge
  for (let p = 0; p < 5; p += 1) {
    const px = (p - 2) * 3.1;
    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.85, 0.55),
      fasciaMat,
    );
    pod.position.set(px, gantryHeight - 0.85, 0);
    group.add(pod);
    for (const zFace of [-0.3, 0.3]) {
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.24, 10),
        redLightMat,
      );
      lens.position.set(px, gantryHeight - 0.85, zFace);
      if (zFace < 0) lens.rotation.y = Math.PI;
      group.add(lens);
    }
  }

  return group;
}

/** Places 3 themed overhead sector bridges (S1, S2, S3) around the circuit. */
function addSectorBridges(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  theme: RaceEnvTheme,
): void {
  const pillarMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0x475569 : 0x1e293b,
    metalness: 0.65,
    roughness: 0.35,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0x1e293b : 0x090f1d,
    metalness: 0.45,
    roughness: 0.4,
  });
  const glowColors = [theme.outerRailHex, theme.innerRailHex, theme.curbPrimaryHex];

  for (let s = 0; s < 3; s += 1) {
    const angle = ((s + 1) / 4) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;

    // Ensure both bridge footings sit off any neighboring track section
    const leftX = center.x - nx * (halfWidth + 1.8);
    const leftZ = center.z - nz * (halfWidth + 1.8);
    const rightX = center.x + nx * (halfWidth + 1.8);
    const rightZ = center.z + nz * (halfWidth + 1.8);
    if (
      trackOffset(leftX, leftZ, trackId) < halfWidth + 0.8 ||
      trackOffset(rightX, rightZ, trackId) < halfWidth + 0.8
    ) {
      continue;
    }

    const bridge = new THREE.Group();
    bridge.position.set(center.x, 0, center.z);
    bridge.rotation.y = Math.atan2(tangent.x, tangent.z);

    const h = 7.4;
    const span = halfWidth * 2 + 4.4;
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.85, h, 1.4), pillarMat);
      col.position.set(side * (halfWidth + 1.7), h * 0.5, 0);
      col.castShadow = true;
      bridge.add(col);
    }
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(span, 1.25, 1.9),
      deckMat,
    );
    deck.position.set(0, h + 0.4, 0);
    deck.castShadow = true;
    bridge.add(deck);

    const trimMat = new THREE.MeshBasicMaterial({ color: glowColors[s] });
    for (const zFace of [-0.98, 0.98]) {
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(span - 0.6, 0.18, 0.06),
        trimMat,
      );
      trim.position.set(0, h + 0.4, zFace);
      bridge.add(trim);
    }

    scene.add(bridge);
  }
}

/** Pit garage building, 3-story race control tower, and covered stepped grandstands near start/finish. */
function addPitAndGrandstandComplex(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  theme: RaceEnvTheme,
): void {
  const center = trackCenter(0, trackId);
  const tangent = trackTangent(0, trackId);
  const nx = tangent.z;
  const nz = -tangent.x;
  const yaw = Math.atan2(tangent.x, tangent.z);

  const concreteMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0xcbd5e1 : 0x1e293b,
    roughness: 0.82,
    metalness: 0.08,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0x38bdf8 : 0x22d3ee,
    roughness: 0.15,
    metalness: 0.8,
    emissive: theme.outdoor ? 0x082f49 : 0x0e7490,
    emissiveIntensity: theme.outdoor ? 0.25 : 0.65,
  });
  const accentMat = new THREE.MeshBasicMaterial({
    color: theme.outerRailHex,
  });
  const bayLightMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
  });

  // 1) Pit Garage Complex + Race Control Tower on the inner/left side of start/finish
  const pitDist = halfWidth + 14;
  const pitX = center.x - nx * pitDist - tangent.x * 16;
  const pitZ = center.z - nz * pitDist - tangent.z * 16;
  if (trackOffset(pitX, pitZ, trackId) > halfWidth + 7.5) {
    const pitGroup = new THREE.Group();
    pitGroup.position.set(pitX, 0, pitZ);
    pitGroup.rotation.y = yaw;

    // Main garage building (6 bays)
    const building = new THREE.Mesh(
      new THREE.BoxGeometry(11, 5.2, 46),
      concreteMat,
    );
    building.position.set(0, 2.6, 0);
    building.castShadow = true;
    building.receiveShadow = true;
    pitGroup.add(building);

    // Overhanging pit lane canopy roof
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(14.5, 0.5, 48),
      darkMetalMat,
    );
    canopy.position.set(1.6, 5.45, 0);
    canopy.castShadow = true;
    pitGroup.add(canopy);

    // Neon/team trim stripe along canopy fascia
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.24, 48.1),
      accentMat,
    );
    stripe.position.set(8.85, 5.45, 0);
    pitGroup.add(stripe);

    // 6 illuminated garage bays facing the track (+X local)
    for (let b = 0; b < 6; b += 1) {
      const bz = -18.5 + b * 7.4;
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(0.25, 3.2, 5.2),
        darkMetalMat,
      );
      door.position.set(5.52, 1.65, bz);
      pitGroup.add(door);

      const bayStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.22, 4.8),
        bayLightMat,
      );
      bayStrip.position.set(5.56, 3.45, bz);
      pitGroup.add(bayStrip);
    }

    // 3-story Race Control / Timing Tower at the front end of the pit complex
    const towerBase = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 11.5, 7.2),
      concreteMat,
    );
    towerBase.position.set(-1.2, 5.75, 27);
    towerBase.castShadow = true;
    pitGroup.add(towerBase);

    const obsDeck = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 3.4, 9.2),
      glassMat,
    );
    obsDeck.position.set(-1.2, 13.1, 27);
    pitGroup.add(obsDeck);

    const towerRoof = new THREE.Mesh(
      new THREE.BoxGeometry(10.4, 0.65, 10.4),
      darkMetalMat,
    );
    towerRoof.position.set(-1.2, 15.1, 27);
    towerRoof.castShadow = true;
    pitGroup.add(towerRoof);

    // Comms mast on tower roof
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.22, 6.5, 6),
      darkMetalMat,
    );
    mast.position.set(-1.2, 18.6, 27);
    pitGroup.add(mast);

    scene.add(pitGroup);
  }

  // 2) Covered Stepped Grandstands along the outer side of the start/finish straight
  const standAngles = [-0.04, 0.035, 0.48];
  for (const angle of standAngles) {
    const c = trackCenter(angle, trackId);
    const t = trackTangent(angle, trackId);
    const snx = t.z;
    const snz = -t.x;
    const sx = c.x + snx * (halfWidth + 13.5);
    const sz = c.z + snz * (halfWidth + 13.5);
    if (trackOffset(sx, sz, trackId) < halfWidth + 7.5) continue;

    const stand = new THREE.Group();
    stand.position.set(sx, 0, sz);
    stand.rotation.y = Math.atan2(t.x, t.z);

    // 4 stepped seating tiers facing the track (-X local)
    for (let tier = 0; tier < 4; tier += 1) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 1.0 + tier * 0.9, 32),
        tier % 2 === 0 ? concreteMat : darkMetalMat,
      );
      step.position.set(-3.2 + tier * 2.0, (1.0 + tier * 0.9) * 0.5, 0);
      step.castShadow = true;
      step.receiveShadow = true;
      stand.add(step);
    }

    // Back wall & cantilevered roof canopy
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 8.6, 32),
      darkMetalMat,
    );
    backWall.position.set(4.1, 4.3, 0);
    backWall.castShadow = true;
    stand.add(backWall);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(11.5, 0.38, 33.4),
      darkMetalMat,
    );
    roof.position.set(0.2, 8.8, 0);
    roof.rotation.z = -0.14;
    roof.castShadow = true;
    stand.add(roof);

    const roofTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.25, 33.5),
      accentMat,
    );
    roofTrim.position.set(-5.4, 8.0, 0);
    stand.add(roofTrim);

    scene.add(stand);
  }
}

/**
 * Curvature-driven safety props:
 * - Instanced stacked tire-wall bundles on the outside of sharp corners
 * - Instanced high-contrast directional chevron boards on high-curvature apexes
 */
function addCornerSafetyProps(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  totalLength: number,
  theme: RaceEnvTheme,
  disposables: THREE.Texture[],
): void {
  const sampleCount = Math.max(180, Math.round(totalLength / 10));
  const tirePositions: { x: number; z: number }[] = [];
  const chevrons: { x: number; z: number; yaw: number }[] = [];

  let lastChevronIdx = -10;
  for (let i = 0; i < sampleCount; i += 1) {
    const angle = (i / sampleCount) * Math.PI * 2;
    const curvature = trackCurvatureAt(angle, trackId);
    const absCurv = Math.abs(curvature);
    if (absCurv < 0.0085) continue;

    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    // Place on the outside of the turn (opposite sign of curvature turn direction)
    const outsideSign = curvature > 0 ? -1 : 1;

    // Tire bundle right behind the barrier
    const tireLat = outsideSign * (halfWidth + 1.35);
    const tx = center.x + nx * tireLat;
    const tz = center.z + nz * tireLat;
    if (trackOffset(tx, tz, trackId) >= halfWidth + 0.8) {
      tirePositions.push({ x: tx, z: tz });
    }

    // Chevron warning boards spaced every ~26m around sharp bends
    if (absCurv > 0.0115 && i - lastChevronIdx >= 3) {
      const boardLat = outsideSign * (halfWidth + 2.6);
      const bx = center.x + nx * boardLat;
      const bz = center.z + nz * boardLat;
      if (trackOffset(bx, bz, trackId) >= halfWidth + 1.8) {
        // Face oncoming traffic slightly angled toward track centerline
        const faceX = -tangent.x * 0.72 - nx * outsideSign * 0.69;
        const faceZ = -tangent.z * 0.72 - nz * outsideSign * 0.69;
        chevrons.push({ x: bx, z: bz, yaw: Math.atan2(faceX, faceZ) });
        lastChevronIdx = i;
      }
    }
  }

  const dummy = new THREE.Object3D();

  // Instanced stacked tire bundles (2 tires stacked vertically per position)
  if (tirePositions.length > 0) {
    const tireGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.42, 10);
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.9,
      metalness: 0.05,
    });
    const tires = new THREE.InstancedMesh(
      tireGeo,
      tireMat,
      tirePositions.length * 2,
    );
    tirePositions.forEach((pos, idx) => {
      for (let stack = 0; stack < 2; stack += 1) {
        dummy.position.set(pos.x, 0.22 + stack * 0.42, pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        tires.setMatrixAt(idx * 2 + stack, dummy.matrix);
      }
    });
    tires.instanceMatrix.needsUpdate = true;
    tires.frustumCulled = false;
    scene.add(tires);
  }

  // Instanced chevron corner signs + steel posts
  if (chevrons.length > 0) {
    const chevronTex = createChevronTexture(
      theme.outdoor ? 0xdc2626 : theme.innerRailHex,
      theme.outdoor ? 0xf8fafc : 0x0f172a,
    );
    if (chevronTex) disposables.push(chevronTex);

    const boardMat = new THREE.MeshStandardMaterial({
      color: chevronTex ? 0xffffff : 0xfacc15,
      map: chevronTex,
      roughness: 0.45,
      metalness: 0.1,
      emissive: theme.outdoor ? 0x000000 : theme.innerRailHex,
      emissiveIntensity: theme.outdoor ? 0 : 0.35,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.6,
      roughness: 0.4,
    });

    const boards = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.8, 1.15, 0.14),
      boardMat,
      chevrons.length,
    );
    const posts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.09, 1.5, 6),
      postMat,
      chevrons.length,
    );

    chevrons.forEach((c, idx) => {
      dummy.position.set(c.x, 1.55, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      boards.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(c.x, 0.75, c.z);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);
    });
    boards.instanceMatrix.needsUpdate = true;
    posts.instanceMatrix.needsUpdate = true;
    boards.frustumCulled = false;
    posts.frustumCulled = false;
    scene.add(boards, posts);
  }
}

/** Instanced trackside light poles lining the circuit. */
function addTrackLightPoles(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  totalLength: number,
  theme: RaceEnvTheme,
): void {
  const count = Math.max(24, Math.round(totalLength / 68));
  const placements: { x: number; z: number; yaw: number; side: number }[] = [];

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    const side = i % 2 === 0 ? 1 : -1;
    const lat = side * (halfWidth + 2.4);
    const x = center.x + nx * lat;
    const z = center.z + nz * lat;
    if (trackOffset(x, z, trackId) < halfWidth + 1.8) continue;
    // Arm points inward toward the track
    const yaw = Math.atan2(-nx * side, -nz * side);
    placements.push({ x, z, yaw, side });
  }

  if (placements.length === 0) return;

  const poleMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0x64748b : 0x1e293b,
    metalness: 0.72,
    roughness: 0.32,
  });
  const lampMat = new THREE.MeshBasicMaterial({
    color: theme.outdoor ? 0xf8fafc : 0xe0f2fe,
  });

  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.18, 9.5, 6),
    poleMat,
    placements.length,
  );
  const arms = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.18, 0.18, 3.0),
    poleMat,
    placements.length,
  );
  const lamps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.65, 0.16, 1.15),
    lampMat,
    placements.length,
  );

  const dummy = new THREE.Object3D();
  placements.forEach((p, idx) => {
    dummy.position.set(p.x, 4.75, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(idx, dummy.matrix);

    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    dummy.position.set(p.x + fx * 1.4, 9.45, p.z + fz * 1.4);
    dummy.updateMatrix();
    arms.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(p.x + fx * 2.55, 9.3, p.z + fz * 2.55);
    dummy.updateMatrix();
    lamps.setMatrixAt(idx, dummy.matrix);
  });

  for (const mesh of [poles, arms, lamps]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}

function createClouds(
  scene: THREE.Scene,
  rand: () => number,
  maxExtent: number,
): void {
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 0.88,
  });
  for (let i = 0; i < 22; i += 1) {
    const angle = (i / 22) * Math.PI * 2 + rand() * 0.3;
    const dist = Math.max(180, maxExtent * (0.9 + rand() * 0.65));
    const group = new THREE.Group();
    group.position.set(
      Math.cos(angle) * dist,
      54 + maxExtent * 0.08 + rand() * 26,
      Math.sin(angle) * dist,
    );
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p += 1) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(5.5 + rand() * 4.5, 10, 8),
        cloudMat,
      );
      puff.position.set((p - 1.5) * 5.2, rand() * 2.0, (rand() - 0.5) * 3.8);
      puff.scale.set(1.4, 0.6, 1.05);
      group.add(puff);
    }
    scene.add(group);
  }
}

const CROWD_SHIRTS = [
  0xef4444,
  0xf59e0b,
  0x22d3ee,
  0x8b5cf6,
  0x22c55e,
  0xf8fafc,
  0xfb7185,
  0x38bdf8,
] as const;

const CROWD_SKIN = [0xf1c27d, 0xd9a066, 0xa86b3c, 0x6f4426] as const;

/**
 * Low-poly spectators with raised arms on both sides of the full circuit.
 * Uses three instanced meshes instead of one mesh per person.
 */
function addTrackCrowd(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  halfWidth: number,
  totalLength: number,
): void {
  const rand = seededRandom(0xc0ffee);
  const perSide = Math.min(180, Math.max(24, Math.round(totalLength / 22)));
  const people: {
    x: number;
    z: number;
    yaw: number;
    shirt: number;
    skin: number;
  }[] = [];

  for (const side of [-1, 1] as const) {
    for (let i = 0; i < perSide; i += 1) {
      const angle = ((i + rand() * 0.35) / perSide) * Math.PI * 2;
      const center = trackCenter(angle, trackId);
      const tangent = trackTangent(angle, trackId);
      const nx = tangent.z;
      const nz = -tangent.x;
      const lateral = side * (halfWidth + 3.8 + rand() * 3.0);
      const along = (rand() - 0.5) * 4.5;
      const x = center.x + nx * lateral + tangent.x * along;
      const z = center.z + nz * lateral + tangent.z * along;

      if (trackOffset(x, z, trackId) < halfWidth + 2.8) continue;
      people.push({
        x,
        z,
        yaw: Math.atan2(-nx * side, -nz * side),
        shirt: CROWD_SHIRTS[Math.floor(rand() * CROWD_SHIRTS.length)],
        skin: CROWD_SKIN[Math.floor(rand() * CROWD_SKIN.length)],
      });
    }
  }

  if (people.length === 0) return;

  const bodies = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.15, 0.21, 0.72, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.03 }),
    people.length,
  );
  const heads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.16, 8, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.02 }),
    people.length,
  );
  const arms = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.48, 5),
    new THREE.MeshStandardMaterial({
      color: 0xe8b98a,
      roughness: 0.78,
      metalness: 0.02,
    }),
    people.length * 2,
  );

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const armDir = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const yawQuat = new THREE.Quaternion();
  const armQuat = new THREE.Quaternion();
  const color = new THREE.Color();

  people.forEach((person, index) => {
    yawQuat.setFromAxisAngle(up, person.yaw);

    dummy.position.set(person.x, 0.36, person.z);
    dummy.rotation.set(0, person.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bodies.setMatrixAt(index, dummy.matrix);
    bodies.setColorAt(index, color.setHex(person.shirt));

    dummy.position.set(person.x, 0.87, person.z);
    dummy.rotation.set(0, person.yaw, 0);
    dummy.updateMatrix();
    heads.setMatrixAt(index, dummy.matrix);
    heads.setColorAt(index, color.setHex(person.skin));

    const rightX = Math.cos(person.yaw);
    const rightZ = -Math.sin(person.yaw);
    for (const side of [-1, 1] as const) {
      armDir.set(side * 0.55, 0.84, 0).normalize().applyQuaternion(yawQuat);
      shoulder.set(
        person.x + rightX * side * 0.17,
        0.68,
        person.z + rightZ * side * 0.17,
      );
      dummy.position.set(
        shoulder.x + armDir.x * 0.24,
        shoulder.y + armDir.y * 0.24,
        shoulder.z + armDir.z * 0.24,
      );
      dummy.quaternion.copy(armQuat.setFromUnitVectors(up, armDir));
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      arms.setMatrixAt(index * 2 + (side === 1 ? 1 : 0), dummy.matrix);
    }
  });

  bodies.instanceColor!.needsUpdate = true;
  heads.instanceColor!.needsUpdate = true;
  for (const mesh of [bodies, heads, arms]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}

/** 3D Alpine wooden chalet lodge with pitched roof, stone chimney, and warm lit windows. */
function createAlpineChalet(rand: () => number): THREE.Group {
  const chalet = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.9,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: rand() > 0.5 ? 0x7c4a27 : 0x653b1f,
    roughness: 0.86,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.78,
  });
  const snowRoofMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.72,
  });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });

  const base = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.4, 10.6), stoneMat);
  base.position.y = 0.7;
  base.castShadow = true;
  base.receiveShadow = true;
  chalet.add(base);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(7.8, 3.6, 10.2), woodMat);
  cabin.position.y = 3.2;
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  chalet.add(cabin);

  // Pitched A-frame roof using a 4-sided cone stretched into a gable
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.0, 3.6, 4), roofMat);
  roof.position.y = 6.7;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(0.92, 1, 1.25);
  roof.castShadow = true;
  chalet.add(roof);

  const snowCap = new THREE.Mesh(
    new THREE.ConeGeometry(6.6, 1.4, 4),
    snowRoofMat,
  );
  snowCap.position.y = 7.9;
  snowCap.rotation.y = Math.PI / 4;
  snowCap.scale.set(0.9, 1, 1.22);
  chalet.add(snowCap);

  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 3.2, 1.1),
    stoneMat,
  );
  chimney.position.set(2.1, 7.6, -2.2);
  chalet.add(chimney);

  // Glowing windows on front & sides
  for (const wx of [-2.0, 2.0]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 0.14), windowMat);
    win.position.set(wx, 3.4, 5.15);
    chalet.add(win);
  }
  return chalet;
}

/** 3D Wind Turbine landmark for Alpine ridges. */
function createWindTurbine(scale = 1): THREE.Group {
  const turbine = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.4,
    metalness: 0.25,
  });
  const towerH = 34 * scale;
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55 * scale, 1.45 * scale, towerH, 10),
    mat,
  );
  tower.position.y = towerH * 0.5;
  tower.castShadow = true;
  turbine.add(tower);

  const nacelle = new THREE.Mesh(
    new THREE.BoxGeometry(1.8 * scale, 1.6 * scale, 4.2 * scale),
    mat,
  );
  nacelle.position.set(0, towerH, 0.6 * scale);
  turbine.add(nacelle);

  const hub = new THREE.Group();
  hub.position.set(0, towerH, 2.8 * scale);
  for (let b = 0; b < 3; b += 1) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.75 * scale, 13.5 * scale, 0.22 * scale),
      mat,
    );
    const a = (b / 3) * Math.PI * 2 + 0.35;
    blade.position.set(
      Math.cos(a) * 6.8 * scale,
      Math.sin(a) * 6.8 * scale,
      0,
    );
    blade.rotation.z = a - Math.PI / 2;
    hub.add(blade);
  }
  turbine.add(hub);
  return turbine;
}

/** 3D Natural sandstone canyon arch. */
function createCanyonArch(scale = 1): THREE.Group {
  const arch = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xa84829,
    roughness: 0.9,
    flatShading: true,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xc96238,
    roughness: 0.85,
    flatShading: true,
  });
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2 * scale, 5.2 * scale, 19 * scale, 7),
      rockMat,
    );
    pillar.position.set(side * 12 * scale, 9.5 * scale, 0);
    pillar.rotation.z = side * 0.14;
    pillar.castShadow = true;
    arch.add(pillar);
  }
  const span = new THREE.Mesh(
    new THREE.BoxGeometry(26 * scale, 4.5 * scale, 6.2 * scale),
    capMat,
  );
  span.position.set(0, 19.5 * scale, 0);
  span.castShadow = true;
  arch.add(span);
  return arch;
}

/** 3D Coastal Lighthouse on rocky promontory. */
function createLighthouse(): THREE.Group {
  const group = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.92,
    flatShading: true,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.65,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.6,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.5,
  });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(14, 1), rockMat);
  rock.scale.set(1.4, 0.45, 1.3);
  rock.position.y = 2.5;
  group.add(rock);

  // Striped tapered tower (5 alternating bands)
  for (let i = 0; i < 5; i += 1) {
    const rBot = 3.6 - i * 0.36;
    const rTop = 3.6 - (i + 1) * 0.36;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, 4.6, 12),
      i % 2 === 0 ? whiteMat : redMat,
    );
    band.position.y = 6.5 + i * 4.6;
    band.castShadow = true;
    group.add(band);
  }

  const gallery = new THREE.Mesh(
    new THREE.CylinderGeometry(2.5, 2.3, 0.8, 12),
    darkMat,
  );
  gallery.position.y = 29.8;
  group.add(gallery);

  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(1.65, 1.65, 3.2, 10),
    beaconMat,
  );
  lantern.position.y = 31.8;
  group.add(lantern);

  const cupola = new THREE.Mesh(new THREE.ConeGeometry(2.0, 2.8, 10), redMat);
  cupola.position.y = 34.8;
  group.add(cupola);

  // Keeper's cottage beside the tower
  const cottage = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 5.4), whiteMat);
  cottage.position.set(7.2, 7.2, 2.0);
  cottage.castShadow = true;
  group.add(cottage);

  const cottageRoof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.6, 4), redMat);
  cottageRoof.position.set(7.2, 10.6, 2.0);
  cottageRoof.rotation.y = Math.PI / 4;
  group.add(cottageRoof);

  return group;
}

/** 3D Sailboat floating in the coastal bay. */
function createSailboat(accentHex: number): THREE.Group {
  const boat = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.15,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.4,
  });
  const sailMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    roughness: 0.75,
    side: THREE.DoubleSide,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.6,
    roughness: 0.35,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 9.6), hullMat);
  hull.position.y = 0.7;
  boat.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(2.25, 3.8, 4), hullMat);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(0, 0.75, 6.6);
  bow.scale.set(1, 1, 0.52);
  boat.add(bow);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 3.6), stripeMat);
  cabin.position.set(0, 1.8, -0.5);
  boat.add(cabin);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.15, 13.5, 6),
    mastMat,
  );
  mast.position.set(0, 7.6, 1.0);
  boat.add(mast);

  // Triangular mainsail
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [0, 2.4, 0.9, 0, 14.0, 0.9, 0.4, 2.4, -4.6],
      3,
    ),
  );
  sailGeo.computeVertexNormals();
  const mainSail = new THREE.Mesh(sailGeo, sailMat);
  boat.add(mainSail);

  return boat;
}

function addOutdoorScenery(
  scene: THREE.Scene,
  trackId: RaceTrackId,
  theme: RaceEnvTheme,
  maxExtent: number,
  halfWidth: number,
  disposables: THREE.Texture[],
): void {
  const rand = seededRandom(0x20261204);
  const safeClearance = halfWidth + 11.5;
  const outerBase = maxExtent + 22;

  const isOffTrack = (x: number, z: number) =>
    trackOffset(x, z, trackId) > safeClearance;

  const dummy = new THREE.Object3D();

  if (theme.propKind === "mountains") {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4a3121,
      roughness: 0.9,
    });
    const pineMatA = new THREE.MeshStandardMaterial({
      color: 0x1b4d2b,
      roughness: 0.85,
    });
    const pineMatB = new THREE.MeshStandardMaterial({
      color: 0x246238,
      roughness: 0.85,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      flatShading: true,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.72,
      flatShading: true,
    });

    // Instanced 3-tier alpine pine forest (high density, only 4 draw calls!)
    const trees: { x: number; z: number; scale: number; rot: number }[] = [];
    for (let i = 0; i < 320; i += 1) {
      const angle = (i / 320) * Math.PI * 2 + rand() * 0.25;
      const dist = 12 + rand() * (outerBase + 130);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (isOffTrack(x, z)) {
        trees.push({
          x,
          z,
          scale: 1.05 + rand() * 1.15,
          rot: rand() * Math.PI * 2,
        });
      }
    }

    if (trees.length > 0) {
      const trunks = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.2, 0.32, 1.8, 6),
        trunkMat,
        trees.length,
      );
      const tier1 = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1.9, 2.8, 7),
        pineMatA,
        trees.length,
      );
      const tier2 = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1.5, 2.5, 7),
        pineMatB,
        trees.length,
      );
      const tier3 = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1.05, 2.2, 7),
        pineMatA,
        trees.length,
      );

      trees.forEach((tree, idx) => {
        const s = tree.scale;
        dummy.rotation.set(0, tree.rot, 0);
        dummy.scale.setScalar(s);

        dummy.position.set(tree.x, 0.9 * s, tree.z);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tree.x, 2.6 * s, tree.z);
        dummy.updateMatrix();
        tier1.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tree.x, 4.1 * s, tree.z);
        dummy.updateMatrix();
        tier2.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tree.x, 5.4 * s, tree.z);
        dummy.updateMatrix();
        tier3.setMatrixAt(idx, dummy.matrix);
      });

      for (const mesh of [trunks, tier1, tier2, tier3]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
    }

    // Alpine wooden chalets nestled in infield & valley clearings
    let chaletsPlaced = 0;
    for (let i = 0; i < 40 && chaletsPlaced < 10; i += 1) {
      const angle = (i / 40) * Math.PI * 2 + 0.18;
      const dist =
        i % 2 === 0
          ? 30 + rand() * (maxExtent * 0.45)
          : outerBase + 16 + rand() * 55;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (trackOffset(x, z, trackId) < halfWidth + 18) continue;
      const chalet = createAlpineChalet(rand);
      chalet.position.set(x, 0, z);
      chalet.rotation.y = rand() * Math.PI * 2;
      scene.add(chalet);
      chaletsPlaced += 1;
    }

    // Wind turbines on outer hills
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2 + 0.3;
      const dist = outerBase + 45 + rand() * 45;
      const turbine = createWindTurbine(1.0 + rand() * 0.35);
      turbine.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      turbine.rotation.y = angle + Math.PI * 0.6;
      scene.add(turbine);
    }

    // Multi-layered snow-capped alpine mountain range
    for (let i = 0; i < 28; i += 1) {
      const angle = (i / 28) * Math.PI * 2 + rand() * 0.16;
      const dist = outerBase + 75 + rand() * 90;
      const radius = 36 + rand() * 34;
      const height = 56 + rand() * 68;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(radius, height, 7),
        rockMat,
      );
      mountain.position.set(x, height * 0.46, z);
      mountain.rotation.y = rand() * Math.PI;
      mountain.receiveShadow = true;
      scene.add(mountain);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.38, height * 0.36, 7),
        snowMat,
      );
      cap.position.set(x, height * 0.78, z);
      cap.rotation.y = mountain.rotation.y;
      scene.add(cap);
    }
  } else if (theme.propKind === "mesas") {
    const mesaMat = new THREE.MeshStandardMaterial({
      color: 0x9a4227,
      roughness: 0.9,
      flatShading: true,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xb4532a,
      roughness: 0.88,
      flatShading: true,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xd97736,
      roughness: 0.84,
      flatShading: true,
    });
    const cactusMat = new THREE.MeshStandardMaterial({
      color: 0x3b7a44,
      roughness: 0.82,
    });

    // Stratified red-rock mesas & buttes around the canyon rim
    for (let i = 0; i < 28; i += 1) {
      const angle = (i / 28) * Math.PI * 2 + rand() * 0.18;
      const dist = outerBase + 45 + rand() * 105;
      const r = 20 + rand() * 24;
      const h = 24 + rand() * 44;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const rot = rand() * Math.PI;

      const lower = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.78, r, h * 0.6, 8),
        mesaMat,
      );
      lower.position.set(x, h * 0.3, z);
      lower.rotation.y = rot;
      scene.add(lower);

      const mid = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.68, r * 0.76, h * 0.36, 8),
        bandMat,
      );
      mid.position.set(x, h * 0.76, z);
      mid.rotation.y = rot;
      scene.add(mid);

      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.64, r * 0.7, 3.2, 8),
        capMat,
      );
      cap.position.set(x, h * 0.96, z);
      cap.rotation.y = rot;
      scene.add(cap);
    }

    // Monumental natural sandstone canyon arches
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2 + 0.4;
      const dist = outerBase + 28 + rand() * 35;
      const arch = createCanyonArch(1.1 + rand() * 0.5);
      arch.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      arch.rotation.y = angle + Math.PI / 2;
      scene.add(arch);
    }

    // Instanced Saguaro cacti with branching arms + desert boulders
    const cacti: { x: number; z: number; scale: number; rot: number }[] = [];
    const boulders: { x: number; z: number; scale: number; rot: number }[] = [];
    for (let i = 0; i < 240; i += 1) {
      const angle = (i / 240) * Math.PI * 2 + rand() * 0.3;
      const dist = 12 + rand() * (outerBase + 95);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (!isOffTrack(x, z)) continue;
      if (i % 2 === 0) {
        cacti.push({ x, z, scale: 0.9 + rand() * 0.8, rot: rand() * Math.PI * 2 });
      } else {
        boulders.push({ x, z, scale: 1.2 + rand() * 2.4, rot: rand() * Math.PI * 2 });
      }
    }

    if (cacti.length > 0) {
      const trunks = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.28, 0.34, 4.2, 7),
        cactusMat,
        cacti.length,
      );
      const armL = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.18, 0.22, 1.9, 6),
        cactusMat,
        cacti.length,
      );
      const armR = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.18, 0.22, 1.6, 6),
        cactusMat,
        cacti.length,
      );
      cacti.forEach((c, idx) => {
        const s = c.scale;
        dummy.rotation.set(0, c.rot, 0);
        dummy.scale.setScalar(s);
        dummy.position.set(c.x, 2.1 * s, c.z);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        const rx = Math.cos(c.rot);
        const rz = -Math.sin(c.rot);
        dummy.position.set(c.x + rx * 0.65 * s, 2.6 * s, c.z + rz * 0.65 * s);
        dummy.rotation.set(0, c.rot, -0.35);
        dummy.updateMatrix();
        armL.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(c.x - rx * 0.6 * s, 2.1 * s, c.z - rz * 0.6 * s);
        dummy.rotation.set(0, c.rot, 0.35);
        dummy.updateMatrix();
        armR.setMatrixAt(idx, dummy.matrix);
      });
      for (const m of [trunks, armL, armR]) {
        m.instanceMatrix.needsUpdate = true;
        m.frustumCulled = false;
        scene.add(m);
      }
    }

    if (boulders.length > 0) {
      const rocks = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(1.1, 0),
        mesaMat,
        boulders.length,
      );
      boulders.forEach((b, idx) => {
        dummy.position.set(b.x, 0.6 * b.scale, b.z);
        dummy.rotation.set(0, b.rot, 0);
        dummy.scale.set(b.scale * 1.35, b.scale * 0.72, b.scale * 1.15);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });
      rocks.instanceMatrix.needsUpdate = true;
      rocks.frustumCulled = false;
      scene.add(rocks);
    }

    // Desert solar array stations in infield clearings
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.2,
      metalness: 0.75,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.6,
      roughness: 0.4,
    });
    let arraysPlaced = 0;
    for (let i = 0; i < 24 && arraysPlaced < 6; i += 1) {
      const angle = (i / 24) * Math.PI * 2 + 0.1;
      const dist = 45 + rand() * (maxExtent * 0.45);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (trackOffset(x, z, trackId) < halfWidth + 16) continue;
      const station = new THREE.Group();
      station.position.set(x, 0, z);
      for (let row = 0; row < 2; row += 1) {
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(8.5, 0.18, 3.6),
          panelMat,
        );
        panel.position.set(0, 2.2, row * 5.2);
        panel.rotation.x = 0.42;
        station.add(panel);
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.22, 2.2, 6),
          frameMat,
        );
        leg.position.set(0, 1.1, row * 5.2);
        station.add(leg);
      }
      scene.add(station);
      arraysPlaced += 1;
    }
  } else if (theme.propKind === "palms") {
    const sandMat = new THREE.MeshStandardMaterial({
      color: 0xe8c990,
      roughness: 0.92,
    });
    const oceanTex = createOceanTexture();
    if (oceanTex) disposables.push(oceanTex);
    const waterMat = new THREE.MeshStandardMaterial({
      color: oceanTex ? 0xffffff : 0x0284c7,
      map: oceanTex,
      roughness: 0.22,
      metalness: 0.18,
    });

    const sandRing = new THREE.Mesh(
      new THREE.RingGeometry(outerBase + 2, outerBase + 46, 72),
      sandMat,
    );
    sandRing.rotation.x = -Math.PI / 2;
    sandRing.position.y = -0.02;
    sandRing.receiveShadow = true;
    scene.add(sandRing);

    const oceanRing = new THREE.Mesh(
      new THREE.RingGeometry(
        outerBase + 40,
        Math.max(420, maxExtent * 3.8),
        72,
      ),
      waterMat,
    );
    oceanRing.rotation.x = -Math.PI / 2;
    oceanRing.position.y = -0.04;
    oceanRing.receiveShadow = true;
    scene.add(oceanRing);

    // Instanced palm grove with leaning trunks and 6-frond crowns
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x7c5338,
      roughness: 0.88,
    });
    const frondMat = new THREE.MeshStandardMaterial({
      color: 0x228b22,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const palms: { x: number; z: number; h: number; lean: number; rot: number }[] = [];
    for (let i = 0; i < 200; i += 1) {
      const angle = (i / 200) * Math.PI * 2 + rand() * 0.25;
      const dist = 12 + rand() * (outerBase + 34);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (!isOffTrack(x, z)) continue;
      palms.push({
        x,
        z,
        h: 5.0 + rand() * 3.4,
        lean: (rand() - 0.5) * 0.24,
        rot: rand() * Math.PI * 2,
      });
    }

    if (palms.length > 0) {
      const trunks = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.16, 0.32, 1, 7),
        trunkMat,
        palms.length,
      );
      const fronds = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.75, 3.2, 5),
        frondMat,
        palms.length * 6,
      );
      palms.forEach((palm, idx) => {
        dummy.position.set(palm.x, palm.h * 0.5, palm.z);
        dummy.rotation.set(0, palm.rot, palm.lean);
        dummy.scale.set(1, palm.h, 1);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        const topX = palm.x - Math.sin(palm.lean) * palm.h * 0.45 * Math.cos(palm.rot);
        const topZ = palm.z + Math.sin(palm.lean) * palm.h * 0.45 * Math.sin(palm.rot);
        for (let f = 0; f < 6; f += 1) {
          const fa = (f / 6) * Math.PI * 2 + palm.rot;
          dummy.position.set(
            topX + Math.cos(fa) * 1.25,
            palm.h - 0.15,
            topZ + Math.sin(fa) * 1.25,
          );
          dummy.rotation.set(Math.sin(fa) * 1.18, 0, -Math.cos(fa) * 1.18);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          fronds.setMatrixAt(idx * 6 + f, dummy.matrix);
        }
      });
      trunks.instanceMatrix.needsUpdate = true;
      fronds.instanceMatrix.needsUpdate = true;
      trunks.frustumCulled = false;
      fronds.frustumCulled = false;
      scene.add(trunks, fronds);
    }

    // Coastal Lighthouse on an outer ocean headland
    const lighthouse = createLighthouse();
    const lhDist = outerBase + 62;
    lighthouse.position.set(
      Math.cos(0.75) * lhDist,
      0,
      Math.sin(0.75) * lhDist,
    );
    scene.add(lighthouse);

    // 14 Sailboats & Yachts anchored in the turquoise bay
    const boatAccents = [0x0ea5e9, 0xf43f5e, 0xfacc15, 0x10b981];
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2 + 0.2;
      const dist = outerBase + 75 + rand() * 110;
      const boat = createSailboat(boatAccents[i % boatAccents.length]);
      boat.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      boat.rotation.y = rand() * Math.PI * 2;
      const s = 1.0 + rand() * 0.65;
      boat.scale.setScalar(s);
      scene.add(boat);
    }

    // Colorful beach umbrellas along the sandy shoreline
    const umbrellaColors = [0xf43f5e, 0xfacc15, 0x38bdf8, 0xf97316];
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc });
    const umbPol = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.06, 2.6, 5),
      poleMat,
      36,
    );
    const umbTop = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.1, 0.85, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      36,
    );
    const col = new THREE.Color();
    for (let i = 0; i < 36; i += 1) {
      const angle = (i / 36) * Math.PI * 2 + rand() * 0.12;
      const dist = outerBase + 14 + rand() * 20;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      dummy.position.set(x, 1.3, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      umbPol.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.7, z);
      dummy.updateMatrix();
      umbTop.setMatrixAt(i, dummy.matrix);
      umbTop.setColorAt(
        i,
        col.setHex(umbrellaColors[i % umbrellaColors.length]),
      );
    }
    umbPol.instanceMatrix.needsUpdate = true;
    umbTop.instanceMatrix.needsUpdate = true;
    umbTop.instanceColor!.needsUpdate = true;
    umbPol.frustumCulled = false;
    umbTop.frustumCulled = false;
    scene.add(umbPol, umbTop);
  } else {
    // Midnight Neon cyberpunk skyline, floodlight towers & glowing monoliths
    const winTexCyan = createSkyscraperTexture(theme.outerRailHex);
    const winTexRose = createSkyscraperTexture(theme.innerRailHex);
    if (winTexCyan) disposables.push(winTexCyan);
    if (winTexRose) disposables.push(winTexRose);

    const towerMatA = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: winTexCyan,
      roughness: 0.45,
      metalness: 0.55,
      emissive: 0x0e7490,
      emissiveIntensity: 0.35,
    });
    const towerMatB = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: winTexRose,
      roughness: 0.45,
      metalness: 0.55,
      emissive: 0x881337,
      emissiveIntensity: 0.35,
    });
    const trimCyan = new THREE.MeshBasicMaterial({ color: theme.outerRailHex });
    const trimRose = new THREE.MeshBasicMaterial({ color: theme.innerRailHex });

    // Dense ring of 44 cyberpunk skyscrapers with rooftop spires and neon crowns
    for (let i = 0; i < 44; i += 1) {
      const angle = (i / 44) * Math.PI * 2 + rand() * 0.1;
      const dist = outerBase + 38 + rand() * 115;
      const w = 14 + rand() * 18;
      const d = 14 + rand() * 18;
      const h = 36 + rand() * 88;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      const building = new THREE.Group();
      building.position.set(x, 0, z);
      building.rotation.y = -angle;

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        i % 2 === 0 ? towerMatA : towerMatB,
      );
      body.position.y = h * 0.5;
      building.add(body);

      const crown = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.5, 0.7, d + 0.5),
        i % 2 === 0 ? trimCyan : trimRose,
      );
      crown.position.y = h - 0.3;
      building.add(crown);

      if (i % 3 === 0) {
        const spire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.45, 16, 6),
          i % 2 === 0 ? trimCyan : trimRose,
        );
        spire.position.y = h + 8;
        building.add(spire);
      }

      scene.add(building);
    }

    // Stadium floodlight towers around the outer perimeter
    const mastMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.7,
      roughness: 0.35,
    });
    const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const ringRadius = outerBase + 14;
    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2 + Math.PI / 18;
      const x = Math.cos(angle) * ringRadius;
      const z = Math.sin(angle) * ringRadius;
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.45, 22, 8),
        mastMaterial,
      );
      mast.position.set(x, 11, z);
      scene.add(mast);

      const lampBank = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 1.4, 0.8),
        lampMaterial,
      );
      lampBank.position.set(x, 22.4, z);
      lampBank.rotation.y = -angle + Math.PI / 2;
      scene.add(lampBank);
    }
  }

  if (theme.clouds) {
    createClouds(scene, rand, maxExtent);
  }
}

export function buildRacingWorld({
  scene,
  trackId,
  envId,
}: {
  scene: THREE.Scene;
  trackId: RaceTrackId;
  envId: RaceEnvId;
}): {
  disposeTextures: () => void;
  dispose: () => void;
  getMapRoot: () => THREE.Group | null;
} {
  const trackMeta = RACE_TRACKS[trackId];
  const theme = resolveRaceEnv(trackMeta.envId ?? envId);
  const disposables: THREE.Texture[] = [];
  const importedMap = Boolean(trackMeta.mapUrl);
  const mapTheme = importedMap;
  let disposed = false;
  let mapRoot: THREE.Group | null = null;
  const groundSize = Math.max(700, trackMeta.maxExtent * 4.8);
  const skyRadius = Math.max(420, trackMeta.maxExtent * 2.5);
  const worldScale = importedMap
    ? Math.max(1, trackMeta.maxExtent / 260)
    : Math.max(1, trackMeta.maxExtent / 95);
  const trackSegments = Math.min(
    1400,
    Math.max(720, Math.round(trackMeta.totalLength / 3.0)),
  );
  const curbSegments = Math.min(
    960,
    Math.max(480, Math.round(trackMeta.totalLength / 4.2)),
  );

  scene.background = new THREE.Color(theme.skyHorizonCss);
  scene.fog = new THREE.Fog(
    theme.fogHex,
    theme.fogNear * worldScale,
    theme.fogFar * worldScale,
  );

  const skyTexture = createSkyTexture(theme);
  if (skyTexture) {
    disposables.push(skyTexture);
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(skyRadius, 24, 16),
      new THREE.MeshBasicMaterial({
        map: skyTexture,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    scene.add(skyDome);
  }

  // Place sun disc cleanly out on the sky dome regardless of track size
  const sunDir = new THREE.Vector3(...theme.sunPosition).normalize();
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(10, skyRadius * 0.032), 16, 12),
    new THREE.MeshBasicMaterial({ color: theme.sunCss, fog: false }),
  );
  sunDisc.position.copy(sunDir).multiplyScalar(skyRadius * 0.86);
  scene.add(sunDisc);

  scene.add(
    new THREE.HemisphereLight(
      theme.hemiSkyHex,
      theme.hemiGroundHex,
      theme.hemiIntensity,
    ),
  );

  const sunLight = new THREE.DirectionalLight(theme.sunHex, theme.sunIntensity);
  sunLight.position
    .set(...theme.sunPosition)
    .multiplyScalar(Math.max(1, worldScale * 0.65));
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = Math.max(420, trackMeta.maxExtent * 3.6);
  const shadowSpan = Math.max(120, trackMeta.maxExtent * 1.15);
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const rim = new THREE.DirectionalLight(theme.rimHex, theme.rimIntensity);
  rim.position.set(
    -theme.sunPosition[0] * 0.7,
    36,
    -theme.sunPosition[2] * 0.7,
  );
  scene.add(rim);

  const groundTexture = theme.outdoor
    ? createOutdoorGroundTexture(
        theme,
        Math.max(28, Math.round(groundSize / 20)),
      )
    : createStudioFloorTexture(theme.groundBaseCss, theme.groundAccentCss);
  if (groundTexture) disposables.push(groundTexture);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({
      color: groundTexture ? 0xffffff : theme.groundFallbackHex,
      map: groundTexture,
      roughness: theme.outdoor ? 0.96 : 0.92,
      metalness: 0.04,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  // Imported 3D maps can dip well below y=0 (e.g. Cornerstone starts at
  // y=-11.2), so keep the fallback ground plane safely underneath the map.
  ground.position.y = importedMap ? -60 : -0.06;
  ground.receiveShadow = true;
  scene.add(ground);

  const startLineAngle = trackMeta.startAngle ?? 0;
  const finishLineAngle = trackMeta.finishAngle ?? Math.PI;
  let startLineGroup: THREE.Group | null = null;
  let finishLineGroup: THREE.Group | null = null;
  const roadArrows = createRoadDirectionArrows(trackId, importedMap, disposables);
  if (roadArrows) scene.add(roadArrows.mesh);
  const cornerArrows = importedMap
    ? createImportedCornerArrows(trackId, disposables)
    : null;
  if (cornerArrows) scene.add(cornerArrows.group);

  const syncImportedMapGround = (root: THREE.Group) => {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (Number.isFinite(box.min.y)) {
      ground.position.y = Math.min(-20, box.min.y - 12);
    }
    if (startLineGroup) {
      startLineGroup.position.y =
        getTrackRoadHeightAt(trackId, startLineAngle) + 0.055;
    }
    if (finishLineGroup) {
      finishLineGroup.position.y =
        getTrackRoadHeightAt(trackId, finishLineAngle) + 0.055;
    }
    roadArrows?.updateHeights();
    cornerArrows?.updateHeights();
  };

  if (trackMeta.mapUrl) {
    loadTrackMap(trackMeta.mapUrl, {
      scale: trackMeta.mapScale ?? 1,
      offsetX: trackMeta.mapOffsetX ?? 0,
      offsetZ: trackMeta.mapOffsetZ ?? 0,
    }, trackMeta.id)
      ?.then((root) => {
        if (disposed) return;
        mapRoot = root;
        root.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = false;
            object.receiveShadow = true;
          }
        });
        scene.add(root);
        syncImportedMapGround(root);
      })
      .catch(() => {
        // Keep the generated circuit if the imported map cannot load.
      });
  } else if (theme.mapUrl) {
    const extent = Math.max(1, trackMeta.maxExtent);
    loadFittedRaceMap(theme.mapUrl, {
      trackId,
      trackExtent: extent,
      mapScale: theme.mapScale,
      rotation: theme.mapRotation,
      yOffset: theme.mapYOffset,
    })
      ?.then((root) => {
        if (disposed) return;
        mapRoot = root;
        root.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = false;
            object.receiveShadow = true;
          }
        });
        scene.add(root);
      })
      .catch(() => {
        // Keep the generated circuit if the optional map cannot load.
      });
  }

  if (!importedMap) {
  // Textured tarmac asphalt band
  const asphaltTexture = createAsphaltTexture(theme, trackMeta.totalLength);
  if (asphaltTexture) disposables.push(asphaltTexture);
  const asphalt = new THREE.MeshStandardMaterial({
    color: asphaltTexture ? 0xffffff : theme.asphaltHex,
    map: asphaltTexture,
    roughness: theme.outdoor ? 0.84 : 0.62,
    metalness: theme.outdoor ? 0.08 : 0.22,
    side: THREE.DoubleSide,
  });
  const trackMesh = createTrackBand(
    trackId,
    0,
    trackMeta.halfWidth * 2,
    0.02,
    asphalt,
    trackSegments,
  );
  trackMesh.receiveShadow = true;
  scene.add(trackMesh);

  // 3D beveled alternating curbs
  scene.add(
    createAlternatingCurbs(trackId, trackMeta.halfWidth, theme, curbSegments),
  );

  // Crisp white track-limit edge lines
  const edgeLineMaterial = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
  const edgeOffset = trackMeta.halfWidth - 1.1;
  scene.add(
    createTrackBand(
      trackId,
      edgeOffset,
      0.36,
      0.036,
      edgeLineMaterial,
      trackSegments,
    ),
    createTrackBand(
      trackId,
      -edgeOffset,
      0.36,
      0.036,
      edgeLineMaterial,
      trackSegments,
    ),
  );

  // 3D Concrete Jersey Barrier Base + Guardrail Beam along both track walls
  const concreteBarrierMat = new THREE.MeshStandardMaterial({
    color: theme.outdoor ? 0x94a3b8 : 0x1e293b,
    roughness: 0.88,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const outerRailMat = theme.outdoor
    ? new THREE.MeshStandardMaterial({
        color: theme.outerRailHex,
        roughness: 0.42,
        metalness: 0.4,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshBasicMaterial({
        color: theme.outerRailHex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      });
  const innerRailMat = theme.outdoor
    ? new THREE.MeshStandardMaterial({
        color: theme.innerRailHex,
        roughness: 0.42,
        metalness: 0.4,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshBasicMaterial({
        color: theme.innerRailHex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      });

  const wallOffset = trackMeta.halfWidth + 0.12;
  scene.add(
    createVerticalBarrierRibbon(
      trackId,
      wallOffset,
      0,
      0.52,
      concreteBarrierMat,
      trackSegments,
    ),
    createVerticalBarrierRibbon(
      trackId,
      -wallOffset,
      0,
      0.52,
      concreteBarrierMat,
      trackSegments,
    ),
    createVerticalBarrierRibbon(
      trackId,
      wallOffset - 0.05,
      0.54,
      0.86,
      outerRailMat,
      trackSegments,
    ),
    createVerticalBarrierRibbon(
      trackId,
      -(wallOffset - 0.05),
      0.54,
      0.86,
      innerRailMat,
      trackSegments,
    ),
  );

  // Instanced center dashes (1 draw call instead of hundreds)
  const dashCount = Math.max(110, Math.round(trackMeta.totalLength / 10));
  const dashMaterial = new THREE.MeshBasicMaterial({
    color: theme.dashHex,
    transparent: true,
    opacity: theme.dashOpacity,
    depthWrite: false,
  });
  const dashes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.014, 2.2),
    dashMaterial,
    dashCount,
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < dashCount; i += 1) {
    const angle = (i / dashCount) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    dummy.position.set(center.x, 0.046, center.z);
    dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    dashes.setMatrixAt(i, dummy.matrix);
  }
  dashes.instanceMatrix.needsUpdate = true;
  dashes.frustumCulled = false;
  scene.add(dashes);

  // Instanced vertical barrier support posts (2 draw calls total)
  const postCount = Math.max(100, Math.round(trackMeta.totalLength / 12));
  const postGeo = new THREE.BoxGeometry(0.16, 0.96, 0.16);
  const outerPosts = new THREE.InstancedMesh(postGeo, outerRailMat, postCount);
  const innerPosts = new THREE.InstancedMesh(postGeo, innerRailMat, postCount);
  for (let i = 0; i < postCount; i += 1) {
    const angle = (i / postCount) * Math.PI * 2;
    const center = trackCenter(angle, trackId);
    const tangent = trackTangent(angle, trackId);
    const nx = tangent.z;
    const nz = -tangent.x;
    const lat = trackMeta.halfWidth + 0.42;
    const yaw = Math.atan2(tangent.x, tangent.z);

    dummy.position.set(center.x + nx * lat, 0.48, center.z + nz * lat);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    outerPosts.setMatrixAt(i, dummy.matrix);

    dummy.position.set(center.x - nx * lat, 0.48, center.z - nz * lat);
    dummy.updateMatrix();
    innerPosts.setMatrixAt(i, dummy.matrix);
  }
  outerPosts.instanceMatrix.needsUpdate = true;
  innerPosts.instanceMatrix.needsUpdate = true;
  outerPosts.frustumCulled = false;
  innerPosts.frustumCulled = false;
  scene.add(outerPosts, innerPosts);
  }

  // Start/finish complex, sector bridges, pit lane, grandstands, safety props, and light poles
  startLineGroup = createStartLine(
    trackId,
    trackMeta.halfWidth,
    theme,
    startLineAngle,
  );
  if (importedMap) {
    startLineGroup.position.y =
      getTrackRoadHeightAt(trackId, startLineAngle) + 0.055;
  }
  scene.add(startLineGroup);
  if (trackMeta.sprint) {
    finishLineGroup = createStartLine(
      trackId,
      trackMeta.halfWidth,
      theme,
      finishLineAngle,
    );
    if (importedMap) {
      finishLineGroup.position.y =
        getTrackRoadHeightAt(trackId, finishLineAngle) + 0.055;
    }
    scene.add(finishLineGroup);
  }
  if (!importedMap) {
    addSectorBridges(scene, trackId, trackMeta.halfWidth, theme);
    addPitAndGrandstandComplex(scene, trackId, trackMeta.halfWidth, theme);
    addCornerSafetyProps(
      scene,
      trackId,
      trackMeta.halfWidth,
      trackMeta.totalLength,
      theme,
      disposables,
    );
    addTrackLightPoles(
      scene,
      trackId,
      trackMeta.halfWidth,
      trackMeta.totalLength,
      theme,
    );
  }

  // Environment-specific 3D models & trackside crowd
  if (!mapTheme) {
    addOutdoorScenery(
      scene,
      trackId,
      theme,
      trackMeta.maxExtent,
      trackMeta.halfWidth,
      disposables,
    );
  }
  if (!importedMap) {
    addTrackCrowd(scene, trackId, trackMeta.halfWidth, trackMeta.totalLength);
  }

  if (theme.stars) {
    const stars = new THREE.BufferGeometry();
    const starPositions: number[] = [];
    for (let i = 0; i < 420; i += 1) {
      const angle = (i / 420) * Math.PI * 2;
      const radius = trackMeta.maxExtent + 60 + ((i * 53) % 180);
      starPositions.push(
        Math.cos(angle) * radius,
        45 + ((i * 71) % 130),
        Math.sin(angle) * radius,
      );
    }
    stars.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(starPositions, 3),
    );
    scene.add(
      new THREE.Points(
        stars,
        new THREE.PointsMaterial({
          color: theme.particleHex,
          size: 0.55,
          transparent: true,
          opacity: 0.72,
        }),
      ),
    );
  }

  return {
    disposeTextures: () => {
      for (const tex of disposables) tex.dispose();
    },
    dispose: () => {
      disposed = true;
      if (mapRoot) {
        scene.remove(mapRoot);
        mapRoot = null;
      }
    },
    getMapRoot: () => mapRoot,
  };
}
