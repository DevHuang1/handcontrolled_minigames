"use client";

import { Chess, Square } from "chess.js";
import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import GameInfo from "@/components/GameInfo";
import { GestureRecognizer } from "@mediapipe/tasks-vision";
import { validateDropTarget } from "@/lib/dropValidation";
import {
  DEFAULT_AVATAR_STYLES,
  type AvatarStyles,
} from "@/lib/avatarStyles";
import {
  HUMAN_EMOTES,
  evaluateHumanEmote,
  humanEmoteMeta,
  type HumanEmoteKind,
  type HumanEmotePose,
} from "@/lib/humanEmotes";
import { createHandDepthTracker } from "@/lib/handDepth";
import {
  classifyHandGesture,
  mapCameraToNdc,
  type CannedGestureCategory,
  type LandmarkPoint,
} from "@/lib/handGesture";
import {
  installMediaPipeConsoleFilter,
} from "@/lib/mediapipe";
import { runMediaPipeInit } from "@/lib/mediapipeFileset";
import { createVideoFrameScheduler } from "@/lib/videoFrameScheduler";
import {
  createPrimaryHandSelector,
  palmCenter,
  palmSpan,
  type HandCandidate,
} from "@/lib/primaryHand";
import { OneEuroFilter } from "@/lib/oneEuroFilter";
import type { MoveProvenance } from "@/lib/provenance";
import { createHuman, createRobot } from "@/lib/avatarModels3D";
import {
  createArenaEnvironment,
  createWoodGrainTexture,
} from "@/lib/arenaEnvironment3D";
import { createArenaVfx } from "@/lib/arenaVfx3D";
import {
  computeNaturalWristOrientation,
  evaluateNaturalHandMove,
  minimumJerk,
} from "@/lib/handKinematics";
import {
  ROBOT_EMOTE_LABELS,
  choosePostMoveEmote,
  chooseRobotMoveStyle,
  computeLookAtCameraAngles,
  createRobotEmote,
  evaluateRobotEmotePose,
  type RobotEmoteKind,
  type RobotEmoteState,
  type RobotMoveStyle,
  type RobotMoveStylePreference,
} from "@/lib/robotEmotes";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

// Keep MediaPipe's stderr INFO lines out of the Next.js dev overlay.
installMediaPipeConsoleFilter();

type HandLandmark = [number, number, number];
type Gesture = "none" | "fist" | "palm";
type CalibrationStep = "off" | "top" | "bottom" | "left" | "right";
type LightingPresetName = "studio" | "warm" | "cool" | "dramatic";

type LightingPreset = {
  ambientColor: number;
  ambientIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fillColor: number;
  fillIntensity: number;
  humanColor: number;
  humanIntensity: number;
  robotColor: number;
  robotIntensity: number;
};

const LIGHTING_PRESETS: Record<LightingPresetName, LightingPreset> = {
  studio: {
    ambientColor: 0xffffff,
    ambientIntensity: 0.7,
    keyColor: 0xfff5e6,
    keyIntensity: 2.4,
    rimColor: 0x38bdf8,
    rimIntensity: 0.85,
    fillColor: 0xf59e0b,
    fillIntensity: 0.28,
    humanColor: 0xffb45b,
    humanIntensity: 0.18,
    robotColor: 0x22d3ee,
    robotIntensity: 0.24,
  },
  warm: {
    ambientColor: 0xffe7c2,
    ambientIntensity: 0.78,
    keyColor: 0xffc078,
    keyIntensity: 2.7,
    rimColor: 0xff8a4c,
    rimIntensity: 0.52,
    fillColor: 0xf59e0b,
    fillIntensity: 0.42,
    humanColor: 0xff9d5b,
    humanIntensity: 0.3,
    robotColor: 0xffb347,
    robotIntensity: 0.12,
  },
  cool: {
    ambientColor: 0xc9e7ff,
    ambientIntensity: 0.82,
    keyColor: 0xb9ddff,
    keyIntensity: 2.15,
    rimColor: 0x4f9cff,
    rimIntensity: 1.15,
    fillColor: 0x38bdf8,
    fillIntensity: 0.32,
    humanColor: 0x60a5fa,
    humanIntensity: 0.16,
    robotColor: 0x67e8f9,
    robotIntensity: 0.34,
  },
  dramatic: {
    ambientColor: 0x718096,
    ambientIntensity: 0.42,
    keyColor: 0xffe0ad,
    keyIntensity: 3.05,
    rimColor: 0x2563eb,
    rimIntensity: 1.35,
    fillColor: 0x7c3aed,
    fillIntensity: 0.2,
    humanColor: 0xf97316,
    humanIntensity: 0.22,
    robotColor: 0x06b6d4,
    robotIntensity: 0.38,
  },
};

const BOARD_SIZE = 8;
const SQUARE_SIZE = 1;
const BOARD_OFFSET = (BOARD_SIZE - 1) * SQUARE_SIZE / 2;
const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const DEFAULT_ORBIT = { theta: Math.PI / 2, phi: 0.84, radius: 19 };
// Gesture intent is confirmed from a short rolling window rather than a run
// of identical frames. Votes carry the classifier's confidence so a string of
// weak guesses cannot outweigh a few decisive ones. The minimum span keeps the
// confirmation time stable as the detection rate adapts to the CPU.
const GESTURE_WINDOW_MS = 520;
const GESTURE_WINDOW_SIZE = 16;
const GESTURE_MIN_WEIGHT = 1.9;
const GESTURE_DOMINANCE = 1.25;
const GESTURE_MIN_SPAN_MS = 95;
const GESTURE_MIN_SCORE = 0.35;
// MediaPipe occasionally drops a hand for a frame or two; keep the grab and
// cursor alive briefly instead of resetting the interaction.
const HAND_LOST_GRACE_MS = 380;

// Hand aiming precision. The One Euro filter suppresses landmark jitter at
// rest but opens up for fast moves, so the cursor is both steadier and less
// laggy than the old fixed-alpha EMA. Beta is tuned for normalized camera
// coordinates sampled at 8–20 Hz.
const HAND_FILTER_MIN_CUTOFF = 0.85;
const HAND_FILTER_BETA = 3.2;
const HAND_FILTER_D_CUTOFF = 1.2;
// A palm spans a stable fraction of the camera frame. A frame whose span
// suddenly changes is almost always a bad detection, so reject it before it
// can yank the cursor across the board.
const HAND_MIN_SPAN = 0.025;
const HAND_SPAN_MIN_RATIO = 0.45;
const HAND_SPAN_MAX_RATIO = 2.1;
const HAND_SPAN_MAX_REJECTS = 2;
// MediaPipe's hand model consumes a small square input (224 px), so a 720p
// camera buys no landmark accuracy while costing a full-resolution decode,
// texture upload and copy for every inference. 640×480 is plenty for 8×8
// board targeting and is dramatically cheaper, especially on dev builds.
const HAND_VIDEO_WIDTH = 640;
const HAND_VIDEO_HEIGHT = 480;
const HAND_VIDEO_FPS = 20;
// Two hands are enough to keep the active hand stable when the other one
// enters the frame; each extra hand costs another gesture inference.
const HAND_MAX_HANDS = 1;
// Infer on a budget instead of as fast as possible. 20 Hz is more than enough
// for a hand cursor (the One Euro filter interpolates the gaps), and the
// governor backs off further when inference is slow. The old 30 Hz target kept
// a CPU core pinned and made the dev server crawl.
const DETECT_MIN_INTERVAL_MS = 50;
const DETECT_MAX_INTERVAL_MS = 120;
const DETECT_INTERVAL_HEADROOM = 2.5;
// With no hand in view there is nothing to aim; poll slowly until one arrives.
const NO_HAND_DETECT_INTERVAL_MS = 120;
// While a move animation owns the board, only wake up often enough to clear
// stale tracking state.
const PAUSED_DETECT_INTERVAL_MS = 200;
// Sticky cursor hysteresis: a slow hand stays locked to its square, while a
// deliberate fast move only needs to clear a small margin.
const STICKY_SLOW_MARGIN = 0.16;
const STICKY_FAST_MARGIN = 0.045;
const STICKY_FAST_SPEED = 1.6;
const DWELL_MS = 2000;
// A hand hovering on a square edge can slip off for a frame or two; keep the
// placement timer alive through a short excursion instead of restarting it.
const DWELL_GRACE_MS = 220;
const PLAYER_MOVE_DURATION = 0.72;
const ROBOT_MOVE_SPEED = 5.2;

function easeInOutCubic(t: number): number {
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

// Reusable temporaries so the per-frame animation loop and the hand-detection
// path never allocate garbage — allocations there cause GC hitches and frame
// drops while the WebGL scene renders.
const _v = new THREE.Vector3();
const _boardCorners = [
  new THREE.Vector3(-BOARD_OFFSET, 0, -BOARD_OFFSET),
  new THREE.Vector3(BOARD_OFFSET, 0, -BOARD_OFFSET),
  new THREE.Vector3(-BOARD_OFFSET, 0, BOARD_OFFSET),
  new THREE.Vector3(BOARD_OFFSET, 0, BOARD_OFFSET),
];

// All 3D pieces of a given color share one base + one accent material instead
// of creating fresh MeshPhysicalMaterials per piece. Material identity must be
// stable so pieces can be merged into single-draw-call geometry at build time.
const pieceMaterials = new Map<
  string,
  { base: THREE.MeshPhysicalMaterial; accent: THREE.MeshPhysicalMaterial }
>();

// Merged piece geometry cache keyed by `${color}${type}` — built once on first
// use, then every rebuild only fabricates lightweight meshes from it.
const pieceGeometryCache = new Map<
  string,
  { base: THREE.BufferGeometry; accent: THREE.BufferGeometry | null }
>();

function getPieceMaterials(color: string) {
  let mats = pieceMaterials.get(color);
  if (!mats) {
    const isWhite = color === "w";
    mats = {
      // Ivory whites are slightly rough with a soft clearcoat — a matte,
      // warm finish that reads as natural rather than plastic. Dark pieces
      // keep a restrained sheen for contrast.
      base: new THREE.MeshPhysicalMaterial({
        color: isWhite ? 0xf1e9d8 : 0x1c1d24,
        roughness: isWhite ? 0.42 : 0.22,
        metalness: isWhite ? 0.0 : 0.2,
        clearcoat: isWhite ? 0.12 : 0.5,
        clearcoatRoughness: isWhite ? 0.45 : 0.25,
        reflectivity: isWhite ? 0.28 : 0.55,
        envMapIntensity: isWhite ? 0.85 : 1.15,
      }),
      accent: new THREE.MeshPhysicalMaterial({
        color: isWhite ? 0xe0d2b8 : 0x272933,
        roughness: isWhite ? 0.5 : 0.28,
        metalness: isWhite ? 0.0 : 0.15,
        clearcoat: isWhite ? 0.1 : 0.35,
        clearcoatRoughness: isWhite ? 0.5 : 0.3,
        envMapIntensity: isWhite ? 0.8 : 1.05,
      }),
    };
    pieceMaterials.set(color, mats);
  }
  return mats;
}

/**
 * A beveled box for armour, furniture and clothing details. Hard 90° edges
 * read as untextured primitives; a small radius catches a highlight on every
 * edge and makes the models look manufactured instead of blocky.
 */
function roundedBoxGeometry(
  width: number,
  height: number,
  depth: number,
  radius = 0.04,
  segments = 2,
): RoundedBoxGeometry {
  const r = Math.max(
    0.001,
    Math.min(radius, Math.min(width, height, depth) / 2 - 0.001),
  );
  return new RoundedBoxGeometry(width, height, depth, segments, r);
}

// Bakes each mesh's local transform into its geometry and merges them into a
// single indexed BufferGeometry, so a piece draws as one call per material.
function mergePieceMeshes(meshes: THREE.Mesh[]): THREE.BufferGeometry | null {
  if (meshes.length === 0) return null;
  const geos: THREE.BufferGeometry[] = [];
  for (const m of meshes) {
    m.updateMatrix();
    const geo = m.geometry.applyMatrix4(m.matrix);
    // Extruded shapes (the knight) are non-indexed while lathes are indexed.
    // Normalise before merging so both can live in the same piece.
    geos.push(geo.index ? geo.toNonIndexed() : geo);
  }
  return mergeGeometries(geos);
}

function squareToPosition(square: string): THREE.Vector3 {
  const file = square.charCodeAt(0) - 97;
  const rank = parseInt(square[1]) - 1;
  return new THREE.Vector3(file - BOARD_OFFSET, 0.15, BOARD_OFFSET - rank);
}

function positionToSquare(x: number, z: number): string | null {
  const f = Math.round(x + BOARD_OFFSET);
  const r = Math.round(BOARD_OFFSET - z);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${FILES[f]}${r + 1}`;
}

// Screen-space NDC band the board occupies for the current camera.
// top = highest square on screen (black's back rank), bottom = lowest (white's
// back rank), left/right = the outermost projected board corners.
function boardNdcBounds(cam: THREE.PerspectiveCamera): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const v = _v;
  let top = -Infinity;
  let bottom = Infinity;
  let left = Infinity;
  let right = -Infinity;
  for (const c of _boardCorners) {
    v.copy(c).project(cam);
    if (v.y > top) top = v.y;
    if (v.y < bottom) bottom = v.y;
    if (v.x < left) left = v.x;
    if (v.x > right) right = v.x;
  }
  return { top, bottom, left, right };
}

type Particle = {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
};

type ParticleField = {
  points: THREE.Points;
  emit: (origin: THREE.Vector3, colorHex: number, count?: number, spread?: number, speed?: number, life?: number, gravity?: number) => void;
  burst: (origin: THREE.Vector3, colorHex: number, count?: number) => void;
  update: (deltaSeconds: number) => void;
};

function createParticleField(
  scene: THREE.Scene,
  capacity = 240,
  spriteMap?: THREE.Texture | null,
): ParticleField {
  const positions = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const particles: Particle[] = Array.from({ length: capacity }, () => ({
    life: 0,
    maxLife: 1,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: -0.3,
    r: 1,
    g: 1,
    b: 1,
  }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.24,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...(spriteMap ? { map: spriteMap } : {}),
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  let cursor = 0;
  const colorScratch = new THREE.Color();

  function emit(
    origin: THREE.Vector3,
    colorHex: number,
    count = 1,
    spread = 0.12,
    speed = 0.45,
    life = 0.7,
    gravity = -0.25,
  ) {
    colorScratch.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const index = cursor;
      cursor = (cursor + 1) % capacity;
      const particle = particles[index];
      particle.life = life * (0.72 + Math.random() * 0.56);
      particle.maxLife = particle.life;
      particle.x = origin.x + (Math.random() - 0.5) * spread;
      particle.y = origin.y + (Math.random() - 0.5) * spread;
      particle.z = origin.z + (Math.random() - 0.5) * spread;
      particle.vx = (Math.random() - 0.5) * speed;
      particle.vy = (Math.random() - 0.25) * speed;
      particle.vz = (Math.random() - 0.5) * speed;
      particle.gravity = gravity;
      particle.r = colorScratch.r;
      particle.g = colorScratch.g;
      particle.b = colorScratch.b;
      positions[index * 3] = particle.x;
      positions[index * 3 + 1] = particle.y;
      positions[index * 3 + 2] = particle.z;
      colors[index * 3] = particle.r;
      colors[index * 3 + 1] = particle.g;
      colors[index * 3 + 2] = particle.b;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }

  return {
    points,
    emit,
    burst: (origin, colorHex, count = 18) => emit(origin, colorHex, count, 0.34, 1.15, 0.82, -0.72),
    update: (deltaSeconds) => {
      let active = false;
      for (let index = 0; index < capacity; index++) {
        const particle = particles[index];
        if (particle.life <= 0) {
          colors[index * 3] = 0;
          colors[index * 3 + 1] = 0;
          colors[index * 3 + 2] = 0;
          continue;
        }
        active = true;
        particle.life = Math.max(0, particle.life - deltaSeconds);
        particle.vy += particle.gravity * deltaSeconds;
        particle.x += particle.vx * deltaSeconds;
        particle.y += particle.vy * deltaSeconds;
        particle.z += particle.vz * deltaSeconds;
        const fade = particle.life / particle.maxLife;
        positions[index * 3] = particle.x;
        positions[index * 3 + 1] = particle.y;
        positions[index * 3 + 2] = particle.z;
        colors[index * 3] = particle.r * fade;
        colors[index * 3 + 1] = particle.g * fade;
        colors[index * 3 + 2] = particle.b * fade;
      }
      if (active) {
        geometry.attributes.position.needsUpdate = true;
        geometry.attributes.color.needsUpdate = true;
      }
    },
  };
}

function createPieceGeometry(type: string, color: string): THREE.Group {
  const group = new THREE.Group();
  const { base: baseMat, accent: accentMat } = getPieceMaterials(color);

function lathe(points: [number, number][], segments = 56): THREE.Mesh {
    const vec2 = points.map(([x, y]) => new THREE.Vector2(x, y));
    const m = new THREE.Mesh(new THREE.LatheGeometry(vec2, segments), baseMat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  // Shared foot: a flared bowl with a rolled lower edge and a beveled
  // shoulder. Every piece's stem sprouts from y ≈ 0.13 so the set reads as
  // one coherent, hand-turned design.
  function base(yOffset: number, scale = 1): THREE.Mesh {
    const b = lathe([
      [0, 0],
      [0.18 * scale, 0],
      [0.27 * scale, 0.004],
      [0.325 * scale, 0.014],
      [0.355 * scale, 0.032],
      [0.36 * scale, 0.052],
      [0.348 * scale, 0.072],
      [0.305 * scale, 0.092],
      [0.245 * scale, 0.108],
      [0.198 * scale, 0.12],
      [0.172 * scale, 0.13],
    ]);
    b.position.y = yOffset;
    return b;
  }

// Decorative accent ring seat where the stem meets the foot.
  function seatRing(scale = 1): THREE.Mesh {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(0.205 * scale, 0.02, 12, 30),
      accentMat,
    );
    r.rotation.x = Math.PI / 2;
    r.position.y = 0.105;
    return r;
  }

  // Accent torus that hugs a stem at `radius`/`y`.
  function accentRing(radius: number, y: number, tube = 0.02): THREE.Mesh {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 12, 26),
      accentMat,
    );
    r.rotation.x = Math.PI / 2;
    r.position.y = y;
    return r;
  }

  switch (type) {
    case "p": {
      // Pawn: foot, swelling shoulder, neck ring and round head
      const body = lathe([
        [0.16, 0.13],
        [0.16, 0.185],
        [0.185, 0.235],
        [0.212, 0.275],
        [0.19, 0.32],
        [0.155, 0.365],
        [0.13, 0.405],
        [0.142, 0.43],
      ]);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 22, 18),
        baseMat,
      );
      head.position.y = 0.545;
      head.scale.y = 0.82;
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.132, 0.022, 12, 26),
        accentMat,
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.44;
      group.add(base(0), seatRing(), body, head, collar);
      break;
    }
    case "n": {
      // Knight: a real horse-head silhouette (forehead, ears, muzzle, jaw and
      // arched neck) extruded with a soft bevel instead of a stack of spheres.
      // The mane is a row of accent beads following the back of the neck.
      const bodyMesh = lathe([
        [0.15, 0.13],
        [0.15, 0.19],
        [0.178, 0.235],
        [0.158, 0.28],
        [0.135, 0.325],
      ]);

      const profile = new THREE.Shape();
      profile.moveTo(-0.055, 0.26);
      profile.lineTo(0.075, 0.26);
      profile.quadraticCurveTo(0.13, 0.35, 0.115, 0.435);
      profile.quadraticCurveTo(0.145, 0.465, 0.235, 0.462);
      profile.quadraticCurveTo(0.315, 0.462, 0.335, 0.492);
      profile.quadraticCurveTo(0.35, 0.525, 0.325, 0.555);
      profile.quadraticCurveTo(0.27, 0.585, 0.205, 0.592);
      profile.quadraticCurveTo(0.155, 0.6, 0.13, 0.64);
      profile.quadraticCurveTo(0.095, 0.675, 0.075, 0.725);
      profile.quadraticCurveTo(0.06, 0.75, 0.04, 0.728);
      profile.quadraticCurveTo(0.025, 0.7, 0.005, 0.688);
      profile.quadraticCurveTo(-0.055, 0.655, -0.085, 0.6);
      profile.quadraticCurveTo(-0.12, 0.52, -0.105, 0.44);
      profile.quadraticCurveTo(-0.09, 0.35, -0.055, 0.26);

      const headGeo = new THREE.ExtrudeGeometry(profile, {
        depth: 0.17,
        steps: 1,
        curveSegments: 16,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 3,
      });
      headGeo.translate(0, 0, 0.015);
      const head = new THREE.Mesh(headGeo, baseMat);
      head.castShadow = true;
      head.receiveShadow = true;

      for (let i = 0; i < 4; i++) {
        const bead = new THREE.Mesh(
          new THREE.SphereGeometry(0.03 - i * 0.003, 12, 9),
          accentMat,
        );
        bead.position.set(-0.102 + i * 0.004, 0.43 + i * 0.058, 0.1);
        bead.scale.set(1.15, 0.9, 0.75);
        group.add(bead);
      }
      group.add(head);
      for (const z of [0.198, 0.002]) {
        const nostril = new THREE.Mesh(
          new THREE.SphereGeometry(0.016, 10, 8),
          accentMat,
        );
        nostril.position.set(0.305, 0.508, z);
        nostril.scale.set(1.1, 0.65, 0.45);
        const eye = new THREE.Mesh(
          new THREE.SphereGeometry(0.019, 10, 8),
          accentMat,
        );
        eye.position.set(0.203, 0.603, z);
        eye.scale.set(0.85, 0.8, 0.5);
        group.add(nostril, eye);
      }

      group.add(base(0, 0.95), seatRing(0.95), bodyMesh);
      break;
    }
    case "b": {
      // Bishop: turned stem and a pointed onion-dome mitre with a diagonal
      // accent slit. The lathe profile gives the dome a proper shoulder
      // instead of a squashed sphere.
      const bodyMesh = lathe([
        [0.155, 0.13],
        [0.155, 0.21],
        [0.16, 0.28],
        [0.14, 0.36],
        [0.12, 0.43],
        [0.105, 0.5],
        [0.09, 0.545],
      ]);
      const mitre = lathe(
        [
          [0, 0],
          [0.09, 0],
          [0.112, 0.01],
          [0.12, 0.032],
          [0.118, 0.06],
          [0.108, 0.09],
          [0.09, 0.12],
          [0.064, 0.147],
          [0.034, 0.165],
          [0, 0.172],
        ],
        48,
      );
      mitre.position.y = 0.545;
      const slit = new THREE.Mesh(
        new THREE.BoxGeometry(0.016, 0.095, 0.024),
        accentMat,
      );
      slit.position.set(0, 0.655, 0.086);
      slit.rotation.z = -0.38;
      group.add(
        base(0),
        seatRing(),
        bodyMesh,
        accentRing(0.115, 0.52),
        mitre,
        slit,
      );
      break;
    }
    case "r": {
      // Rook: foot, column, crown disc and crenellated merlons
      const column = lathe([
        [0.145, 0.13],
        [0.15, 0.2],
        [0.14, 0.28],
        [0.125, 0.36],
        [0.135, 0.43],
        [0.152, 0.475],
        [0.168, 0.505],
      ]);
      const crownDisk = lathe(
        [
          [0, 0],
          [0.185, 0],
          [0.212, 0.008],
          [0.22, 0.03],
          [0.216, 0.052],
          [0.195, 0.068],
          [0.16, 0.075],
          [0, 0.075],
        ],
        48,
      );
      crownDisk.position.y = 0.505;
      const crownLip = accentRing(0.206, 0.585, 0.012);
      const merlons: THREE.Mesh[] = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const m = new THREE.Mesh(
          roundedBoxGeometry(0.052, 0.088, 0.052, 0.012, 2),
          accentMat,
        );
        m.position.set(Math.cos(angle) * 0.2, 0.605, Math.sin(angle) * 0.2);
        merlons.push(m);
      }
      group.add(
        base(0, 0.95),
        seatRing(0.95),
        column,
        crownDisk,
        crownLip,
        accentRing(0.16, 0.5),
        ...merlons,
      );
      break;
    }
    case "q": {
      // Queen: foot, graceful body, coronet with spikes + finial ball
      const bodyMesh = lathe([
        [0.155, 0.13],
        [0.155, 0.22],
        [0.17, 0.3],
        [0.16, 0.38],
        [0.145, 0.46],
        [0.135, 0.52],
        [0.13, 0.56],
      ]);
      const spikes: THREE.Mesh[] = [];
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const s = new THREE.Mesh(
          new THREE.ConeGeometry(0.028, 0.11, 8),
          accentMat,
        );
        s.position.set(Math.cos(angle) * 0.15, 0.625, Math.sin(angle) * 0.15);
        spikes.push(s);
        const pearl = new THREE.Mesh(
          new THREE.SphereGeometry(0.013, 10, 8),
          accentMat,
        );
        pearl.position.set(
          Math.cos(angle) * 0.15,
          0.682,
          Math.sin(angle) * 0.15,
        );
        spikes.push(pearl);
      }
      const topBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 12, 10),
        accentMat,
      );
      topBall.position.y = 0.665;
      group.add(
        base(0),
        seatRing(),
        bodyMesh,
        accentRing(0.14, 0.55),
        accentRing(0.155, 0.585, 0.022),
        ...spikes,
        topBall,
      );
      break;
    }
    case "k": {
      // King: foot, tallest body, crown band, finial ball and cross
      const bodyMesh = lathe([
        [0.155, 0.13],
        [0.155, 0.24],
        [0.17, 0.32],
        [0.155, 0.4],
        [0.14, 0.48],
        [0.13, 0.55],
        [0.125, 0.6],
      ]);
      const crownBand = accentRing(0.128, 0.605, 0.02);
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 12, 10),
        accentMat,
      );
      ball.position.y = 0.645;
      const crossV = new THREE.Mesh(
        roundedBoxGeometry(0.045, 0.16, 0.045, 0.01, 2),
        accentMat,
      );
      crossV.position.y = 0.72;
      const crossH = new THREE.Mesh(
        roundedBoxGeometry(0.11, 0.035, 0.045, 0.01, 2),
        accentMat,
      );
      crossH.position.y = 0.76;
      group.add(base(0), seatRing(), bodyMesh, crownBand, ball, crossV, crossH);
      break;
    }
  }

  // Merge each material's sub-meshes into one geometry so each piece renders
  // as a single draw call per material instead of one per lathe/sphere/cone
  // (a queen, for example, dropped from ~10 meshes to 2). Geometry depends
  // only on (type, color), so it's computed once and shared across rebuilds.
  const cacheKey = `${color}${type}`;
  let cached = pieceGeometryCache.get(cacheKey);
  if (!cached) {
    const baseParts: THREE.Mesh[] = [];
    const accentParts: THREE.Mesh[] = [];
    for (const child of group.children) {
      if (child instanceof THREE.Mesh) {
        (child.material === accentMat ? accentParts : baseParts).push(child);
      }
    }
    const mergedBase = mergePieceMeshes(baseParts);
    const mergedAccent = mergePieceMeshes(accentParts);
    if (!mergedBase) throw new Error(`Piece ${cacheKey} has no base geometry`);
    cached = { base: mergedBase, accent: mergedAccent ?? null };
    pieceGeometryCache.set(cacheKey, cached);
  }
  group.clear();
  const baseMesh = new THREE.Mesh(cached.base, baseMat);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);
  if (cached.accent) {
    const accentMesh = new THREE.Mesh(cached.accent, accentMat);
    accentMesh.castShadow = true;
    accentMesh.receiveShadow = true;
    group.add(accentMesh);
  }

  return group;
}

function disposeThreeResources(roots: THREE.Object3D[]) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  for (const root of roots) {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry);
      const objectMaterials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of objectMaterials) materials.add(material);
    });
  }

  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

// Avatar 3D builders (createRobot, createHuman, createArticulatedHand) live in @/lib/avatarModels3D.

type RobotAnim = {
  style: RobotMoveStyle;
  waypoints: { pos: THREE.Vector3; carry: boolean; pieceY: number }[];
  piece: THREE.Group | null;
  fromPos: THREE.Vector3;
  dropPos: THREE.Vector3;
  secondaryPiece: THREE.Group | null;
  capturedPiece: THREE.Group | null;
  secondaryFrom: THREE.Vector3 | null;
  secondaryTo: THREE.Vector3 | null;
  seg: number;
  t: number;
  elapsed: number;
  speed: number;
  totalDuration: number;
  attached: boolean;
  laserFired: boolean;
  captureDetonated: boolean;
  done: () => void;
};

export type ReplayMove = {
  from: string;
  to: string;
  san: string;
  color: "w" | "b";
  flags: string;
  promotion?: string;
  provenance?: MoveProvenance;
};

export type ReplayGame = {
  id: string;
  label: string;
  /** Starting position for training/custom games; omitted = standard chess. */
  startFen?: string;
  moves: ReplayMove[];
};

type Simulation3DProps = {
  chessRef: React.MutableRefObject<Chess>;
  gamePosition: string;
  onMoveExecuted: () => void;
  /** Which side the local hand controls. Multiplayer assigns this per room. */
  playerColor?: "w" | "b";
  /** Human vs human: hide the robot and skip its move animations. */
  multiplayerActive?: boolean;
  /** Freeze hand/pointer moves while the multiplayer lobby is open. */
  inputLocked?: boolean;
  /** Which player/opponent avatar models the arena should build. */
  avatarStyles?: AvatarStyles;
  onOpenMultiplayer?: () => void;
  onOpenAvatarStudio?: () => void;
  /** Called after a local player emote is accepted (used to relay in MP). */
  onLocalEmote?: (kind: HumanEmoteKind) => void;
  /** Publish the arena camera so face sharing can reuse the same stream. */
  onCameraStream?: (stream: MediaStream | null) => void;
  liveAiMode?: "off" | "minimax" | "mcts";
  liveAiDepth?: number;
  onLiveAiModeChange?: (mode: "off" | "minimax" | "mcts") => void;
  onLiveAiDepthChange?: (depth: number) => void;
  onAnimationStateChange?: (animating: boolean) => void;
  replayActive?: boolean;
  replayGames?: ReplayGame[];
  replayGameId?: string;
  replayMoveIndex?: number;
  replayPlaying?: boolean;
  replayBusy?: boolean;
  replayAnimate?: boolean;
  onReplaySelect?: (gameId: string) => void;
  onReplayStep?: (direction: -1 | 1) => void;
  onReplayPlayingChange?: (playing: boolean) => void;
  progress?: { xp: number; level?: number };
  gameResult?: "win" | "loss" | "draw" | "resign" | null;
  onResign?: () => void;
  setStatusMessage: (msg: string) => void;
  onExit: () => void;
  theme?: "dark" | "light";
};

export default function Simulation3D({
  chessRef,
  gamePosition,
  onMoveExecuted,
  playerColor = "w",
  multiplayerActive = false,
  inputLocked = false,
  avatarStyles = DEFAULT_AVATAR_STYLES,
  onOpenMultiplayer,
  onOpenAvatarStudio,
  onLocalEmote,
  onCameraStream,
  liveAiMode = "off",
  liveAiDepth = 3,
  onLiveAiModeChange,
  onLiveAiDepthChange,
  onAnimationStateChange,
  replayActive = false,
  replayGames = [],
  replayGameId = "current",
  replayMoveIndex = -1,
  replayPlaying = false,
  replayBusy = false,
  replayAnimate = false,
  onReplaySelect,
  onReplayStep,
  onReplayPlayingChange,
  progress,
  gameResult = null,
  onResign,
  setStatusMessage,
  onExit,
  theme = "dark",
}: Simulation3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pieceAssetsRef = useRef(new Map<string, THREE.Group>());
  const cancelAnimationsRef = useRef<() => void>(() => {});
  const sceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    pieces: Map<string, THREE.Group>;
    selectionRing: THREE.Mesh;
    tileMeshes: THREE.Mesh[];
    destHighlight: THREE.Mesh;
    cursorRing: THREE.Mesh;
    robot: THREE.Group;
    startRobotAnim: (from: string, to: string, flags: string, done: () => void) => void;
  } | null>(null);
  const animRef = useRef<number>(0);
  const camOrbit = useRef({ ...DEFAULT_ORBIT });
  const finger3dRef = useRef<{ x: number; z: number } | null>(null);
  const selectedRef = useRef<string | null>(null);
  const legalRef = useRef<string[]>([]);
  const hoveredRef = useRef<string | null>(null);
  const robotAnimatingRef = useRef(false);
  const playerAnimatingRef = useRef(false);
  const pendingGamePositionRef = useRef<string | null>(null);
  const liveAiModeRef = useRef(liveAiMode);
  const onAnimationStateChangeRef = useRef(onAnimationStateChange);
  const replayActiveRef = useRef(replayActive);
  const replayAnimateRef = useRef(replayAnimate);
  const gamePositionRef = useRef(gamePosition);
  const firstRunRef = useRef(true);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legalSquares, setLegalSquares] = useState<string[]>([]);
  const [webglError, setWebglError] = useState(false);
  const [cameraUnavailable, setCameraUnavailable] = useState(false);
  const [handActive, setHandActive] = useState(false);
  const [gestureLabel, setGestureLabel] = useState("");
  const [handCount, setHandCount] = useState(0);
  const [hoveredSquare, setHoveredSquare] = useState<string | null>(null);
  const [, forceUpdate] = useState(0);
  const calibModeRef = useRef<CalibrationStep>("off");
  const [calibMode, setCalibMode] = useState<CalibrationStep>("off");
  const calibRef = useRef<{
    topY: number | null;
    bottomY: number | null;
    leftX: number | null;
    rightX: number | null;
  }>({ topY: null, bottomY: null, leftX: null, rightX: null });
  const lastHandPosRef = useRef<{ x: number; y: number } | null>(null);
  const [lightingPreset, setLightingPreset] = useState<LightingPresetName>("studio");
  const [lightingStrength, setLightingStrength] = useState(1);
  const [shadowsEnabled, setShadowsEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  const [autoTauntsEnabled, setAutoTauntsEnabled] = useState(true);
  const [aiControlsOpen, setAiControlsOpen] = useState(true);
  const autoTauntsRef = useRef(true);
  const [robotMoveStylePref, setRobotMoveStylePref] =
    useState<RobotMoveStylePreference>("auto");
  const robotMoveStyleRef = useRef<RobotMoveStylePreference>("auto");
  const [activeEmoteBanner, setActiveEmoteBanner] = useState<{
    kind: RobotEmoteKind;
    quip: string;
  } | null>(null);
  const triggerRobotEmoteRef = useRef<
    (kind: RobotEmoteKind, customQuip?: string) => void
  >(() => {});
  const [humanEmoteBanner, setHumanEmoteBanner] = useState<{
    kind: HumanEmoteKind;
    emoji: string;
    label: string;
  } | null>(null);
  const triggerHumanEmoteRef = useRef<
    (kind: HumanEmoteKind) => boolean
  >(() => false);
  const audioUnlockRef = useRef<() => void>(() => {});
  const lightingSettingsRef = useRef({
    preset: "studio" as LightingPresetName,
    strength: 1,
    shadows: true,
  });

  const triggerRerender = useCallback(() => forceUpdate((n) => n + 1), []);

  // Keep lighting controls in refs so the render loop can apply them without
  // pushing per-frame values through React state.
  // eslint-disable-next-line react-hooks/refs
  lightingSettingsRef.current = {
    preset: lightingPreset,
    strength: lightingStrength,
    shadows: shadowsEnabled,
  };
  // eslint-disable-next-line react-hooks/refs
  soundEnabledRef.current = soundEnabled;
  // eslint-disable-next-line react-hooks/refs
  autoTauntsRef.current = autoTauntsEnabled;
  // eslint-disable-next-line react-hooks/refs
  robotMoveStyleRef.current = robotMoveStylePref;
  const celebratedOutcomeRef = useRef<string | null>(null);

  // Which colour the local hand drives, and whether the opponent is a human.
  // Declared before the board-sync effect so the refs are current when it
  // runs on the same render that multiplayer activates.
  const playerColorRef = useRef(playerColor);
  const multiplayerActiveRef = useRef(multiplayerActive);
  const inputLockedRef = useRef(inputLocked);
  const gameResultRef = useRef(gameResult);
  const onCameraStreamRef = useRef(onCameraStream);
  useEffect(() => {
    playerColorRef.current = playerColor;
    multiplayerActiveRef.current = multiplayerActive;
    inputLockedRef.current = inputLocked;
    gameResultRef.current = gameResult;
    onCameraStreamRef.current = onCameraStream;
  }, [playerColor, multiplayerActive, inputLocked, gameResult, onCameraStream]);

  // Trigger an over-the-top victory celebration whenever the player loses or resigns
  useEffect(() => {
    if (!gameResult) {
      celebratedOutcomeRef.current = null;
      return;
    }
    if (multiplayerActive) return;
    if (
      (gameResult === "loss" || gameResult === "resign") &&
      celebratedOutcomeRef.current !== gameResult
    ) {
      celebratedOutcomeRef.current = gameResult;
      const quip =
        gameResult === "resign"
          ? "HAHA! You resigned?! Victory dance activated!"
          : "CHECKMATE! Bow down to the silicon champion!";
      triggerRobotEmoteRef.current("celebrate", quip);
    }
  }, [gameResult, multiplayerActive]);

  const rebuildPieces = useCallback((chess: Chess, scene: THREE.Scene, pieces: Map<string, THREE.Group>) => {
    for (const [, mesh] of pieces) scene.remove(mesh);
    pieces.clear();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = board[r][f];
        if (!piece) continue;
        const sq = `${FILES[f]}${8 - r}` as Square;
        const pos = squareToPosition(sq);
        const key = `${piece.color}${piece.type}`;
        let asset = pieceAssetsRef.current.get(key);
        if (!asset) {
          asset = createPieceGeometry(piece.type, piece.color);
          pieceAssetsRef.current.set(key, asset);
        }
        const group = asset.clone(true);
        group.position.copy(pos);
        group.userData = { square: sq, type: piece.type, color: piece.color };
        scene.add(group);
        pieces.set(sq, group);
      }
    }
  }, []);

  useEffect(() => {
    liveAiModeRef.current = liveAiMode;
    onAnimationStateChangeRef.current = onAnimationStateChange;
    replayActiveRef.current = replayActive;
    replayAnimateRef.current = replayAnimate;
  }, [liveAiMode, onAnimationStateChange, replayActive, replayAnimate]);

  // Rebuild 3D pieces when the board FEN changes (user move, bot move, or reset)
  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    if (playerAnimatingRef.current) {
      pendingGamePositionRef.current = gamePosition;
      return;
    }
    pendingGamePositionRef.current = null;
    if (robotAnimatingRef.current) {
      cancelAnimationsRef.current();
    }
    if (firstRunRef.current) {
      firstRunRef.current = false;
      rebuildPieces(chessRef.current, s.scene, s.pieces);
      return;
    }
    const chess = chessRef.current;
    const history = chess.history({ verbose: true });
    const last = history[history.length - 1];

    if (
      last &&
      !multiplayerActiveRef.current &&
      (last.color === "b" || liveAiModeRef.current !== "off" || (replayActiveRef.current && replayAnimateRef.current)) &&
      s.startRobotAnim &&
      !robotAnimatingRef.current
    ) {
      onAnimationStateChangeRef.current?.(true);
      s.startRobotAnim(last.from, last.to, last.flags, () => {
        rebuildPieces(chessRef.current, s.scene, s.pieces);
        setSelectedSquare(null);
        setLegalSquares([]);
        robotAnimatingRef.current = false;
        onAnimationStateChangeRef.current?.(false);
      });
    } else {
      rebuildPieces(chess, s.scene, s.pieces);
      setSelectedSquare(null);
      setLegalSquares([]);
      onAnimationStateChangeRef.current?.(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gamePosition, rebuildPieces]);

  // Keep a ref to the latest onMoveExecuted so the mount-only effect always calls the current one
  const onMoveRef = useRef(onMoveExecuted);
  useEffect(() => {
    onMoveRef.current = onMoveExecuted;
  }, [onMoveExecuted]);

  // Sync refs during render so the detect loop closure has up-to-date values
  // eslint-disable-next-line react-hooks/refs
  gamePositionRef.current = gamePosition;
  // eslint-disable-next-line react-hooks/refs
  selectedRef.current = selectedSquare;
  // eslint-disable-next-line react-hooks/refs
  legalRef.current = legalSquares;
  // eslint-disable-next-line react-hooks/refs
  hoveredRef.current = hoveredSquare;

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const w = container.clientWidth;
    const h = container.clientHeight;

    let debugApi: Record<string, unknown> | null = null;
    const isE2ETest = process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("e2e");
    const scene = new THREE.Scene();
    // Ultra-modern studio background with smooth gradient radial lighting
    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = 512;
    bgCanvas.height = 512;
    const bgCtx = bgCanvas.getContext("2d");
    if (bgCtx) {
      const isLight = theme === "light";
      const grad = bgCtx.createRadialGradient(256, 180, 40, 256, 256, 360);
      if (isLight) {
        grad.addColorStop(0, "#faf5ea");
        grad.addColorStop(0.5, "#efe5d2");
        grad.addColorStop(1, "#d8cbb2");
      } else {
        grad.addColorStop(0, "#1a1d28");
        grad.addColorStop(0.5, "#0f1118");
        grad.addColorStop(1, "#07080c");
      }
      bgCtx.fillStyle = grad;
      bgCtx.fillRect(0, 0, 512, 512);
    }
    const bgTex = new THREE.CanvasTexture(bgCanvas);
    bgTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = bgTex;
    scene.fog = theme === "light"
      ? new THREE.Fog(0xd8cbb2, 24, 64)
      : new THREE.Fog(0x07080c, 24, 64);

    const camera = new THREE.PerspectiveCamera(35, w / h, 0.1, 100);
    camera.position.set(0, 12.5, 13.8);
    camera.lookAt(0, 0, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch (error) {
      // Some machines/browsers refuse the high-performance context (GPU
      // blocklists, low memory). Try a conservative context before giving up.
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
      } catch (fallbackError) {
        console.error("3D renderer unavailable:", fallbackError ?? error);
        window.requestAnimationFrame(() => setWebglError(true));
        return;
      }
    }
    renderer.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        console.error("3D WebGL context lost");
        setWebglError(true);
      },
      { once: true },
    );
    const isLowPowerDevice = (navigator.hardwareConcurrency ?? 8) <= 4;
    const pixelRatioCap = isLowPowerDevice ? 1.25 : 1.5;
    renderer.setSize(w, h);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
    renderer.shadowMap.enabled = !isLowPowerDevice;
// PCFShadowMap samples a single texel kernel while PCFSoftShadowMap runs a
    // 3x3 PCF loop per pixel — roughly double the shadow fill cost with no
    // visible difference at this scene's scale.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // With IBL filling the scene we can expose for a more natural mid-range.
    renderer.toneMappingExposure = 1.0;
    container.prepend(renderer.domElement);

    const isThemeLight = theme === "light";

    // Image-based lighting: a PMREM-mapped studio environment gives the
    // physical materials (pieces use MeshPhysicalMaterial with clearcoat and
    // the pedestal is metallic) real reflections and ambient detail that
    // plain lights can't produce.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envMap = pmrem.fromScene(envScene, 0.04).texture;
    envScene.dispose();
    scene.environment = envMap;
    scene.environmentIntensity = isThemeLight ? 0.55 : 0.42;
    pmrem.dispose();

    // Only a whisper of ambient — the environment supplies the base fill now.
    const ambient = new THREE.AmbientLight(0xffffff, isThemeLight ? 0.35 : 0.22);
    scene.add(ambient);

// Warm key light (the only shadow caster) from front-left
    const keyLight = new THREE.DirectionalLight(isThemeLight ? 0xfff2e0 : 0xffd9b3, 2.2);
    keyLight.position.set(6, 14, 8);
    keyLight.castShadow = !isLowPowerDevice;
    keyLight.shadow.mapSize.set(isLowPowerDevice ? 512 : 1024, isLowPowerDevice ? 512 : 1024);
    keyLight.shadow.bias = -0.0001;
    keyLight.shadow.normalBias = 0.03;
    keyLight.shadow.radius = 2;
    // Cover the whole arena (pieces, robot at z=-5.6, human at z=7) so no
    // caster falls outside the shadow frustum.
    const keyShadowCam = keyLight.shadow.camera;
    keyShadowCam.left = -8;
    keyShadowCam.right = 8;
    keyShadowCam.top = 8;
    keyShadowCam.bottom = -8;
    keyShadowCam.updateProjectionMatrix();
    scene.add(keyLight);

    // Cool fill from the opposite lower side — opens up the shadow side
    const fillLight = new THREE.DirectionalLight(
      isThemeLight ? 0x9bc9ff : 0x8ab4ff,
      isThemeLight ? 0.7 : 0.42,
    );
    fillLight.position.set(-9, 5, 6);
    scene.add(fillLight);

    // Warm rim from behind — lifts the figures off the dark background
    const rimLight = new THREE.DirectionalLight(0xffb469, isThemeLight ? 0.5 : 0.85);
    rimLight.position.set(-2, 9, -9);
    scene.add(rimLight);

    // Localized lights give the figures readable silhouettes and let active
    // gestures create a soft, responsive pool of light near the board.
    const gestureLight = new THREE.PointLight(0xf59e0b, 0.28, 18, 2);
    gestureLight.position.set(0, 5.5, 2.5);
    scene.add(gestureLight);
    const humanLight = new THREE.PointLight(0xffb45b, 0.18, 7, 2);
    humanLight.position.set(0, 2.7, 5.2);
    scene.add(humanLight);
    const robotLight = new THREE.PointLight(0x22d3ee, 0.24, 7, 2);
    robotLight.position.set(0, 3.2, -4.4);
    scene.add(robotLight);
    const interactionLight = new THREE.PointLight(0x7dd3fc, 0, 5.5, 2);
    interactionLight.position.set(0, 1.7, 0);
    scene.add(interactionLight);

    // Studio pedestal table surface
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(14, 15, 0.5, 64),
      new THREE.MeshStandardMaterial({
        color: 0x111218,
        roughness: 0.4,
        metalness: 0.2,
      }),
    );
    pedestal.position.y = -0.27;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    // Beveled hardwood frame surrounding the board
    const frameMesh = new THREE.Mesh(
      roundedBoxGeometry(9.6, 0.16, 9.6, 0.06, 2),
      new THREE.MeshStandardMaterial({
        color: 0x1a1b24,
        roughness: 0.35,
        metalness: 0.15,
      }),
    );
    frameMesh.position.y = -0.09;
    frameMesh.receiveShadow = true;
    scene.add(frameMesh);

// Board tiles are merged into two draw calls (light + dark) instead of 64
    // individual boxes — 32 fewer draw calls, zero visual change.
    const lightWoodTex = createWoodGrainTexture("#efe0c6", "#c5ad85", 4);
    const darkWoodTex = createWoodGrainTexture("#755439", "#422916", 4);
    const lightTileMat = new THREE.MeshPhysicalMaterial({
      color: lightWoodTex ? 0xffffff : 0xeedec5,
      ...(lightWoodTex ? { map: lightWoodTex } : {}),
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.22,
      clearcoatRoughness: 0.36,
    });
    const darkTileMat = new THREE.MeshPhysicalMaterial({
      color: darkWoodTex ? 0xffffff : 0x75563b,
      ...(darkWoodTex ? { map: darkWoodTex } : {}),
      roughness: 0.4,
      metalness: 0.05,
      clearcoat: 0.28,
      clearcoatRoughness: 0.32,
    });
    const lightTileGeos: THREE.BufferGeometry[] = [];
    const darkTileGeos: THREE.BufferGeometry[] = [];

    const haloMaterial = new THREE.MeshBasicMaterial({
      color: theme === "light" ? 0x0f766e : 0x22d3ee,
      transparent: true,
      opacity: theme === "light" ? 0.16 : 0.24,
    });
    const arenaHalo = new THREE.Mesh(
      new THREE.TorusGeometry(6.7, 0.035, 8, 96),
      haloMaterial,
    );
    arenaHalo.rotation.x = Math.PI / 2;
    arenaHalo.position.y = -0.22;
    scene.add(arenaHalo);

    const innerHaloMaterial = new THREE.MeshBasicMaterial({
      color: theme === "light" ? 0xd97706 : 0xf59e0b,
      transparent: true,
      opacity: 0.12,
    });
    const innerHalo = new THREE.Mesh(
      new THREE.TorusGeometry(5.25, 0.018, 8, 96),
      innerHaloMaterial,
    );
    innerHalo.rotation.x = Math.PI / 2;
    innerHalo.position.y = -0.18;
    scene.add(innerHalo);

    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let f = 0; f < BOARD_SIZE; f++) {
        const isLight = (r + f) % 2 === 0;
        const tile = new THREE.Mesh(
          new THREE.BoxGeometry(SQUARE_SIZE * 0.94, 0.05, SQUARE_SIZE * 0.94),
        );
        tile.position.set(f - BOARD_OFFSET, -0.015, r - BOARD_OFFSET);
        tile.updateMatrix();
        (isLight ? lightTileGeos : darkTileGeos).push(
          tile.geometry.applyMatrix4(tile.matrix),
        );
      }
    }
    const mergedLightTiles = new THREE.Mesh(
      mergeGeometries(lightTileGeos)!,
      lightTileMat,
    );
    const mergedDarkTiles = new THREE.Mesh(
      mergeGeometries(darkTileGeos)!,
      darkTileMat,
    );
    mergedLightTiles.receiveShadow = true;
    mergedDarkTiles.receiveShadow = true;
    scene.add(mergedLightTiles, mergedDarkTiles);
    const tileMeshes: THREE.Mesh[] = [mergedLightTiles, mergedDarkTiles];

    const pieces = new Map<string, THREE.Group>();
    const arenaEnv = createArenaEnvironment(scene, "chess", {
      backdropOnly: true,
      floorY: -0.52,
    });
    arenaEnv.group.visible = !isE2ETest;
    const arenaVfx = createArenaVfx(scene, isLowPowerDevice);
    arenaVfx.root.visible = !isE2ETest;
    const particleField = createParticleField(
      scene,
      isLowPowerDevice ? 320 : 680,
      arenaVfx.glowTexture,
    );
    particleField.points.visible = !isE2ETest;

    function syncCheckBeacon() {
      const chess = chessRef.current;
      if (!chess.inCheck()) {
        arenaVfx.setCheckSquare(null);
        return;
      }
      const turn = chess.turn();
      const board = chess.board();
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sqPiece = board[r][f];
          if (sqPiece && sqPiece.type === "k" && sqPiece.color === turn) {
            const sq = `${FILES[f]}${8 - r}`;
            arenaVfx.setCheckSquare(squareToPosition(sq));
            return;
          }
        }
      }
      arenaVfx.setCheckSquare(null);
    }
    const particleOrigin = new THREE.Vector3();
    const coreParticleOrigin = new THREE.Vector3();
    let lastCoreParticleAt = 0;
    let lastActivePieceParticleAt = 0;
    rebuildPieces(chessRef.current, scene, pieces);

    const selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.48, 32),
      new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
    );
    selectionRing.rotation.x = -Math.PI / 2;
    selectionRing.position.y = 0.05;
    selectionRing.visible = false;
    scene.add(selectionRing);

    const destHighlight = new THREE.Mesh(
      new THREE.PlaneGeometry(SQUARE_SIZE * 0.85, SQUARE_SIZE * 0.85),
      new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.3, side: THREE.DoubleSide }),
    );
    destHighlight.rotation.x = -Math.PI / 2;
    destHighlight.position.y = 0.03;
    destHighlight.visible = false;
    scene.add(destHighlight);

    // Hand cursor ring shown while "choosing" a square in open-palm mode
    const cursorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    cursorRing.rotation.x = -Math.PI / 2;
    cursorRing.position.y = 0.07;
    cursorRing.visible = false;
    scene.add(cursorRing);

    const legalDots: THREE.Mesh[] = [];
    const legalDotGeometry = new THREE.CircleGeometry(0.1, 12);
    const legalDotMaterial = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
    });
    function updateLegalDots(squares: string[]) {
      for (const dot of legalDots) dot.visible = false;
      for (const [index, sq] of squares.entries()) {
        let dot = legalDots[index];
        if (!dot) {
          dot = new THREE.Mesh(legalDotGeometry, legalDotMaterial);
          dot.rotation.x = -Math.PI / 2;
          scene.add(dot);
          legalDots.push(dot);
        }
        const pos = squareToPosition(sq);
        dot.position.set(pos.x, 0.04, pos.z);
        dot.visible = true;
      }
    }

    // Robot behind the black side. Human-vs-human hides it: the remote
    // player is represented by their shared camera, not the AI avatar.
    const robot = createRobot(avatarStyles.opponent);
    robot.position.set(0, 0, -5.6);
    robot.visible = !multiplayerActive;
    scene.add(robot);
    const robotShoulder = robot.userData.shoulder as THREE.Object3D;
    const robotHand = robot.userData.hand as THREE.Group;
    const robotArm = robot.userData.armMesh as THREE.Mesh;
    const robotHandMat = robot.userData.handMat as THREE.MeshStandardMaterial;
    const robotSetGrip = robot.userData.setGrip as (amount: number) => void;
    const robotIdle = robot.userData.idle as {
      torso: THREE.Object3D;
      head: THREE.Object3D;
      chestCore: THREE.Object3D;
      chestCoreRing: THREE.Object3D;
      antennaBall: THREE.Object3D;
      visor: THREE.Object3D;
    };

    // Human figure on the local player's side whose hand follows the tracked
    // hand. Black mirrors it across the board so the avatar belongs to the
    // player looking at the screen, not to their opponent.
    const humanSideZ = playerColor === "b" ? -6.2 : 6.2;
    const human = createHuman(avatarStyles.player);
    human.position.set(0, 0, playerColor === "b" ? -7.0 : 7.0);
    human.rotation.y = playerColor === "b" ? Math.PI : 0;
    scene.add(human);
    const humanShoulder = human.userData.shoulder as THREE.Object3D;
    const humanHand = human.userData.hand as THREE.Group;
    const humanArm = human.userData.armMesh as THREE.Mesh;
    const humanHandMat = human.userData.handMat as THREE.MeshStandardMaterial;
    const humanSetGrip = human.userData.setGrip as (amount: number) => void;
    const humanIdle = human.userData.idle as {
      torso: THREE.Object3D;
      head: THREE.Object3D;
      jaw: THREE.Object3D;
      hair: THREE.Object3D;
      chest: THREE.Object3D;
      eyeL: THREE.Object3D;
      eyeR: THREE.Object3D;
    };
    const HUMAN_HAND_REST = new THREE.Vector3(
      playerColor === "b" ? -0.5 : 0.5,
      1.1,
      playerColor === "b" ? -6.0 : 6.0,
    );
    const humanHandFollowTarget = HUMAN_HAND_REST.clone();
    const pieceFollowTarget = new THREE.Vector3();

    sceneRef.current = {
      scene,
      camera,
      renderer,
      pieces,
      selectionRing,
      tileMeshes,
      destHighlight,
      cursorRing,
      robot,
      startRobotAnim,
    };

    function setHandWorld(worldPos: THREE.Vector3) {
      _v.copy(worldPos).sub(robot.position);
      robotHand.position.copy(_v);
    }
    robotHand.position.set(0.6, 1.75, 0.6);

    let robotAnim: RobotAnim | null = null;
    let appliedLightingSignature = "";

    function applyLightingSettings() {
      const settings = lightingSettingsRef.current;
      const preset = LIGHTING_PRESETS[settings.preset];
      const signature = `${settings.preset}:${settings.strength}:${settings.shadows}`;
      if (signature === appliedLightingSignature) return;
      appliedLightingSignature = signature;
      const strength = settings.strength;
      ambient.color.setHex(preset.ambientColor);
      ambient.intensity = preset.ambientIntensity * strength;
      keyLight.color.setHex(preset.keyColor);
      keyLight.intensity = preset.keyIntensity * strength;
      rimLight.color.setHex(preset.rimColor);
      rimLight.intensity = preset.rimIntensity * strength;
      fillLight.color.setHex(preset.fillColor);
      fillLight.intensity = preset.fillIntensity * strength;
      humanLight.color.setHex(preset.humanColor);
      humanLight.intensity = preset.humanIntensity * strength;
      robotLight.color.setHex(preset.robotColor);
      robotLight.intensity = preset.robotIntensity * strength;
      const shadows = settings.shadows && !isLowPowerDevice;
      renderer.shadowMap.enabled = shadows;
      keyLight.castShadow = shadows;
      renderer.shadowMap.needsUpdate = true;
    }

    let audioContext: AudioContext | null = null;
    let audioMasterGain: GainNode | null = null;
    let noiseBuffer: AudioBuffer | null = null;

    function unlockAudio() {
      if (typeof window === "undefined") return;
      try {
        if (!audioContext) {
          const AudioContextConstructor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioContextConstructor) return;
          audioContext = new AudioContextConstructor();
          const compressor = audioContext.createDynamicsCompressor();
          compressor.threshold.value = -14;
          compressor.knee.value = 18;
          compressor.ratio.value = 6;
          audioMasterGain = audioContext.createGain();
          audioMasterGain.gain.value = 0.48;
          audioMasterGain.connect(compressor);
          compressor.connect(audioContext.destination);
          // Cached procedural white noise buffer for punchy explosions & laser sizzles
          const bufLen = Math.floor(audioContext.sampleRate * 0.7);
          noiseBuffer = audioContext.createBuffer(1, bufLen, audioContext.sampleRate);
          const channel = noiseBuffer.getChannelData(0);
          for (let i = 0; i < bufLen; i++) {
            channel[i] = Math.random() * 2 - 1;
          }
        }
        if (audioContext.state === "suspended") void audioContext.resume();
      } catch {
        audioContext = null;
        audioMasterGain = null;
        noiseBuffer = null;
      }
    }

    audioUnlockRef.current = unlockAudio;

    function playTone(
      frequency: number,
      duration: number,
      volume: number,
      type: OscillatorType = "sine",
      endFrequency = frequency,
    ) {
      if (!soundEnabledRef.current) return;
      unlockAudio();
      if (!audioContext || !audioMasterGain || audioContext.state !== "running") return;
      const start = audioContext.currentTime;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(24, endFrequency), start + duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(audioMasterGain);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    }

    function playNoiseBurst(
      duration: number,
      volume: number,
      startFreq: number,
      endFreq: number,
      filterType: BiquadFilterType = "lowpass",
    ) {
      if (!soundEnabledRef.current) return;
      unlockAudio();
      if (!audioContext || !audioMasterGain || !noiseBuffer || audioContext.state !== "running") return;
      const start = audioContext.currentTime;
      const src = audioContext.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = audioContext.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(Math.max(40, startFreq), start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
      const gain = audioContext.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(audioMasterGain);
      src.start(start);
      src.stop(start + duration + 0.03);
    }

    function playServoSound(intensity = 1) {
      playTone(155 + intensity * 35, 0.2, 0.07 * intensity, "sawtooth", 84 + intensity * 18);
      playTone(430 + intensity * 50, 0.14, 0.035 * intensity, "square", 240);
    }

    function playPickupSound() {
      playTone(480, 0.1, 0.09, "triangle", 820);
      playNoiseBurst(0.05, 0.05, 2200, 900, "bandpass");
    }

    function playPlacementSound(capture = false) {
      playTone(capture ? 105 : 220, capture ? 0.3 : 0.16, capture ? 0.18 : 0.11, "sine", capture ? 48 : 340);
      playTone(capture ? 210 : 520, 0.12, capture ? 0.09 : 0.055, "triangle", capture ? 75 : 660);
      playNoiseBurst(capture ? 0.18 : 0.07, capture ? 0.16 : 0.07, capture ? 1600 : 1200, 180, "lowpass");
    }

    function playCancelSound() {
      playTone(180, 0.13, 0.028, "sine", 100);
    }

    const ROBOT_HAND_REST = new THREE.Vector3(0.6, 1.75, 0.6);
    const robotBaseVisorColor = new THREE.Color(0x22d3ee);
    const robotEmoteVisorColor = new THREE.Color();
    const robotHeadWorld = new THREE.Vector3();
    const robotEmoteHandTarget = new THREE.Vector3();
    let activeEmote: RobotEmoteState | null = null;
    let lastPlayerActivityAt = performance.now();
    let lastCelebrationBurstAt = 0;
    let celebrationBurstCount = 0;
    let idleTauntCount = 0;
    let introGreeted = false;

    function playEmoteSound(kind: RobotEmoteKind) {
      switch (kind) {
        case "nod":
          playTone(460, 0.12, 0.09, "triangle", 620);
          break;
        case "shake":
          playTone(185, 0.18, 0.1, "sawtooth", 118);
          playNoiseBurst(0.1, 0.06, 900, 300, "bandpass");
          break;
        case "beckon":
          playTone(340, 0.18, 0.09, "triangle", 580);
          break;
        case "glare":
          playTone(110, 0.36, 0.13, "sawtooth", 72);
          playNoiseBurst(0.24, 0.08, 700, 180, "lowpass");
          break;
        case "salute":
          playTone(600, 0.14, 0.1, "sine", 920);
          break;
        case "shrug":
          playTone(380, 0.18, 0.085, "triangle", 215);
          break;
        case "celebrate": {
          // Punchy 5-note victory fanfare + celebratory firework pops
          const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
          notes.forEach((freq, i) => {
            window.setTimeout(() => {
              if (!disposed) {
                const dur = i === notes.length - 1 ? 0.48 : 0.16;
                playTone(freq, dur, 0.14, "triangle", freq * 1.02);
                playTone(freq * 0.5, dur, 0.09, "sawtooth", freq * 0.51);
                playNoiseBurst(0.16, 0.12, 2600, 420, "bandpass");
              }
            }, i * 135);
          });
          break;
        }
      }
    }

    // Telepathy levitation aura rings + twin visor eye laser beams + explosion shockwave
    const telepathyRingMatA = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const telepathyRingMatB = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const telepathyRingA = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.024, 10, 32),
      telepathyRingMatA,
    );
    const telepathyRingB = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.018, 10, 28),
      telepathyRingMatB,
    );
    telepathyRingA.rotation.x = Math.PI / 2;
    telepathyRingB.rotation.x = Math.PI / 2;
    telepathyRingA.visible = false;
    telepathyRingB.visible = false;
    scene.add(telepathyRingA, telepathyRingB);

    const laserBeamMat = new THREE.MeshBasicMaterial({
      color: 0xff2a55,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserBeamGeo = new THREE.CylinderGeometry(0.048, 0.085, 1, 12, 1, true);
    const laserCoreGeo = new THREE.CylinderGeometry(0.016, 0.028, 1, 10, 1, true);
    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserBeamL = new THREE.Mesh(laserBeamGeo, laserBeamMat);
    const laserBeamR = new THREE.Mesh(laserBeamGeo, laserBeamMat);
    const laserCoreL = new THREE.Mesh(laserCoreGeo, laserCoreMat);
    const laserCoreR = new THREE.Mesh(laserCoreGeo, laserCoreMat);
    laserBeamL.visible = false;
    laserBeamR.visible = false;
    laserCoreL.visible = false;
    laserCoreR.visible = false;
    scene.add(laserBeamL, laserBeamR, laserCoreL, laserCoreR);

    const telepathyColumnMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const telepathyColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.42, 1, 16, 1, true),
      telepathyColumnMat,
    );
    telepathyColumn.visible = false;
    scene.add(telepathyColumn);

    const laserTargetMat = new THREE.MeshBasicMaterial({
      color: 0xff2a55,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laserTargetRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.036, 10, 32),
      laserTargetMat,
    );
    laserTargetRing.rotation.x = Math.PI / 2;
    laserTargetRing.visible = false;
    scene.add(laserTargetRing);

    const explosionRingMat = new THREE.MeshBasicMaterial({
      color: 0xff8c1a,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const explosionRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.08, 12, 36),
      explosionRingMat,
    );
    explosionRing.rotation.x = Math.PI / 2;
    explosionRing.visible = false;
    const explosionRing2Mat = new THREE.MeshBasicMaterial({
      color: 0xff2a55,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const explosionRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.055, 10, 32),
      explosionRing2Mat,
    );
    explosionRing2.rotation.x = Math.PI / 2;
    explosionRing2.visible = false;
    scene.add(explosionRing, explosionRing2);

    // Dedicated dynamic VFX light for laser blasts, telepathy glow, and victory fireworks
    const vfxLight = new THREE.PointLight(0xff3b30, 0, 14, 1.5);
    vfxLight.position.set(0, 1.5, 0);
    scene.add(vfxLight);
    let cameraShakeIntensity = 0;

    const laserEyeLocalL = new THREE.Vector3(-0.092, 0.072, 0.34);
    const laserEyeLocalR = new THREE.Vector3(0.092, 0.072, 0.34);
    const laserEyeWorldL = new THREE.Vector3();
    const laserEyeWorldR = new THREE.Vector3();
    const laserTargetWorld = new THREE.Vector3();
    const laserDirScratch = new THREE.Vector3();
    const telepathyHandPos = new THREE.Vector3(0.44, 2.28, 0.72);
    const telepathyVisorColor = new THREE.Color(0xa855f7);
    const laserVisorColor = new THREE.Color(0xff2a55);

    function hideMoveVfx() {
      telepathyRingA.visible = false;
      telepathyRingB.visible = false;
      telepathyColumn.visible = false;
      laserBeamL.visible = false;
      laserBeamR.visible = false;
      laserCoreL.visible = false;
      laserCoreR.visible = false;
      laserTargetRing.visible = false;
      explosionRing.visible = false;
      explosionRing2.visible = false;
      vfxLight.intensity = 0;
      arenaVfx.clearTransient();
    }

    function playTelepathySound() {
      playTone(220, 0.55, 0.1, "sine", 520);
      playTone(330, 0.52, 0.07, "triangle", 780);
      playTone(440, 0.46, 0.05, "sine", 1040);
      playNoiseBurst(0.45, 0.06, 900, 2800, "bandpass");
    }

    function playLaserChargeSound() {
      playTone(180, 0.58, 0.11, "sawtooth", 1180);
      playTone(270, 0.56, 0.075, "triangle", 1740);
      playNoiseBurst(0.5, 0.08, 600, 3600, "highpass");
    }

    function playLaserBlastSound() {
      // Twin razor laser zap + massive sub-bass boom + roaring filtered explosion noise
      playTone(1620, 0.28, 0.18, "sawtooth", 110);
      playTone(980, 0.24, 0.13, "square", 72);
      playTone(115, 0.52, 0.28, "sine", 26);
      playNoiseBurst(0.55, 0.34, 1500, 85, "lowpass");
      playNoiseBurst(0.24, 0.18, 3400, 600, "bandpass");
    }

    function triggerRobotEmote(kind: RobotEmoteKind, customQuip?: string) {
      activeEmote = createRobotEmote(kind, customQuip);
      lastPlayerActivityAt = performance.now();
      setActiveEmoteBanner({ kind, quip: activeEmote.quip });
      playEmoteSound(kind);
    }
    triggerRobotEmoteRef.current = triggerRobotEmote;

    function startRobotAnim(fromSq: string, toSq: string, flags: string, done: () => void) {
      robotAnimatingRef.current = true;
      hideMoveVfx();
      const piece = pieces.get(fromSq) ?? null;
      const fromPos = squareToPosition(fromSq);
      const toPos = squareToPosition(toSq);
      const isCastleKingSide = flags.includes("k");
      const isCastleQueenSide = flags.includes("q");
      const secondaryFromSq = isCastleKingSide ? "h8" : isCastleQueenSide ? "a8" : null;
      const secondaryToSq = isCastleKingSide ? "f8" : isCastleQueenSide ? "d8" : null;
      const secondaryPiece = secondaryFromSq ? pieces.get(secondaryFromSq) ?? null : null;
      const secondaryFrom = secondaryFromSq ? squareToPosition(secondaryFromSq) : null;
      const secondaryTo = secondaryToSq ? squareToPosition(secondaryToSq) : null;

      const captured = pieces.get(toSq);
      const validCaptured =
        captured && captured !== piece && captured !== secondaryPiece ? captured : null;

      const style = chooseRobotMoveStyle({
        preference: robotMoveStyleRef.current,
        isCapture: Boolean(validCaptured),
        isCastle: isCastleKingSide || isCastleQueenSide,
        moveCount: chessRef.current.history().length,
        isE2ETest,
      });

      if (style === "hand") {
        playServoSound(0.85);
        if (validCaptured) {
          validCaptured.visible = false;
          validCaptured.scale.setScalar(0.78);
          particleOrigin.copy(toPos);
          particleOrigin.y = 0.48;
          particleField.burst(particleOrigin, 0xfbbf24, 26);
          playPlacementSound(true);
        }
      } else if (style === "telepathy") {
        playTelepathySound();
      } else if (style === "laser") {
        playLaserChargeSound();
      }

      const rest = new THREE.Vector3(0.3, 1.7, -4.6);
      const waypoints = [
        { pos: rest.clone(), carry: false, pieceY: 0.15 },
        { pos: new THREE.Vector3(fromPos.x, 2.3, fromPos.z), carry: false, pieceY: 0.15 },
        { pos: new THREE.Vector3(fromPos.x, 0.92, fromPos.z), carry: true, pieceY: 0.15 },
        { pos: new THREE.Vector3(fromPos.x, 2.3, fromPos.z), carry: true, pieceY: 1.0 },
        { pos: new THREE.Vector3(toPos.x, 2.3, toPos.z), carry: true, pieceY: 1.0 },
        { pos: new THREE.Vector3(toPos.x, 0.92, toPos.z), carry: true, pieceY: 0.15 },
        { pos: new THREE.Vector3(toPos.x, 2.3, toPos.z), carry: false, pieceY: 0.15 },
        { pos: rest.clone(), carry: false, pieceY: 0.15 },
      ];

      const totalDistance = waypoints
        .slice(0, -1)
        .reduce((sum, waypoint, index) => sum + waypoint.pos.distanceTo(waypoints[index + 1].pos), 0);
      const totalDuration =
        style === "laser"
          ? 2.05
          : style === "telepathy"
            ? 1.45
            : totalDistance / (isE2ETest ? 24 : ROBOT_MOVE_SPEED);

      robotAnim = {
        style,
        waypoints,
        piece,
        fromPos: fromPos.clone(),
        dropPos: new THREE.Vector3(toPos.x, 0.15, toPos.z),
        secondaryPiece,
        capturedPiece: validCaptured,
        secondaryFrom,
        secondaryTo,
        seg: 0,
        t: 0,
        elapsed: 0,
        speed: isE2ETest ? 24 : ROBOT_MOVE_SPEED,
        totalDuration,
        attached: false,
        laserFired: false,
        captureDetonated: style === "hand",
        done,
      };
      const moveLabel =
        style === "laser"
          ? `vaporizes ${toSq} with eye lasers!`
          : style === "telepathy"
            ? `levitates ${fromSq}→${toSq} with telepathy...`
            : isCastleKingSide || isCastleQueenSide
              ? "castles..."
              : `plays ${fromSq}→${toSq}...`;
      setStatusMessage(`Robot ${moveLabel}`);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const gesturePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const gestureHitPoint = new THREE.Vector3();

    let videoStream: MediaStream | null = null;
    let gestureRecognizer: GestureRecognizer | null = null;
    let grabbedPieceGroup: THREE.Group | null = null;
    const frameScheduler = createVideoFrameScheduler(() => videoRef.current);
    let cameraStartTimer = 0;
    let gesturesInitializing = false;
    // StrictMode mounts, cleans up and remounts this effect in development.
    // The camera/model setup is async, so without this flag a late
    // getUserMedia promise (and its MediaPipe loop) would survive cleanup and
    // run alongside the second instance — two camera streams and two models
    // pegging the CPU in the dev server.
    let disposed = false;

    // Pointer interaction state (right-drag orbit + wheel zoom + calibration clicks)
    let isOrbiting = false;
    let prevPointerX = 0;
    let prevPointerY = 0;
    let pointerDragStart: { x: number; y: number } | null = null;
    let pointerDragging = false;

    // Smooth tracking targets (interpolated in animate loop)
    const fingerFollowTarget = new THREE.Vector3();
    let gestureAnim: {
      piece: THREE.Group;
      from: THREE.Vector3;
      to: THREE.Vector3;
      progress: number;
      arcHeight: number;
      done: () => void;
    } | null = null;
    // Orbit target for smooth camera interpolation. Black sits on the far
    // side of the board in the solo scene, so rotate the camera half a turn to
    // put their pieces nearest the player — hand raycasts adapt automatically
    // because the board plane is projected through the live camera.
    const initialTheta = playerColor === "b" ? -Math.PI / 2 : Math.PI / 2;
    camOrbit.current = { ...DEFAULT_ORBIT, theta: initialTheta };
    const smoothOrbit = { ...DEFAULT_ORBIT, theta: initialTheta };

    async function startCamera() {
      if (disposed) return;
      const constraintLadder: MediaStreamConstraints[] = [
        {
          video: {
            width: { ideal: isLowPowerDevice ? 480 : HAND_VIDEO_WIDTH },
            height: { ideal: isLowPowerDevice ? 360 : HAND_VIDEO_HEIGHT },
            frameRate: { ideal: isLowPowerDevice ? 15 : HAND_VIDEO_FPS },
            facingMode: "user",
          },
          audio: false,
        },
        { video: { facingMode: "user" }, audio: false },
        { video: true, audio: false },
      ];
      try {
        let stream: MediaStream | null = null;
        let lastErr: unknown;
        for (const constraints of constraintLadder) {
          try {
            stream = await navigator.mediaDevices.getUserMedia(constraints);
            break;
          } catch (err) {
            lastErr = err;
            if (
              err instanceof DOMException &&
              (err.name === "NotAllowedError" ||
                err.name === "PermissionDeniedError" ||
                err.name === "NotReadableError")
            ) {
              throw err;
            }
          }
        }
        if (!stream) throw lastErr ?? new Error("Camera unavailable");
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const vid = videoRef.current;
        if (!vid) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        videoStream = stream;
        vid.srcObject = stream;
        vid.playsInline = true;
        vid.muted = true;
        vid.autoplay = true;
        await vid.play().catch(() => {});
        // Hand the same stream to face sharing / WebRTC instead of opening a
        // second camera. The page clears it when this arena unmounts.
        onCameraStreamRef.current?.(stream);
        void initGestures(vid);
      } catch {
        onCameraStreamRef.current?.(null);
        if (!disposed) setCameraUnavailable(true);
      }
    }

    if (!isE2ETest) {
      // Defer one task so StrictMode's first mount is torn down before the
      // camera opens. Opening getUserMedia synchronously here makes the dev
      // server acquire two hardware streams (and two decoders) on every mount.
      cameraStartTimer = window.setTimeout(() => {
        void startCamera();
      }, 0);
    }

    function supportsWebGl2(): boolean {
      // Three already owns a live WebGL2 context; reuse its capability check
      // instead of creating a second throwaway context for MediaPipe.
      return renderer.capabilities.isWebGL2;
    }

    async function initGestures(video: HTMLVideoElement) {
      if (disposed || gesturesInitializing) return;
      gesturesInitializing = true;
      try {
        const options = (delegate: "GPU" | "CPU") => ({
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
            delegate,
          },
          runningMode: "VIDEO" as const,
          numHands: HAND_MAX_HANDS,
          minHandDetectionConfidence: 0.35,
          minHandPresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
          cannedGesturesClassifierOptions: { scoreThreshold: 0.35 },
        });

        // The GPU delegate offloads the WASM inference to WebGL and is far
        // cheaper on the CPU. Fall back to CPU only when it cannot start or
        // fails repeatedly at runtime.
        let activeDelegate: "GPU" | "CPU" = "CPU";
        const recognizer = await runMediaPipeInit(
          async (fs) => {
            if (supportsWebGl2()) {
              try {
                const gpuRecognizer = await GestureRecognizer.createFromOptions(
                  fs,
                  options("GPU"),
                );
                activeDelegate = "GPU";
                return gpuRecognizer;
              } catch {
                if (disposed) {
                  throw new Error("MediaPipe initialization cancelled");
                }
              }
            }
            activeDelegate = "CPU";
            return GestureRecognizer.createFromOptions(fs, options("CPU"));
          },
          { shouldCancel: () => disposed },
        );
        if (disposed) {
          recognizer.close();
          return;
        }
        gestureRecognizer = recognizer;
        const handSelector = createPrimaryHandSelector();

        let lastDetectError = 0;
        let consecutiveErrors = 0;
        let switchingDelegate = false;
        let lastVideoTime = -1;
        let lastTimestampMs = 0;
        let detectInterval = DETECT_MIN_INTERVAL_MS;
        let pausedAt = 0;

        function scheduleNext(delayMs: number) {
          if (disposed) return;
          frameScheduler.schedule(detect, Math.max(16, delayMs));
        }

        async function fallbackToCpu() {
          if (disposed || switchingDelegate || activeDelegate === "CPU") return;
          switchingDelegate = true;
          try {
            gestureRecognizer?.close();
            gestureRecognizer = null;
            const cpuRecognizer = await runMediaPipeInit(
              (fs) => GestureRecognizer.createFromOptions(fs, options("CPU")),
              { shouldCancel: () => disposed },
            );
            if (disposed) {
              cpuRecognizer.close();
              return;
            }
            gestureRecognizer = cpuRecognizer;
            activeDelegate = "CPU";
            consecutiveErrors = 0;
            lastTimestampMs = 0;
          } catch {
            if (!disposed) setStatusMessage("Hand tracking model failed to recover");
          } finally {
            switchingDelegate = false;
            if (!disposed && gestureRecognizer) scheduleNext(DETECT_MIN_INTERVAL_MS);
          }
        }

        function detect() {
          if (disposed || !gestureRecognizer || switchingDelegate) return;
          if (document.visibilityState === "hidden") {
            scheduleNext(PAUSED_DETECT_INTERVAL_MS);
            return;
          }
          const loopAt = performance.now();
          if (robotAnimatingRef.current || gestureAnim) {
            // Long animations leave the filter state stale. Reset after a
            // grace period so the first frame afterwards snaps to the hand
            // instead of sweeping the cursor in from where it used to be.
            if (pausedAt === 0) pausedAt = loopAt;
            else if (loopAt - pausedAt > HAND_LOST_GRACE_MS && handActiveRef.current) {
              resetHandTracking();
            }
            scheduleNext(PAUSED_DETECT_INTERVAL_MS);
            return;
          }
          pausedAt = 0;
          const hasNewFrame = video.currentTime !== lastVideoTime;
          if (
            hasNewFrame &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.currentTime > 0
          ) {
            try {
              const frameTime = video.currentTime;
              const detectionAt = performance.now();
              const timestampMs = Math.max(lastTimestampMs + 1, Math.round(detectionAt));
              lastTimestampMs = timestampMs;
              const result = gestureRecognizer.recognizeForVideo(video, timestampMs);
              consecutiveErrors = 0;
              const inferenceMs = performance.now() - detectionAt;
              lastVideoTime = frameTime;
              // Keep the model's share of the main thread bounded. With the
              // GPU delegate this settles at the 20 Hz floor; a CPU-only
              // machine automatically drops to ~8–16 Hz instead of pinning a
              // core.
              detectInterval = THREE.MathUtils.clamp(
                inferenceMs * DETECT_INTERVAL_HEADROOM,
                DETECT_MIN_INTERVAL_MS,
                DETECT_MAX_INTERVAL_MS,
              );
              // Keep one hand in control even when both are visible. MediaPipe
              // may reorder hands between frames; the selector follows the
              // hand that was already driving the cursor.
              const hands = result.landmarks ?? [];
              const candidates: HandCandidate[] = hands.map((landmarks) => ({
                center: palmCenter(landmarks),
                span: palmSpan(landmarks),
              }));
              const pick = handSelector.select(candidates);

              if (pick.index >= 0) {
                const landmarks = hands[pick.index];
                const categories = result.gestures?.[pick.index] as
                  | CannedGestureCategory[]
                  | undefined;

                // A different hand must not inherit the old filter, dwell
                // timer or gesture votes.
                if (pick.changed) resetHandTracking();

                lastHandSeenAt = detectionAt;
                const aspectRatio =
                  video.videoWidth > 0 && video.videoHeight > 0
                    ? video.videoWidth / video.videoHeight
                    : 4 / 3;
                const worldHand = result.worldLandmarks?.[pick.index];
                const classified = classifyHandGesture(landmarks, categories, {
                  worldLandmarks: worldHand,
                  aspectRatio,
                });
                const rawGesture: Gesture =
                  classified.gesture === "palm" || classified.gesture === "fist"
                    ? classified.gesture
                    : "none";
                const lm = landmarks.map((l) => [
                  l.x,
                  l.y,
                  l.z,
                ]) as HandLandmark[];
                processHand(
                  lm,
                  rawGesture,
                  classified.score,
                  detectionAt,
                  worldHand,
                  aspectRatio,
                );
              } else if (
                lastHandSeenAt > 0 &&
                detectionAt - lastHandSeenAt > HAND_LOST_GRACE_MS
              ) {
                // Give MediaPipe a few frames of grace before tearing the
                // interaction down; brief dropouts used to cancel dwell and
                // force a fresh grab confirmation.
                resetHandTracking();
              }
              publishHandCount(pick.handCount);
            } catch (e) {
              consecutiveErrors += 1;
              if (consecutiveErrors >= 3 && activeDelegate === "GPU") {
                void fallbackToCpu();
                return;
              }
              const now = performance.now();
              if (now - lastDetectError > 2000) {
                lastDetectError = now;
                const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
                const stack = e instanceof Error && e.stack ? `\n${e.stack}` : "";
                console.error(`processHand error: ${msg}${stack}`);
                setStatusMessage(`Tracking issue: ${msg}`);
              }
            }
          }

          // Idle hands do not need 20 Hz updates; polling slowly when nothing
          // is in frame saves a surprising amount of CPU in long sessions.
          const elapsed = performance.now() - loopAt;
          const targetInterval = handActiveRef.current
            ? detectInterval
            : Math.max(detectInterval, NO_HAND_DETECT_INTERVAL_MS);
          scheduleNext(targetInterval - elapsed);
        }
        detect();
      } catch {
        if (!disposed) setStatusMessage("Hand tracking model failed to load");
      }
    }

    const handActiveRef = { current: false };
    // React state is only pushed when these actually change. processHand runs
    // up to 20 times per second and dispatching no-op state updates still
    // wakes the renderer in dev builds.
    let publishedHandActive = false;
    let publishedGestureLabel = "";
    let publishedHandCount = -1;
    function publishHandActive(active: boolean) {
      if (publishedHandActive === active) return;
      publishedHandActive = active;
      handActiveRef.current = active;
      setHandActive(active);
    }
    function publishGestureLabel(label: string) {
      if (publishedGestureLabel === label) return;
      publishedGestureLabel = label;
      setGestureLabel(label);
    }
    function publishHandCount(count: number) {
      if (publishedHandCount === count) return;
      publishedHandCount = count;
      setHandCount(count);
    }
    let activeGesture: Gesture = "none";
    let grabbedPieceSquare: string | null = null;
    let lastBlockMsgTime = 0;

    let activeHumanEmote: {
      kind: HumanEmoteKind;
      startedAt: number;
      duration: number;
    } | null = null;

    /**
     * Start a human emote unless the player is mid-grab/move, the arena is
     * locked (lobby/avatar studio), or a replay is running. Returns whether the
     * emote was accepted so the page only relays it when it will play.
     */
    function triggerHumanEmote(kind: HumanEmoteKind): boolean {
      if (inputLockedRef.current || replayActiveRef.current) return false;
      if (grabbedPieceSquare || gestureAnim || robotAnimatingRef.current) {
        return false;
      }
      const meta = humanEmoteMeta(kind);
      if (!meta) return false;
      activeHumanEmote = {
        kind,
        startedAt: performance.now(),
        duration: meta.durationMs,
      };
      setHumanEmoteBanner({ kind, emoji: meta.emoji, label: meta.label });
      return true;
    }
    triggerHumanEmoteRef.current = triggerHumanEmote;
    // Rolling, confidence-weighted gesture votes. Replaces the old "N
    // consecutive identical frames" rule, which reset on every one-frame
    // classifier flicker.
    const gestureWindow: { gesture: Gesture; score: number; at: number }[] = [];
    let lastHandSeenAt = 0;
    // Sticky cursor square: only hop to a neighbour once the palm is clearly
    // closer to the new square, so a hand hovering on a boundary does not
    // rattle between two squares.
    let stickyCursorSq: string | null = null;
    // The palm centre is filtered per axis so landmark jitter shrinks without
    // the fixed-alpha EMA's constant lag.
    const handFilterX = new OneEuroFilter({
      minCutoff: HAND_FILTER_MIN_CUTOFF,
      beta: HAND_FILTER_BETA,
      dCutoff: HAND_FILTER_D_CUTOFF,
    });
    const handFilterY = new OneEuroFilter({
      minCutoff: HAND_FILTER_MIN_CUTOFF,
      beta: HAND_FILTER_BETA,
      dCutoff: HAND_FILTER_D_CUTOFF,
    });
    const handDepthTracker = createHandDepthTracker();
    // Palm span (wrist → middle knuckle) changes slowly in reality, so sudden
    // jumps identify bad detections that would otherwise throw the cursor.
    const handSpan = { value: 0, ready: false, rejects: 0 };
    // Short history of filtered samples: a calibration click averages the
    // last few frames instead of trusting a single noisy (or stale) detection.
    const recentHandSamples: { x: number; y: number; at: number }[] = [];
    // Last square under the hand that is a legal target, so the held piece
    // rests there (instead of snapping back to its origin) whenever the cursor
    // leaves the board.
    let lastLegalSq: string | null = null;
    // Dwell-to-place: rest the held piece over a legal square for DWELL_MS and
    // it places automatically.
    let dwellSquare: string | null = null;
    let dwellStartedAt = 0;
    let dwellLastValidAt = 0;
    let lastDwellRemaining = -1;
    const DWELL_STATUS_SECONDS = Math.ceil(DWELL_MS / 1000);

    /**
     * Tear down transient hand state without disturbing an active grab: the
     * piece stays attached while the hand is briefly lost or the robot moves.
     */
    function resetHandTracking() {
      publishHandActive(false);
      publishHandCount(0);
      activeGesture = "none";
      publishGestureLabel("");
      destHighlight.visible = false;
      cursorRing.visible = false;
      lastHandPosRef.current = null;
      dwellSquare = null;
      lastDwellRemaining = -1;
      gestureWindow.length = 0;
      stickyCursorSq = null;
      handFilterX.reset();
      handFilterY.reset();
      handDepthTracker.reset();
      handSpan.ready = false;
      handSpan.rejects = 0;
      recentHandSamples.length = 0;
      lastHandSeenAt = 0;
    }

    function cancelActiveAnimations() {
      robotAnim = null;
      robotAnimatingRef.current = false;
      hideMoveVfx();
      onAnimationStateChangeRef.current?.(false);
      playerAnimatingRef.current = false;
      pendingGamePositionRef.current = null;
      if (gestureAnim) {
        gestureAnim.piece.position.copy(gestureAnim.from);
      } else if (grabbedPieceGroup && grabbedPieceSquare) {
        grabbedPieceGroup.position.copy(squareToPosition(grabbedPieceSquare));
      }
      gestureAnim = null;
      grabbedPieceGroup = null;
      grabbedPieceSquare = null;
      dwellSquare = null;
      lastDwellRemaining = -1;
      setSelectedSquare(null);
      setLegalSquares([]);
      updateLegalDots([]);
      selectionRing.visible = false;
      destHighlight.visible = false;
      cursorRing.visible = false;
      setHoveredSquare(null);
    }
    cancelAnimationsRef.current = cancelActiveAnimations;

    if (process.env.NODE_ENV !== "production") {
      const debugSetPosition = (fen: string) => {
        try {
          cancelActiveAnimations();
          chessRef.current.load(fen);
          rebuildPieces(chessRef.current, scene, pieces);
          return true;
        } catch {
          return false;
        }
      };

      const debugStartRobotMove = (from: string, to: string) => {
        try {
          const move = chessRef.current.move({ from: from as Square, to: to as Square, promotion: "q" });
          if (!move) return false;
          startRobotAnim(move.from, move.to, move.flags, () => {
            rebuildPieces(chessRef.current, scene, pieces);
            robotAnimatingRef.current = false;
          });
          return true;
        } catch {
          return false;
        }
      };

      const debugSelectAndMove = (from: string, to: string) => {
        const chess = chessRef.current;
        const piece = chess.get(from as Square);
        if (
          !piece ||
          piece.color !== playerColorRef.current ||
          chess.turn() !== playerColorRef.current
        ) {
          return false;
        }
        const moves = chess.moves({ square: from as Square, verbose: true });
        const legalTargets = moves.map((move) => move.to);
        if (!legalTargets.includes(to as Square)) return false;
        grabbedPieceSquare = from;
        grabbedPieceGroup = pieces.get(from) ?? null;
        legalRef.current = legalTargets;
        setSelectedSquare(from);
        setLegalSquares(legalTargets);
        updateLegalDots(legalTargets);
        releaseHeldPiece(to);
        return true;
      };

      debugApi = {
        setPosition: debugSetPosition,
        selectAndMove: debugSelectAndMove,
        startRobotMove: debugStartRobotMove,
        getSquareScreenCenter: (square: string) => {
          const rect = renderer.domElement.getBoundingClientRect();
          const projected = squareToPosition(square).project(camera);
          return {
            x: rect.left + (projected.x + 1) * rect.width / 2,
            y: rect.top + (1 - projected.y) * rect.height / 2,
          };
        },
        getSnapshot: () => ({
          fen: chessRef.current.fen(),
          reactGamePosition: gamePositionRef.current,
          playerAnimating: Boolean(gestureAnim),
          robotAnimating: Boolean(robotAnim),
          robotSegment: robotAnim?.seg ?? -1,
          robotProgress: robotAnim?.t ?? 0,
          robotCaptureHidden: Boolean(robotAnim?.capturedPiece && !robotAnim.capturedPiece.visible),
          e2Position: pieces.get("e2") ? pieces.get("e2")!.position.toArray() : null,
          e4Position: pieces.get("e4") ? pieces.get("e4")!.position.toArray() : null,
          pieceCount: Array.from(pieces.values()).filter((piece) => piece.visible).length,
          sceneChildren: scene.children.length,
        }),
      };
      (window as unknown as { __sentio3dDebug?: Record<string, unknown> }).__sentio3dDebug = debugApi;
    }

    function dropPiece(toSq: string | null) {
      const grabbed = grabbedPieceGroup;
      const fromSq = grabbedPieceSquare;
      if (!grabbed || !fromSq) return;

      let moveSuccess = false;
      const validation = validateDropTarget(fromSq, toSq, legalRef.current);
      if (validation.accepted && validation.target) {
        try {
          const startFen = chessRef.current.fen();
          const previewChess = new Chess(startFen);
          const previewMove = previewChess.move({
            from: fromSq as Square,
            to: validation.target as Square,
            promotion: "q",
          });
          if (previewMove) {
            const targetPos = squareToPosition(validation.target);
            particleOrigin.copy(targetPos);
            particleOrigin.y = 0.28;
            particleField.emit(particleOrigin, previewMove.captured ? 0xfbbf24 : 0x34d399, 8, 0.14, 0.32, 0.45, -0.16);
            playServoSound(0.42);
            playerAnimatingRef.current = true;
            pendingGamePositionRef.current = startFen;
            gestureAnim = {
              piece: grabbed,
              from: grabbed.position.clone(),
              to: targetPos,
              progress: 0,
              arcHeight: 0.6,
              done: () => {
                if (chessRef.current.fen() !== startFen) {
                  playerAnimatingRef.current = false;
                  pendingGamePositionRef.current = null;
                  rebuildPieces(chessRef.current, scene, pieces);
                  triggerRerender();
                  return;
                }
                const committedMove = chessRef.current.move({
                  from: fromSq as Square,
                  to: validation.target as Square,
                  promotion: "q",
                });
                playerAnimatingRef.current = false;
                pendingGamePositionRef.current = null;
                if (!committedMove) {
                  rebuildPieces(chessRef.current, scene, pieces);
                  triggerRerender();
                  return;
                }
                particleOrigin.copy(targetPos);
                particleOrigin.y = 0.28;
                particleField.burst(particleOrigin, committedMove.captured ? 0xfbbf24 : 0x34d399, committedMove.captured ? 34 : 22);
                arenaVfx.spawnLandingRipple(targetPos, committedMove.captured ? 0xfbbf24 : 0x34d399, committedMove.captured ? 2.6 : 1.9);
                if (committedMove.captured) {
                  arenaVfx.spawnDebris(targetPos, 0xfbbf24, 16);
                }
                syncCheckBeacon();
                playPlacementSound(Boolean(committedMove.captured));
                setStatusMessage(`3D Move: ${committedMove.san}`);
                // Publish while the transaction is still marked active. The
                // parent updates React's FEN, and this component's effect will
                // rebuild once from the committed chess state after the
                // animation instead of racing a second imperative rebuild.
                onMoveRef.current();
                playerAnimatingRef.current = false;
                pendingGamePositionRef.current = null;
                triggerRerender();
              },
            };
            moveSuccess = true;
          }
        } catch {
          // Board state changed (bot moved, etc.) — animate back
        }
      }

      if (!moveSuccess) {
        playCancelSound();
        playerAnimatingRef.current = false;
        pendingGamePositionRef.current = null;
        const origPos = squareToPosition(fromSq);
        gestureAnim = {
          piece: grabbed,
          from: grabbed.position.clone(),
          to: origPos,
          progress: 0,
          arcHeight: 0.28,
          done: () => {},
        };
        setStatusMessage(
          validation.reason === "illegal"
            ? `Illegal move ${fromSq}→${toSq} — piece returned, still your turn`
            : "Move cancelled — piece returned to its square",
        );
        if (
          validation.reason === "illegal" &&
          autoTauntsRef.current &&
          !isE2ETest
        ) {
          triggerRobotEmote("shake", "Nice try. That's not legal.");
        }
      }

      grabbedPieceSquare = null;
      grabbedPieceGroup = null;
      lastLegalSq = null;
      dwellSquare = null;
      lastDwellRemaining = -1;
      setSelectedSquare(null);
      setLegalSquares([]);
      updateLegalDots([]);
      selectionRing.visible = false;
      destHighlight.visible = false;
      cursorRing.visible = false;
      humanHandFollowTarget.copy(HUMAN_HAND_REST);
      pointerDragStart = null;
      pointerDragging = false;
      setHoveredSquare(null);
    }

    function releaseHeldPiece(cursorSq: string | null) {
      if (liveAiModeRef.current !== "off" || replayActiveRef.current) return;
      const validation = validateDropTarget(grabbedPieceSquare, cursorSq, legalRef.current);
      dropPiece(validation.accepted ? validation.target : null);
    }

    /**
     * Confidence-weighted vote over the last ~0.6 s. The classifier's score
     * is used as the vote weight, so a run of weak guesses cannot outweigh a
     * couple of confident frames. The elapsed-time floor keeps the response
     * time consistent as the detection rate adapts.
     */
    function confirmedGesture(rawGesture: Gesture, score: number, now: number): Gesture {
      if (rawGesture !== "none" && score >= GESTURE_MIN_SCORE) {
        gestureWindow.push({ gesture: rawGesture, score, at: now });
      }
      while (
        gestureWindow.length > 0 &&
        (gestureWindow.length > GESTURE_WINDOW_SIZE ||
          now - gestureWindow[0].at > GESTURE_WINDOW_MS)
      ) {
        gestureWindow.shift();
      }

      let palmWeight = 0;
      let fistWeight = 0;
      let palmSince = Infinity;
      let fistSince = Infinity;
      for (const vote of gestureWindow) {
        if (vote.gesture === "palm") {
          palmWeight += vote.score;
          if (vote.at < palmSince) palmSince = vote.at;
        } else if (vote.gesture === "fist") {
          fistWeight += vote.score;
          if (vote.at < fistSince) fistSince = vote.at;
        }
      }
      // Require a clear, confident majority so brief fist/palm transitions
      // settle to "none" instead of firing the wrong action.
      if (
        palmWeight >= GESTURE_MIN_WEIGHT &&
        palmWeight > fistWeight * GESTURE_DOMINANCE &&
        now - palmSince >= GESTURE_MIN_SPAN_MS
      ) {
        return "palm";
      }
      if (
        fistWeight >= GESTURE_MIN_WEIGHT &&
        fistWeight > palmWeight * GESTURE_DOMINANCE &&
        now - fistSince >= GESTURE_MIN_SPAN_MS
      ) {
        return "fist";
      }
      return "none";
    }

    function processHand(
      lm: HandLandmark[],
      rawGesture: Gesture,
      gestureScore: number,
      sampleAt: number,
      worldLandmarks?: ReadonlyArray<LandmarkPoint>,
      aspectRatio = 4 / 3,
    ) {
      if (robotAnimatingRef.current || liveAiModeRef.current !== "off" || replayActiveRef.current) return;
      if (inputLockedRef.current || gameResultRef.current) {
        publishHandActive(false);
        return;
      }
      if (activeHumanEmote) {
        publishHandActive(false);
        return;
      }
      publishHandActive(true);

      // Defensive: a grab should always have both a square and a live group.
      // If the square is set but the group is gone (e.g. board rebuilt), clear
      // the grab so it can never block future grabs forever.
      if (grabbedPieceSquare && !grabbedPieceGroup) {
        grabbedPieceSquare = null;
        setSelectedSquare(null);
        setLegalSquares([]);
        selectionRing.visible = false;
      }

      // Palm centre is the average of the wrist and the four finger MCPs; it is
      // far less jittery than a single fingertip or knuckle. Reject frames
      // whose palm span jumps implausibly before they can disturb the filter.
      const palmIndices = [0, 5, 9, 13, 17] as const;
      let rawX = 0;
      let rawY = 0;
      for (const index of palmIndices) {
        rawX += lm[index][0];
        rawY += lm[index][1];
      }
      rawX /= palmIndices.length;
      rawY /= palmIndices.length;

      const palmSpan = Math.hypot(lm[0][0] - lm[9][0], lm[0][1] - lm[9][1]);
      if (palmSpan < HAND_MIN_SPAN) return;
      if (!handSpan.ready) {
        handSpan.value = palmSpan;
        handSpan.ready = true;
        handSpan.rejects = 0;
      } else if (
        palmSpan < handSpan.value * HAND_SPAN_MIN_RATIO ||
        palmSpan > handSpan.value * HAND_SPAN_MAX_RATIO
      ) {
        handSpan.rejects++;
        // Accept a persistent change (hand moved toward/away from the camera)
        // but ignore one- or two-frame landmark glitches.
        if (handSpan.rejects <= HAND_SPAN_MAX_REJECTS) return;
        handSpan.value = palmSpan;
        handSpan.rejects = 0;
      } else {
        handSpan.rejects = 0;
        handSpan.value += (palmSpan - handSpan.value) * 0.12;
      }

      const gesture = confirmedGesture(rawGesture, gestureScore, sampleAt);
      activeGesture = gesture;

      // One Euro per axis + tilt-compensated 3D depth estimation.
      const handX = handFilterX.filter(rawX, sampleAt);
      const handY = handFilterY.filter(rawY, sampleAt);
      const depthSample = handDepthTracker.update(
        lm.map(([x, y, z]) => ({ x, y, z })),
        sampleAt,
        { worldLandmarks, aspectRatio },
      );
      const handSpeed = Math.hypot(handFilterX.velocity, handFilterY.velocity);
      lastHandPosRef.current = { x: handX, y: handY };
      recentHandSamples.push({ x: handX, y: handY, at: sampleAt });
      while (
        recentHandSamples.length > 16 ||
        (recentHandSamples.length > 0 &&
          sampleAt - recentHandSamples[0].at > 300)
      ) {
        recentHandSamples.shift();
      }

      // Map the calibrated hand range onto the board's screen band. Both axes
      // are calibrated: horizontal calibration makes the cursor's sensitivity
      // match the board instead of the whole camera frame, which is the
      // difference between a precise hover and a twitchy one.
      const bounds = boardNdcBounds(camera);
      const cal = calibRef.current;
      const uncalibrated = mapCameraToNdc(handX, handY);
      let ndcX: number;
      if (
        cal.leftX !== null &&
        cal.rightX !== null &&
        Math.abs(cal.leftX - cal.rightX) > 0.15
      ) {
        const t = THREE.MathUtils.clamp(
          (handX - cal.leftX) / (cal.rightX - cal.leftX),
          0,
          1,
        );
        ndcX = bounds.left + t * (bounds.right - bounds.left);
      } else {
        ndcX = uncalibrated.ndcX;
      }
      let ndcY: number;
      if (cal.topY !== null && cal.bottomY !== null && cal.bottomY > cal.topY + 0.05) {
        const t = THREE.MathUtils.clamp((handY - cal.topY) / (cal.bottomY - cal.topY), 0, 1);
        ndcY = bounds.top + t * (bounds.bottom - bounds.top);
      } else {
        ndcY = uncalibrated.ndcY;
      }
      pointer.set(ndcX, ndcY);
      raycaster.setFromCamera(pointer, camera);

      const ray = raycaster.ray;
      const hit = ray.intersectPlane(gesturePlane, gestureHitPoint);
      const aimX = gestureHitPoint.x;
      const aimZ = gestureHitPoint.z;
      if (hit) {
        finger3dRef.current = { x: aimX, z: aimZ };
      } else {
        finger3dRef.current = null;
      }

      const overBoard =
        !!hit &&
        aimX > -BOARD_OFFSET - 0.5 &&
        aimX < BOARD_OFFSET + 0.5 &&
        aimZ > -BOARD_OFFSET - 0.5 &&
        aimZ < BOARD_OFFSET + 0.5;

      // Sticky square selection: a neighbour only wins once the palm is
      // materially closer to its centre. The margin tightens as the hand
      // speeds up, so a slow hover is rock steady while a fast deliberate
      // move is not dragged back to the old square.
      let cursorSq =
        hit && overBoard ? positionToSquare(aimX, aimZ) : null;
      if (cursorSq && stickyCursorSq && cursorSq !== stickyCursorSq) {
        const currentCenter = squareToPosition(stickyCursorSq);
        const nextCenter = squareToPosition(cursorSq);
        const dCurrent = Math.hypot(aimX - currentCenter.x, aimZ - currentCenter.z);
        const dNext = Math.hypot(aimX - nextCenter.x, aimZ - nextCenter.z);
        const stickyMargin = THREE.MathUtils.lerp(
          STICKY_SLOW_MARGIN,
          STICKY_FAST_MARGIN,
          THREE.MathUtils.clamp(handSpeed / STICKY_FAST_SPEED, 0, 1),
        );
        if (dNext + stickyMargin >= dCurrent) cursorSq = stickyCursorSq;
      }
      stickyCursorSq = cursorSq;
      if (cursorSq !== hoveredRef.current) {
        setHoveredSquare(cursorSq);
      }

      // Green square + cursor ring follow the square under the hand in every
      // gesture, so the target is always visible while moving.
      const holding = !!grabbedPieceSquare && !!grabbedPieceGroup;
      // Remember the last legal target under the hand so the held piece can
      // stay put when the cursor temporarily leaves the board.
      if (holding && cursorSq && legalRef.current.includes(cursorSq)) {
        lastLegalSq = cursorSq;
      }

      // Dwell-to-place: while holding, resting the cursor over a legal square
      // for DWELL_MS places the piece there automatically. Any gesture except
      // an open palm (which releases the piece) keeps the timer running, so
      // hand jitter or classifier flickers can't reset it. The highlight turns
      // amber while charging so the countdown is visible.
      let dwelling = false;
      if (
        holding &&
        gesture !== "palm" &&
        cursorSq &&
        legalRef.current.includes(cursorSq)
      ) {
        dwellLastValidAt = sampleAt;
        if (dwellSquare === cursorSq) {
          if (sampleAt - dwellStartedAt >= DWELL_MS) {
            dropPiece(cursorSq);
            dwellSquare = null;
          } else {
            dwelling = true;
          }
        } else {
          dwellSquare = cursorSq;
          dwellStartedAt = sampleAt;
          dwelling = true;
        }
      } else if (
        holding &&
        gesture !== "palm" &&
        dwellSquare &&
        dwellLastValidAt > 0 &&
        sampleAt - dwellLastValidAt <= DWELL_GRACE_MS
      ) {
        // Brief edge slip: the timer keeps running, but no placement can fire
        // until the palm is back over the stored square.
        dwelling = true;
      } else if (dwellSquare) {
        dwellSquare = null;
        lastDwellRemaining = -1;
      }

      if (cursorSq) {
        const pos = squareToPosition(cursorSq);
        destHighlight.position.set(pos.x, 0.03, pos.z);
        destHighlight.visible = true;
        // Amber while the dwell timer is charging, green on a legal target,
        // red on an illegal one
        (destHighlight.material as THREE.MeshBasicMaterial).color.setHex(
          dwelling
            ? 0xffb300
            : holding && !legalRef.current.includes(cursorSq)
              ? 0xff4444
              : 0x00ff88,
        );
        cursorRing.position.set(pos.x, 0.07, pos.z);
        cursorRing.visible = true;
      } else {
        destHighlight.visible = false;
        cursorRing.visible = false;
      }

      // Human hand mirrors the tracked hand; while holding, the piece snaps to
      // the square under the hand and rides just under the fist. When the
      // cursor is off-board or on an illegal square, keep the piece on the
      // last legal square instead of yanking it back to its origin.
      if (holding && hit) {
        const snapSq =
          cursorSq && legalRef.current.includes(cursorSq)
            ? cursorSq
            : lastLegalSq ?? grabbedPieceSquare;
        const snap = squareToPosition(snapSq!);
        const liftOffset = (1 - depthSample.depth) * 0.28;
        pieceFollowTarget.set(snap.x, 0.76 + liftOffset, snap.z);
        fingerFollowTarget.set(snap.x, 1.16 + liftOffset, snap.z);
        humanHandFollowTarget.copy(fingerFollowTarget);
      } else if (cursorSq) {
        const hoverY = 0.96 + (1 - depthSample.depth) * 0.42;
        humanHandFollowTarget.set(aimX, hoverY, aimZ);
      } else {
        humanHandFollowTarget.copy(HUMAN_HAND_REST);
      }

      // Surface the dwell countdown so the user can see it charging.
      if (dwelling) {
        const remaining = Math.max(
          1,
          Math.ceil((DWELL_MS - (performance.now() - dwellStartedAt)) / 1000),
        );
        if (remaining !== lastDwellRemaining) {
          lastDwellRemaining = remaining;
          setStatusMessage(
            `Placing on ${dwellSquare ?? cursorSq} in ${remaining}s — hold still`,
          );
        }
      }

      if (gesture === "palm") {
        publishGestureLabel("Palm");
        // Open palm releases onto a legal square. An open palm away from a
        // legal target remains a deliberate cancellation.
        if (holding) {
          releaseHeldPiece(cursorSq);
        }
      } else if (gesture === "fist") {
        publishGestureLabel("Fist");

        // Grab the piece under the cursor first; a fist can drift a little
        // while the fingers fold, so fall back to the nearest movable piece.
        if (!grabbedPieceSquare) {
          // Let any in-flight placement/cancel animation finish first — a new
          // grab must not cancel it, or the committed move never completes and
          // the game freezes waiting for the bot.
          if (gestureAnim) return;

          const chess = chessRef.current;

          // chess.js moves({square}) respects the side to move, so while the
          // opponent is thinking every local piece reports 0 moves. Gate
          // explicitly on whose turn it is and explain why grabbing is off.
          const localColor = playerColorRef.current;
          if (chess.turn() !== localColor || chess.isGameOver()) {
            const now = performance.now();
            if (now - lastBlockMsgTime > 1000) {
              lastBlockMsgTime = now;
              setStatusMessage(
                chess.isGameOver()
                  ? "Game over — press Reset to play again"
                  : multiplayerActiveRef.current
                    ? "Waiting for your opponent to move..."
                    : "Waiting for Sentio engine to move...",
              );
            }
            selectionRing.visible = false;
          } else {
            const isMovable = (sq: string) => {
              const p = chess.get(sq as Square);
              return (
                !!p &&
                p.color === localColor &&
                chess.moves({ square: sq as Square }).length > 0
              );
            };
            let grabSq: string | null =
              cursorSq && isMovable(cursorSq) ? cursorSq : null;
            if (!grabSq) {
              let bestDist = 1.05;
              for (const [sq] of pieces) {
                if (!isMovable(sq)) continue;
                const pos = squareToPosition(sq);
                const d = Math.hypot(pos.x - aimX, pos.z - aimZ);
                if (d < bestDist) {
                  bestDist = d;
                  grabSq = sq;
                }
              }
            }
            if (grabSq && overBoard && hit) {
              const piece = chess.get(grabSq as Square);
              if (piece && piece.color === localColor) {
                grabbedPieceSquare = grabSq;
                playPickupSound();
                setSelectedSquare(grabSq);
                const moves = chess.moves({ square: grabSq as Square, verbose: true });
                setLegalSquares(moves.map((m) => m.to));
                updateLegalDots(moves.map((m) => m.to));
                const pos = squareToPosition(grabSq);
                selectionRing.position.set(pos.x, 0.05, pos.z);
                selectionRing.visible = true;
                setStatusMessage(`Holding ${grabSq} · hold still over a green square for ${DWELL_STATUS_SECONDS}s to place · palm to release`);

                const pieceGroup = pieces.get(grabSq);
                if (pieceGroup) {
                  grabbedPieceGroup = pieceGroup;
                  gestureAnim = null;
                }
              } else {
                selectionRing.visible = false;
              }
            }
          }
        }
      } else {
        publishGestureLabel("");
      }
    }

    // Pointer (mouse/touch) interaction
    const canvas = renderer.domElement;
    canvas.style.touchAction = "none";

    function squareAtPointer(clientX: number, clientY: number): string | null {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.ray.intersectPlane(gesturePlane, gestureHitPoint);
      if (!hit) return null;
      const overBoard = hit.x > -BOARD_OFFSET - 0.5 && hit.x < BOARD_OFFSET + 0.5
        && hit.z > -BOARD_OFFSET - 0.5 && hit.z < BOARD_OFFSET + 0.5;
      return overBoard ? positionToSquare(hit.x, hit.z) : null;
    }

    canvas.addEventListener("pointerdown", (e) => {
      audioUnlockRef.current();
      if (inputLockedRef.current || gameResultRef.current) return;
      if (activeHumanEmote) return;
      if (robotAnimatingRef.current) return;
      if (e.button === 2) {
        isOrbiting = true;
        prevPointerX = e.clientX;
        prevPointerY = e.clientY;
        return;
      }
      if (e.button !== 0) return;

      // Desktop fallback: click a white piece, then click a legal destination.
      // Camera gestures remain the primary interaction, but the same move commit
      // path keeps both controls synchronized with chess.js.
      if (calibModeRef.current === "off" && !handActiveRef.current && !robotAnimatingRef.current) {
        const square = squareAtPointer(e.clientX, e.clientY);
        if (square) {
          const chess = chessRef.current;
          if (grabbedPieceSquare) {
            if (legalRef.current.includes(square)) {
              dropPiece(square);
            } else {
              setStatusMessage(`${square} is not a legal destination`);
            }
          } else if (
            chess.turn() === playerColorRef.current &&
            !chess.isGameOver()
          ) {
            const piece = chess.get(square as Square);
            const moves = piece?.color === playerColorRef.current
              ? chess.moves({ square: square as Square, verbose: true })
              : [];
            if (moves.length > 0) {
              grabbedPieceSquare = square;
              playPickupSound();
              grabbedPieceGroup = pieces.get(square) ?? null;
              pointerDragStart = { x: e.clientX, y: e.clientY };
              pointerDragging = false;
              try {
                canvas.setPointerCapture(e.pointerId);
              } catch {
                // Pointer capture is not available in all test/browser surfaces.
              }
              setSelectedSquare(square);
              setLegalSquares(moves.map((move) => move.to));
              updateLegalDots(moves.map((move) => move.to));
              const pos = squareToPosition(square);
              selectionRing.position.set(pos.x, 0.05, pos.z);
              selectionRing.visible = true;
              setStatusMessage(`Selected ${square} · click a green square to move`);
            }
          }
        }
        return;
      }

      // Hand-range calibration capture. Each click averages the most recent
      // filtered samples so a single noisy frame cannot skew the saved edge.
      if (calibModeRef.current !== "off") {
        const now = performance.now();
        const pos = lastHandPosRef.current;
        if (!pos || now - lastHandSeenAt > HAND_LOST_GRACE_MS) {
          setStatusMessage("No hand detected — keep your hand in front of the camera, then click");
          return;
        }
        const recent = recentHandSamples.filter((s) => now - s.at <= 150);
        const sample = recent.length > 0
          ? recent.reduce(
              (acc, s) => ({ x: acc.x + s.x / recent.length, y: acc.y + s.y / recent.length }),
              { x: 0, y: 0 },
            )
          : pos;
        if (calibModeRef.current === "top") {
          calibRef.current.topY = sample.y;
          calibModeRef.current = "bottom";
          setCalibMode("bottom");
          setStatusMessage("2/4 — hold your hand over the BOTTOM row (your pieces) and click");
        } else if (calibModeRef.current === "bottom") {
          calibRef.current.bottomY = sample.y;
          calibModeRef.current = "left";
          setCalibMode("left");
          setStatusMessage("3/4 — hold your hand over the LEFT edge of the board and click");
        } else if (calibModeRef.current === "left") {
          calibRef.current.leftX = sample.x;
          calibModeRef.current = "right";
          setCalibMode("right");
          setStatusMessage("4/4 — hold your hand over the RIGHT edge of the board and click");
        } else {
          calibRef.current.rightX = sample.x;
          calibModeRef.current = "off";
          setCalibMode("off");
          setStatusMessage(
            `Calibration done — palm to move · fist to hold · hold still ${DWELL_STATUS_SECONDS}s over a green square to place`,
          );
        }
        return;
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (pointerDragStart && grabbedPieceSquare && !isOrbiting) {
        const distance = Math.hypot(e.clientX - pointerDragStart.x, e.clientY - pointerDragStart.y);
        if (distance > 6) pointerDragging = true;
        if (pointerDragging) {
          const square = squareAtPointer(e.clientX, e.clientY);
          if (square) {
            const pos = squareToPosition(square);
            destHighlight.position.set(pos.x, 0.03, pos.z);
            destHighlight.visible = true;
            (destHighlight.material as THREE.MeshBasicMaterial).color.setHex(
              legalRef.current.includes(square) ? 0x00ff88 : 0xff4444,
            );
          } else {
            destHighlight.visible = false;
          }
        }
      }
      if (isOrbiting) {
        const deltaX = (e.clientX - prevPointerX) / container.clientWidth;
        const deltaY = (e.clientY - prevPointerY) / container.clientHeight;
        const orbit = camOrbit.current;
        orbit.theta -= deltaX * 3;
        orbit.phi = Math.max(0.01, Math.min(1.3, orbit.phi + deltaY * 3));
        // Sync smooth orbit target
        smoothOrbit.theta = orbit.theta;
        smoothOrbit.phi = orbit.phi;
        smoothOrbit.radius = orbit.radius;
        const x = orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta);
        const y = orbit.radius * Math.cos(orbit.phi);
        const z = orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta);
        camera.position.set(x, y, z);
        camera.lookAt(0, 0, 0);
        prevPointerX = e.clientX;
        prevPointerY = e.clientY;
        return;
      }
    });

    canvas.addEventListener("pointerup", (e) => {
      if (e.button === 2) {
        isOrbiting = false;
        return;
      }
      if (e.button === 0 && pointerDragging && grabbedPieceSquare) {
        const releaseSquare = squareAtPointer(e.clientX, e.clientY);
        releaseHeldPiece(releaseSquare);
      } else if (e.button === 0) {
        pointerDragStart = null;
        pointerDragging = false;
      }
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    canvas.addEventListener("wheel", (e) => {
      const orbit = camOrbit.current;
      orbit.radius = Math.max(5, Math.min(25, orbit.radius + e.deltaY * 0.01));
      smoothOrbit.radius = orbit.radius;
      const x = orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta);
      const y = orbit.radius * Math.cos(orbit.phi);
      const z = orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta);
      camera.position.set(x, y, z);
      camera.lookAt(0, 0, 0);
    }, { passive: true });

    const handleResize = () => {
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (!cw || !ch) return;
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
      renderer.setSize(cw, ch);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let morphT = 0;
    let previousFrameTime = performance.now();
    const topDownPos = new THREE.Vector3(0, 19.5, 0.001);
    const targetCamPos = new THREE.Vector3();
    const framePos = new THREE.Vector3();
    const robotDir = new THREE.Vector3();
    const humanDir = new THREE.Vector3();
    const robotUp = new THREE.Vector3(0, 1, 0);
    let humanGrip = 0.08;
    let robotGrip = 0.08;
    const humanHandTargetLocal = new THREE.Vector3();
    const humanHandTargetWorld = new THREE.Vector3();
    const prevHumanHandLocal = humanHand.position.clone();
    const humanHandVel = new THREE.Vector3();
    const prevRobotHandLocal = robotHand.position.clone();
    const robotHandVel = new THREE.Vector3();
    const interactionTarget = new THREE.Vector3();
    const humanFocusTarget = new THREE.Vector3();
    const robotFocusTarget = new THREE.Vector3();
    const interactionLightOrigin = new THREE.Vector3(0, 1.7, 0);
    setStatusMessage("Entering 3D Mode — Morphing 2D board to 3D arena...");

    // Render at most ~60 fps on normal devices and 30 fps on low-power
    // machines. ProMotion Macs otherwise render this scene at 120 fps,
    // doubling CPU-side draw-call and React/Three work for no visible benefit.
    // The accumulator keeps the cap accurate on 60/75/90/120/144 Hz.
    const RENDER_BUDGET_MS = isLowPowerDevice ? 1000 / 30 : 1000 / 60;
    let renderAccumulatorMs = RENDER_BUDGET_MS;
    let lastFrameRequestAt = performance.now();
    function animate(now = performance.now()) {
      animRef.current = requestAnimationFrame(animate);
      renderAccumulatorMs = Math.min(
        renderAccumulatorMs + (now - lastFrameRequestAt),
        RENDER_BUDGET_MS * 3,
      );
      lastFrameRequestAt = now;
      if (renderAccumulatorMs < RENDER_BUDGET_MS) return;
      renderAccumulatorMs = Math.min(
        renderAccumulatorMs - RENDER_BUDGET_MS,
        RENDER_BUDGET_MS,
      );
      if (document.visibilityState === "hidden") return;

      const deltaSeconds = Math.min(0.05, Math.max(0.001, (now - previousFrameTime) / 1000));
      previousFrameTime = now;

      applyLightingSettings();

      let humanEmotePose: HumanEmotePose | null = null;
      if (activeHumanEmote) {
        const progress =
          (now - activeHumanEmote.startedAt) / activeHumanEmote.duration;
        if (progress >= 1) {
          activeHumanEmote = null;
          setHumanEmoteBanner(null);
        } else {
          humanEmotePose = evaluateHumanEmote(activeHumanEmote.kind, progress);
        }
      }

      // Watchdog: if the robot is flagged busy but no animation object exists,
      // the flag got stuck — clear it so gestures can never be blocked forever.
      if (robotAnimatingRef.current && !robotAnim) {
        robotAnimatingRef.current = false;
      }

      // Smooth camera orbit interpolation & morph logic
      const orbit = camOrbit.current;
      orbit.theta += (smoothOrbit.theta - orbit.theta) * 0.08;
      orbit.phi += (smoothOrbit.phi - orbit.phi) * 0.08;
      orbit.radius += (smoothOrbit.radius - orbit.radius) * 0.08;
      const cx = orbit.radius * Math.sin(orbit.phi) * Math.cos(orbit.theta);
      const cy = orbit.radius * Math.cos(orbit.phi);
      const cz = orbit.radius * Math.sin(orbit.phi) * Math.sin(orbit.theta);

      if (morphT < 1.0) {
        morphT = Math.min(1.0, morphT + deltaSeconds * 1.35);
        const ease = morphT * morphT * (3 - 2 * morphT); // Smoothstep curve

        // Camera lerps smoothly from top-down 2D flat view to 3D perspective
targetCamPos.set(cx, cy, cz);
        camera.position.lerpVectors(topDownPos, targetCamPos, ease);
        camera.lookAt(0, 0, 0);

        // Extrude board, frame, pedestal & tiles Y scale smoothly
        const flatY = Math.max(0.005, ease);
        pedestal.scale.set(1, flatY, 1);
        frameMesh.scale.set(1, flatY, 1);
        for (const tile of tileMeshes) {
          tile.scale.set(1, flatY, 1);
        }

        // Extrude 3D pieces height smoothly from flat surface
        for (const [, pGroup] of pieces) {
          pGroup.scale.set(1, flatY, 1);
        }

        // Human player figure glides into their seat (South for White, North
        // for Black, mirrored so each player sees their own avatar nearby).
        human.position.set(
          0,
          0,
          THREE.MathUtils.lerp(playerColor === "b" ? -13.5 : 13.5, humanSideZ, ease),
        );

        // Enemy Computer AI figure glides into seat at North (z = -5.6)
        robot.position.set(0, 0, THREE.MathUtils.lerp(-13.5, -5.6, ease));

        if (morphT >= 1.0) {
          setStatusMessage(
            multiplayerActiveRef.current
              ? "3D Arena Active — two hands, one board"
              : "3D Arena Active — Opponents seated face-to-face",
          );
          if (
            !introGreeted &&
            autoTauntsRef.current &&
            !isE2ETest &&
            !multiplayerActiveRef.current
          ) {
            introGreeted = true;
            triggerRobotEmote("nod", "Your move. Show me what you've got.");
          }
        }
      } else {
        if (cameraShakeIntensity > 0.002) {
          cameraShakeIntensity *= Math.exp(-9 * deltaSeconds);
          camera.position.set(
            cx + (Math.random() - 0.5) * cameraShakeIntensity,
            cy + (Math.random() - 0.5) * cameraShakeIntensity,
            cz + (Math.random() - 0.5) * cameraShakeIntensity,
          );
        } else {
          cameraShakeIntensity = 0;
          camera.position.set(cx, cy, cz);
        }
        camera.lookAt(0, 0, 0);

        pedestal.scale.set(1, 1, 1);
        frameMesh.scale.set(1, 1, 1);
        for (const tile of tileMeshes) tile.scale.set(1, 1, 1);
        human.position.set(0, 0, humanSideZ);
        robot.position.x = 0;
        robot.position.z = -5.6;
      }

      arenaHalo.rotation.z += deltaSeconds * 0.06;
      innerHalo.rotation.z -= deltaSeconds * 0.1;
      const focusPulse = 1 + Math.sin(now * 0.006) * 0.045;
      selectionRing.scale.setScalar(selectionRing.visible ? focusPulse : 1);
      cursorRing.rotation.z += deltaSeconds * 0.8;
      if (destHighlight.visible) {
        const targetPulse = 1 + Math.sin(now * 0.008) * 0.035;
        destHighlight.scale.setScalar(targetPulse);
      } else {
        destHighlight.scale.setScalar(1);
      }

      // Small idle motions keep both figures alive without competing with the
      // hand and arm choreography. The motion is intentionally restrained so
      // the chessboard remains the visual focus.
      const playerEngagement = grabbedPieceSquare
        ? 1
        : handActiveRef.current
          ? activeGesture === "palm"
            ? 0.7
            : activeGesture === "fist"
              ? 0.9
              : 0.35
          : 0;
      const robotEngagement = robotAnim ? 1 : playerEngagement * 0.72;
      interactionTarget.set(
        finger3dRef.current?.x ?? 0,
        1.65,
        finger3dRef.current?.z ?? 0,
      );
      if (grabbedPieceSquare) {
        interactionTarget.copy(squareToPosition(grabbedPieceSquare));
        interactionTarget.y = 1.8;
      }
      humanFocusTarget.set(
        THREE.MathUtils.clamp(interactionTarget.x * 0.038, -0.22, 0.22),
        THREE.MathUtils.clamp(-interactionTarget.z * 0.018, -0.08, 0.08),
        0,
      );
      robotFocusTarget.set(
        THREE.MathUtils.clamp(-interactionTarget.x * 0.032, -0.18, 0.18),
        THREE.MathUtils.clamp(-interactionTarget.z * 0.014, -0.06, 0.06),
        0,
      );
      const humanBreath = Math.sin(now * 0.00155);
      const humanReachDepth = THREE.MathUtils.clamp((-humanHand.position.z - 1.0) * 0.045, 0, 0.14);
      const humanReachTwist = THREE.MathUtils.clamp(-humanHand.position.x * 0.032, -0.14, 0.14);
      const humanTorsoLerp = 1 - Math.exp(-7 * deltaSeconds);
      humanIdle.torso.rotation.x += (-humanReachDepth - humanIdle.torso.rotation.x) * humanTorsoLerp;
      humanIdle.torso.rotation.y += (humanReachTwist - humanIdle.torso.rotation.y) * humanTorsoLerp;
      humanIdle.torso.rotation.z = humanBreath * 0.008;
      humanIdle.chest.position.y = 1.44 + humanBreath * 0.006;
      humanIdle.head.rotation.y = humanBreath * 0.018 + humanFocusTarget.x * playerEngagement;
      humanIdle.head.rotation.x = humanFocusTarget.y * playerEngagement;
      humanIdle.head.rotation.z = Math.sin(now * 0.0011) * 0.008;
      humanIdle.jaw.rotation.z = Math.sin(now * 0.0013) * 0.004 + playerEngagement * 0.012;
      humanIdle.hair.rotation.y = humanBreath * 0.012;
      const blinkPhase = Math.sin(now * 0.00118);
      const blink = Math.abs(blinkPhase) > 0.985 ? 0.12 : 1;
      humanIdle.eyeL.scale.y = 0.68 * blink;
      humanIdle.eyeR.scale.y = 0.68 * blink;

      if (humanEmotePose) {
        const emoteLerp = 1 - Math.exp(-12 * deltaSeconds);
        humanIdle.head.rotation.x +=
          (humanEmotePose.head.x - humanIdle.head.rotation.x) * emoteLerp;
        humanIdle.head.rotation.y +=
          (humanEmotePose.head.y - humanIdle.head.rotation.y) * emoteLerp;
        humanIdle.head.rotation.z +=
          (humanEmotePose.head.z - humanIdle.head.rotation.z) * emoteLerp;
        humanIdle.torso.rotation.x +=
          (humanEmotePose.torso.x - humanIdle.torso.rotation.x) * emoteLerp;
        humanIdle.torso.rotation.y +=
          (humanEmotePose.torso.y - humanIdle.torso.rotation.y) * emoteLerp;
        humanIdle.torso.rotation.z +=
          (humanEmotePose.torso.z - humanIdle.torso.rotation.z) * emoteLerp;
      }

      if (grabbedPieceSquare || gestureAnim || robotAnim) {
        lastPlayerActivityAt = now;
      } else if (
        morphT >= 1.0 &&
        autoTauntsRef.current &&
        !isE2ETest &&
        !multiplayerActiveRef.current &&
        !activeEmote &&
        liveAiModeRef.current === "off" &&
        !replayActiveRef.current &&
        chessRef.current.turn() === playerColorRef.current &&
        !chessRef.current.isGameOver() &&
        now - lastPlayerActivityAt > 18000
      ) {
        const idleKinds: RobotEmoteKind[] = ["beckon", "shrug", "shake"];
        const nextKind = idleKinds[idleTauntCount % idleKinds.length];
        idleTauntCount += 1;
        triggerRobotEmote(nextKind);
      }

      let emotePose: ReturnType<typeof evaluateRobotEmotePose> | null = null;
      if (activeEmote) {
        activeEmote.elapsed += deltaSeconds;
        if (activeEmote.elapsed >= activeEmote.duration) {
          activeEmote = null;
          setActiveEmoteBanner(null);
        } else {
          emotePose = evaluateRobotEmotePose(activeEmote);
        }
      }

      robotHeadWorld.set(0, 2.78, 0.02);
      robot.localToWorld(robotHeadWorld);
      const camAngles = computeLookAtCameraAngles(
        robotHeadWorld.x,
        robotHeadWorld.y,
        robotHeadWorld.z,
        camera.position.x,
        camera.position.y,
        camera.position.z,
      );
      // Subtle periodic glance toward the viewer's screen even during calm idle
      const ambientLook =
        !robotAnim && !emotePose ? Math.max(0, Math.sin(now * 0.00055)) * 0.28 : 0;
      const lookWeight = emotePose ? emotePose.lookAtCamera : ambientLook;

      const robotBreath = Math.sin(now * 0.00125);
      const targetTorsoX = emotePose ? emotePose.torsoPitch : 0;
      const targetTorsoY = emotePose ? emotePose.torsoYaw : 0;
      const targetTorsoZ = robotBreath * 0.006 + (emotePose ? emotePose.torsoRoll : 0);
      const torsoLerp = 1 - Math.exp(-9 * deltaSeconds);
      robotIdle.torso.rotation.x += (targetTorsoX - robotIdle.torso.rotation.x) * torsoLerp;
      robotIdle.torso.rotation.y += (targetTorsoY - robotIdle.torso.rotation.y) * torsoLerp;
      robotIdle.torso.rotation.z += (targetTorsoZ - robotIdle.torso.rotation.z) * torsoLerp;

      let baseHeadY = Math.sin(now * 0.0009) * 0.014 + robotFocusTarget.x * robotEngagement;
      let baseHeadX = robotFocusTarget.y * robotEngagement;
      if (robotAnim && (robotAnim.style === "laser" || robotAnim.style === "telepathy")) {
        const aimPos =
          robotAnim.style === "laser" && robotAnim.elapsed < robotAnim.totalDuration * 0.56
            ? robotAnim.dropPos
            : robotAnim.piece?.position ?? robotAnim.dropPos;
        const aimAngles = computeLookAtCameraAngles(
          robotHeadWorld.x,
          robotHeadWorld.y,
          robotHeadWorld.z,
          aimPos.x,
          aimPos.y + 0.45,
          aimPos.z,
        );
        baseHeadY = aimAngles.yaw;
        baseHeadX = aimAngles.pitch;
      }
      const effectiveLookWeight = robotAnim ? 0 : lookWeight;
      const targetHeadY =
        THREE.MathUtils.lerp(baseHeadY, camAngles.yaw, effectiveLookWeight) +
        (emotePose ? emotePose.headYaw : 0);
      const targetHeadX =
        THREE.MathUtils.lerp(baseHeadX, camAngles.pitch, effectiveLookWeight) +
        (emotePose ? emotePose.headPitch : 0);
      const targetHeadZ = robotBreath * 0.006 + (emotePose ? emotePose.headRoll : 0);
      const headLerp = 1 - Math.exp(-11 * deltaSeconds);
      robotIdle.head.rotation.x += (targetHeadX - robotIdle.head.rotation.x) * headLerp;
      robotIdle.head.rotation.y += (targetHeadY - robotIdle.head.rotation.y) * headLerp;
      robotIdle.head.rotation.z += (targetHeadZ - robotIdle.head.rotation.z) * headLerp;

      robotIdle.chestCore.scale.setScalar(1 + Math.sin(now * 0.004) * 0.08);
      const moveSpinBoost =
        robotAnim?.style === "laser"
          ? 6.5
          : robotAnim?.style === "telepathy"
            ? 4.2
            : 1;
      robotIdle.chestCoreRing.rotation.z +=
        deltaSeconds * 0.45 * Math.max(moveSpinBoost, emotePose ? emotePose.coreSpinMultiplier : 1);
      robotIdle.antennaBall.scale.setScalar(1 + Math.sin(now * 0.005) * 0.08);
      const robotVisorMaterial = (robotIdle.visor as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (robotAnim?.style === "laser") {
        robotVisorMaterial.emissive.lerp(laserVisorColor, 1 - Math.exp(-14 * deltaSeconds));
      } else if (robotAnim?.style === "telepathy") {
        robotVisorMaterial.emissive.lerp(telepathyVisorColor, 1 - Math.exp(-10 * deltaSeconds));
      } else if (emotePose && emotePose.visorTintWeight > 0) {
        robotEmoteVisorColor.setHex(emotePose.visorColorHex);
        robotVisorMaterial.emissive
          .copy(robotBaseVisorColor)
          .lerp(robotEmoteVisorColor, emotePose.visorTintWeight);
      } else {
        robotVisorMaterial.emissive.lerp(robotBaseVisorColor, 1 - Math.exp(-8 * deltaSeconds));
      }
      const moveVisorBoost =
        robotAnim?.style === "laser"
          ? 1.8
          : robotAnim?.style === "telepathy"
            ? 1.05
            : 0;
      robotVisorMaterial.emissiveIntensity =
        1.15 +
        Math.sin(now * 0.003) * 0.18 +
        robotEngagement * 0.32 +
        moveVisorBoost +
        (emotePose ? emotePose.visorIntensityBoost : 0);
      interactionLight.position.lerpVectors(
        interactionLightOrigin,
        interactionTarget,
        Math.min(1, deltaSeconds * 4),
      );
      interactionLight.intensity = robotEngagement * (0.38 + Math.sin(now * 0.006) * 0.08) * lightingSettingsRef.current.strength;
      humanLight.intensity = (LIGHTING_PRESETS[lightingSettingsRef.current.preset].humanIntensity + playerEngagement * 0.18) * lightingSettingsRef.current.strength;
      robotLight.intensity = (LIGHTING_PRESETS[lightingSettingsRef.current.preset].robotIntensity + robotEngagement * 0.2) * lightingSettingsRef.current.strength;

      if (morphT >= 1.0) {
        const bodyLerp = 1 - Math.exp(-12 * deltaSeconds);
        const targetJumpY = emotePose ? emotePose.bodyJumpY : 0;
        const targetBodyYaw = emotePose ? emotePose.bodyYaw : 0;
        robot.position.y += (targetJumpY - robot.position.y) * bodyLerp;
        robot.rotation.y += (targetBodyYaw - robot.rotation.y) * bodyLerp;
      }

      // Victory fireworks & confetti bursts during over-the-top celebration
      if (emotePose?.celebrationBurst && now - lastCelebrationBurstAt > 110) {
        lastCelebrationBurstAt = now;
        const burstPalette = [0xfbbf24, 0xf43f5e, 0x34d399, 0x38bdf8, 0xe879f9];
        const colorHex = burstPalette[celebrationBurstCount % burstPalette.length];
        const side = celebrationBurstCount % 2 === 0 ? 1 : -1;
        celebrationBurstCount += 1;
        particleOrigin.set(
          robot.position.x + side * (0.45 + (celebrationBurstCount % 3) * 0.3),
          2.85 + (celebrationBurstCount % 3) * 0.35,
          robot.position.z + 0.3,
        );
        particleField.burst(particleOrigin, colorHex, 34);
        vfxLight.color.setHex(colorHex);
        vfxLight.position.copy(particleOrigin);
        vfxLight.intensity = 4.2;
      } else if (!robotAnim) {
        vfxLight.intensity *= Math.exp(-8 * deltaSeconds);
      }

      // Machine core energy and active-piece trails use the same pooled field.
      if (now - lastCoreParticleAt > 72) {
        lastCoreParticleAt = now;
        coreParticleOrigin.set(0, 1.98, 0.45);
        robot.localToWorld(coreParticleOrigin);
        particleField.emit(coreParticleOrigin, 0x67e8f9, 2, 0.12, 0.28, 0.55, 0.05);
      }
      if (now - lastActivePieceParticleAt > 58) {
        lastActivePieceParticleAt = now;
        if (robotAnim?.piece && robotAnim.attached) {
          particleOrigin.copy(robotAnim.piece.position);
          particleOrigin.y += 0.22;
          particleField.emit(particleOrigin, 0x22d3ee, 1, 0.08, 0.18, 0.35, -0.05);
        } else if (gestureAnim) {
          particleOrigin.copy(gestureAnim.piece.position);
          particleOrigin.y += 0.22;
          particleField.emit(particleOrigin, 0x34d399, 1, 0.08, 0.18, 0.35, -0.08);
        } else if (grabbedPieceGroup && grabbedPieceSquare) {
          particleOrigin.copy(grabbedPieceGroup.position);
          particleOrigin.y += 0.24;
          particleField.emit(particleOrigin, 0xfbbf24, 1, 0.08, 0.15, 0.3, -0.08);
        }
      }

      // Robot arm follows the hand
      {
robotDir.subVectors(robotHand.position, robotShoulder.position);
        const len = robotDir.length();
        robotArm.position.copy(robotShoulder.position).add(robotHand.position).multiplyScalar(0.5);
        robotArm.scale.set(1, Math.max(len, 0.01), 1);
        if (len > 0.001) {
          robotArm.quaternion.setFromUnitVectors(robotUp, robotDir.normalize());
        }
      }

      // Human hand follows the tracked hand with biological follow-through, forearm-aligned wrist yaw, and velocity banking
      if (humanEmotePose) {
        // Emotes drive the arm in the avatar's local frame, bypassing the
        // tracked-hand target for the duration of the animation.
        humanHandTargetLocal.set(
          humanEmotePose.hand.x,
          humanEmotePose.hand.y,
          humanEmotePose.hand.z,
        );
      } else {
        if (gestureAnim && gestureAnim.progress < 0.78) {
          humanHandTargetWorld.set(
            gestureAnim.piece.position.x,
            gestureAnim.piece.position.y + 0.56,
            gestureAnim.piece.position.z,
          );
        } else {
          humanHandTargetWorld.copy(humanHandFollowTarget);
          if (!grabbedPieceSquare && !handActiveRef.current) {
            humanHandTargetWorld.y += Math.sin(now * 0.0016) * 0.028;
          }
        }
        humanHandTargetLocal.copy(humanHandTargetWorld).sub(human.position);
        if (playerColor === "b") {
          // The avatar is rotated 180°, so rotate the world offset into its
          // local frame before driving the arm.
          humanHandTargetLocal.x *= -1;
          humanHandTargetLocal.z *= -1;
        }
      }
      prevHumanHandLocal.copy(humanHand.position);
      humanHand.position.lerp(
        humanHandTargetLocal,
        1 - Math.exp(-9.5 * deltaSeconds),
      );
      humanHandVel
        .subVectors(humanHand.position, prevHumanHandLocal)
        .divideScalar(Math.max(0.004, deltaSeconds));
      const humanWrist = computeNaturalWristOrientation({
        shoulderLocal: [humanShoulder.position.x, humanShoulder.position.y, humanShoulder.position.z],
        handLocal: [humanHand.position.x, humanHand.position.y, humanHand.position.z],
        velocityLocal: [humanHandVel.x, humanHandVel.y, humanHandVel.z],
        facingSign: -1,
      });
      const humanCarrying = Boolean(
        (grabbedPieceSquare && grabbedPieceGroup) || (gestureAnim && gestureAnim.progress < 0.68),
      );
      const humanGripTarget = humanEmotePose
        ? humanEmotePose.grip
        : humanCarrying
          ? 0.94
          : activeGesture === "palm"
            ? 0.06
            : 0.22;
      humanGrip += (humanGripTarget - humanGrip) * (1 - Math.exp(-12 * deltaSeconds));
      humanSetGrip(humanGrip);
      const humanRotLerp = 1 - Math.exp(-9 * deltaSeconds);
      humanHand.rotation.y = THREE.MathUtils.lerp(humanHand.rotation.y, humanWrist.yaw, humanRotLerp);
      humanHand.rotation.z = THREE.MathUtils.lerp(
        humanHand.rotation.z,
        (humanCarrying ? -0.1 : activeGesture === "palm" ? 0.02 : 0.06) + humanWrist.bankRoll,
        humanRotLerp,
      );
      humanHand.rotation.x = THREE.MathUtils.lerp(
        humanHand.rotation.x,
        (activeGesture === "palm" ? -0.12 : humanCarrying ? 0.14 : -0.04) + humanWrist.velPitch,
        humanRotLerp,
      );
      if (humanEmotePose) {
        const emoteRot = 1 - Math.exp(-12 * deltaSeconds);
        humanHand.rotation.x +=
          (humanEmotePose.handRot.x - humanHand.rotation.x) * emoteRot;
        humanHand.rotation.y +=
          (humanEmotePose.handRot.y - humanHand.rotation.y) * emoteRot;
        humanHand.rotation.z +=
          (humanEmotePose.handRot.z - humanHand.rotation.z) * emoteRot;
      }
      humanHandMat.emissiveIntensity = Math.max(0, (humanGrip - 0.25) * 1.05);
      {
        humanDir.subVectors(humanHand.position, humanShoulder.position);
        const len = humanDir.length();
        humanArm.position.copy(humanShoulder.position).add(humanHand.position).multiplyScalar(0.5);
        humanArm.scale.set(1, Math.max(len, 0.01), 1);
        if (len > 0.001) {
          humanArm.quaternion.setFromUnitVectors(robotUp, humanDir.normalize());
        }
      }

      // Robot move animation (Hand, Telepathy levitation, or Laser capture blow-up)
      if (robotAnim) {
        const a = robotAnim;
        a.elapsed += deltaSeconds;
        const completed = a.elapsed >= a.totalDuration;
        const normT = THREE.MathUtils.clamp(a.elapsed / Math.max(0.01, a.totalDuration), 0, 1);

        if (a.style === "hand") {
          const restWorld: [number, number, number] = [
            robot.position.x + ROBOT_HAND_REST.x,
            ROBOT_HAND_REST.y,
            robot.position.z + ROBOT_HAND_REST.z,
          ];
          const sample = evaluateNaturalHandMove(
            restWorld,
            [a.fromPos.x, a.fromPos.y, a.fromPos.z],
            [a.dropPos.x, a.dropPos.y, a.dropPos.z],
            normT,
          );
          a.seg = sample.segment;
          a.t = sample.segmentT;

          prevRobotHandLocal.copy(robotHand.position);
          framePos.set(sample.handPos[0], sample.handPos[1], sample.handPos[2]);
          setHandWorld(framePos);
          robotHandVel
            .subVectors(robotHand.position, prevRobotHandLocal)
            .divideScalar(Math.max(0.004, deltaSeconds));

          if (sample.carrying && !a.attached && a.piece) {
            a.attached = true;
            playServoSound(0.62);
            particleOrigin.set(framePos.x, 0.95, framePos.z);
            particleField.emit(particleOrigin, 0x67e8f9, 8, 0.18, 0.55, 0.42, -0.18);
          }
          if (!sample.carrying && a.attached && a.piece) {
            a.piece.position.copy(a.dropPos);
            a.attached = false;
            playServoSound(0.72);
            particleOrigin.copy(a.dropPos);
            particleOrigin.y = 0.28;
            particleField.burst(particleOrigin, 0x22d3ee, 28);
            arenaVfx.spawnLandingRipple(a.dropPos, 0x22d3ee, 2.1);
            if (a.capturedPiece) {
              arenaVfx.spawnDebris(a.dropPos, 0xfbbf24, 18);
            }
            playPlacementSound(false);
          }
          if (sample.carrying && a.attached && a.piece) {
            a.piece.position.set(sample.piecePos[0], sample.piecePos[1], sample.piecePos[2]);
            if (a.secondaryPiece && a.secondaryFrom && a.secondaryTo) {
              a.secondaryPiece.position.lerpVectors(
                a.secondaryFrom,
                a.secondaryTo,
                minimumJerk(sample.castleProgress),
              );
            }
          }

          const robotWrist = computeNaturalWristOrientation({
            shoulderLocal: [robotShoulder.position.x, robotShoulder.position.y, robotShoulder.position.z],
            handLocal: [robotHand.position.x, robotHand.position.y, robotHand.position.z],
            velocityLocal: [robotHandVel.x, robotHandVel.y, robotHandVel.z],
            facingSign: 1,
          });
          robotGrip += (sample.grip - robotGrip) * (1 - Math.exp(-14 * deltaSeconds));
          robotSetGrip(robotGrip);
          const wristLerp = 1 - Math.exp(-11 * deltaSeconds);
          robotHand.rotation.x = THREE.MathUtils.lerp(
            robotHand.rotation.x,
            sample.wristPitch + robotWrist.velPitch,
            wristLerp,
          );
          robotHand.rotation.y = THREE.MathUtils.lerp(
            robotHand.rotation.y,
            robotWrist.yaw,
            wristLerp,
          );
          robotHand.rotation.z = THREE.MathUtils.lerp(
            robotHand.rotation.z,
            sample.wristRoll + robotWrist.bankRoll,
            wristLerp,
          );
          robotHandMat.emissiveIntensity = 0.15 + robotGrip * 0.55;
        } else if (a.style === "telepathy") {
          const focusLerp = 1 - Math.exp(-8 * deltaSeconds);
          robotHand.position.lerp(telepathyHandPos, focusLerp);
          robotHand.rotation.x = THREE.MathUtils.lerp(robotHand.rotation.x, 0.55, focusLerp);
          robotHand.rotation.y = THREE.MathUtils.lerp(robotHand.rotation.y, Math.PI + 0.22, focusLerp);
          robotHand.rotation.z = THREE.MathUtils.lerp(robotHand.rotation.z, -0.15, focusLerp);
          robotGrip += (0.22 - robotGrip) * (1 - Math.exp(-10 * deltaSeconds));
          robotSetGrip(robotGrip);
          robotHandMat.emissiveIntensity = 0.95 + Math.sin(now * 0.018) * 0.35;

          const ease = minimumJerk(normT);
          const lift = Math.sin(normT * Math.PI) * 1.55;
          if (a.piece) {
            a.piece.position.lerpVectors(a.fromPos, a.dropPos, ease);
            a.piece.position.y = 0.15 + lift;
            a.piece.rotation.z = Math.sin(normT * Math.PI * 3) * 0.12 * Math.sin(normT * Math.PI);

            telepathyRingA.visible = true;
            telepathyRingB.visible = true;
            telepathyColumn.visible = true;
            telepathyRingA.position.set(a.piece.position.x, a.piece.position.y + 0.28, a.piece.position.z);
            telepathyRingB.position.set(a.piece.position.x, a.piece.position.y + 0.58, a.piece.position.z);
            telepathyRingA.rotation.z += deltaSeconds * 6.4;
            telepathyRingB.rotation.z -= deltaSeconds * 8.2;
            telepathyRingA.scale.setScalar(1.05 + Math.sin(now * 0.016) * 0.14);
            telepathyRingB.scale.setScalar(0.95 + Math.cos(now * 0.018) * 0.16);
            const colH = Math.max(0.2, a.piece.position.y + 0.35);
            telepathyColumn.scale.set(1, colH, 1);
            telepathyColumn.position.set(a.piece.position.x, colH * 0.5, a.piece.position.z);
            telepathyColumnMat.opacity = 0.28 + Math.sin(now * 0.02) * 0.14;

            vfxLight.color.setHex(0xa855f7);
            vfxLight.position.set(a.piece.position.x, a.piece.position.y + 0.5, a.piece.position.z);
            vfxLight.intensity = 4.5 + Math.sin(now * 0.018) * 1.2;
            arenaVfx.updateTelepathyTether(true, robotHeadWorld, a.piece.position, now * 0.001);

            particleOrigin.copy(a.piece.position);
            particleOrigin.y += 0.25;
            particleField.emit(
              particleOrigin,
              Math.random() < 0.45 ? 0xa855f7 : Math.random() < 0.7 ? 0x38bdf8 : 0xffffff,
              4,
              0.38,
              0.65,
              0.55,
              0.12,
            );
          }

          if (a.capturedPiece && !a.captureDetonated && normT >= 0.78) {
            a.captureDetonated = true;
            a.capturedPiece.visible = false;
            particleOrigin.copy(a.dropPos);
            particleOrigin.y = 0.45;
            particleField.burst(particleOrigin, 0xa855f7, 42);
            particleField.burst(particleOrigin, 0x38bdf8, 28);
            arenaVfx.spawnDebris(a.dropPos, 0xa855f7, 18);
            arenaVfx.spawnLandingRipple(a.dropPos, 0xa855f7, 2.8);
            playPlacementSound(true);
          }

          if (completed && a.piece) {
            a.piece.position.copy(a.dropPos);
            a.piece.rotation.set(0, 0, 0);
            particleOrigin.copy(a.dropPos);
            particleOrigin.y = 0.28;
            particleField.burst(particleOrigin, 0x38bdf8, 32);
            particleField.burst(particleOrigin, 0xa855f7, 24);
            arenaVfx.spawnLandingRipple(a.dropPos, 0x38bdf8, 2.3);
            playPlacementSound(false);
          }
        } else if (a.style === "laser") {
          const handLerp = 1 - Math.exp(-8 * deltaSeconds);
          robotHand.position.lerp(ROBOT_HAND_REST, handLerp);
          robotHand.rotation.x = THREE.MathUtils.lerp(robotHand.rotation.x, -0.05, handLerp);
          robotHand.rotation.y = THREE.MathUtils.lerp(robotHand.rotation.y, Math.PI, handLerp);
          robotHand.rotation.z = THREE.MathUtils.lerp(robotHand.rotation.z, 0.04, handLerp);
          robotGrip += (0.85 - robotGrip) * (1 - Math.exp(-10 * deltaSeconds));
          robotSetGrip(robotGrip);
          robotHandMat.emissiveIntensity = 0.45;

          if (normT < 0.48) {
            laserTargetRing.visible = true;
            laserTargetRing.position.set(a.dropPos.x, 0.22, a.dropPos.z);
            const lockScale = THREE.MathUtils.lerp(1.65, 0.78, THREE.MathUtils.clamp(normT / 0.3, 0, 1));
            laserTargetRing.scale.setScalar(lockScale + Math.sin(now * 0.035) * 0.08);
            laserTargetRing.rotation.z += deltaSeconds * 9.0;
            vfxLight.color.setHex(0xff2a55);
            vfxLight.position.set(a.dropPos.x, 0.8, a.dropPos.z);
            vfxLight.intensity = 2.8 + (normT / 0.48) * 3.5;
          } else {
            laserTargetRing.visible = false;
          }

          if (normT >= 0.3 && normT < 0.54) {
            if (!a.laserFired) {
              a.laserFired = true;
              playLaserBlastSound();
              cameraShakeIntensity = 0.24;
            }
            laserEyeWorldL.copy(laserEyeLocalL);
            laserEyeWorldR.copy(laserEyeLocalR);
            robotIdle.head.localToWorld(laserEyeWorldL);
            robotIdle.head.localToWorld(laserEyeWorldR);
            laserTargetWorld.set(a.dropPos.x, 0.45, a.dropPos.z);

            for (const [beam, core, eyeOrigin] of [
              [laserBeamL, laserCoreL, laserEyeWorldL],
              [laserBeamR, laserCoreR, laserEyeWorldR],
            ] as const) {
              beam.visible = true;
              core.visible = true;
              laserDirScratch.subVectors(laserTargetWorld, eyeOrigin);
              const beamLen = laserDirScratch.length();
              beam.position.copy(eyeOrigin).add(laserTargetWorld).multiplyScalar(0.5);
              core.position.copy(beam.position);
              const pulseW = 1.0 + Math.sin(now * 0.08) * 0.42;
              beam.scale.set(pulseW, Math.max(beamLen, 0.01), pulseW);
              core.scale.set(pulseW * 0.85, Math.max(beamLen, 0.01), pulseW * 0.85);
              if (beamLen > 0.001) {
                beam.quaternion.setFromUnitVectors(robotUp, laserDirScratch.normalize());
                core.quaternion.copy(beam.quaternion);
              }
            }

            vfxLight.color.setHex(0xff3b30);
            vfxLight.position.set(a.dropPos.x, 0.9, a.dropPos.z);
            vfxLight.intensity = 8.5;

            if (a.capturedPiece && !a.captureDetonated) {
              a.capturedPiece.position.set(
                a.dropPos.x + (Math.random() - 0.5) * 0.2,
                0.15 + Math.random() * 0.14,
                a.dropPos.z + (Math.random() - 0.5) * 0.2,
              );
              particleOrigin.copy(laserTargetWorld);
              particleField.emit(particleOrigin, 0xff3b30, 6, 0.32, 1.3, 0.42, -0.35);
              particleField.emit(particleOrigin, 0xffffff, 3, 0.18, 1.1, 0.28, -0.2);
            }
          } else {
            laserBeamL.visible = false;
            laserBeamR.visible = false;
            laserCoreL.visible = false;
            laserCoreR.visible = false;
          }

          if (normT >= 0.46 && !a.captureDetonated) {
            a.captureDetonated = true;
            cameraShakeIntensity = 0.34;
            if (a.capturedPiece) {
              a.capturedPiece.visible = false;
            }
            particleOrigin.set(a.dropPos.x, 0.5, a.dropPos.z);
            particleField.burst(particleOrigin, 0xffffff, 26);
            particleField.burst(particleOrigin, 0xff2a55, 36);
            particleField.burst(particleOrigin, 0xff8c1a, 34);
            particleField.burst(particleOrigin, 0xfde047, 28);
            arenaVfx.spawnFireball(a.dropPos);
            arenaVfx.spawnDebris(a.dropPos, 0xff4500, 26);
            arenaVfx.spawnLandingRipple(a.dropPos, 0xff3b30, 3.2);
          }

          if (normT >= 0.46 && normT < 0.82) {
            const waveT = (normT - 0.46) / 0.36;
            explosionRing.visible = true;
            explosionRing2.visible = true;
            explosionRing.position.set(a.dropPos.x, 0.24 + waveT * 0.26, a.dropPos.z);
            explosionRing.scale.setScalar(0.7 + waveT * 3.2);
            explosionRingMat.opacity = (1 - waveT) * 0.96;
            explosionRing2.position.set(a.dropPos.x, 0.32 + waveT * 0.45, a.dropPos.z);
            explosionRing2.scale.setScalar(0.5 + waveT * 2.1);
            explosionRing2Mat.opacity = (1 - waveT) * 0.9;
            vfxLight.color.setHex(0xff8c1a);
            vfxLight.position.set(a.dropPos.x, 0.9, a.dropPos.z);
            vfxLight.intensity = (1 - waveT) * 9.0;
          } else {
            explosionRing.visible = false;
            explosionRing2.visible = false;
          }

          if (normT >= 0.52 && a.piece) {
            const moveT = THREE.MathUtils.clamp((normT - 0.52) / 0.48, 0, 1);
            const ease = minimumJerk(moveT);
            const lift = Math.sin(moveT * Math.PI) * 1.25;
            a.piece.position.lerpVectors(a.fromPos, a.dropPos, ease);
            a.piece.position.y = 0.15 + lift;
            telepathyRingA.visible = true;
            telepathyRingA.position.set(a.piece.position.x, a.piece.position.y + 0.26, a.piece.position.z);
            telepathyRingA.rotation.z += deltaSeconds * 6.5;
            telepathyRingB.visible = false;
          }

          if (completed && a.piece) {
            a.piece.position.copy(a.dropPos);
            a.piece.rotation.set(0, 0, 0);
            playPlacementSound(false);
          }
        }

        if (completed) {
          hideMoveVfx();
          const finishedStyle = a.style;
          const done = a.done;
          robotAnim = null;
          if (finishedStyle === "hand") playServoSound(0.42);
          setStatusMessage(
            finishedStyle === "laser"
              ? "Target vaporized."
              : finishedStyle === "telepathy"
                ? "Telepathic move completed."
                : "Robot move completed.",
          );
          done();
          syncCheckBeacon();
          if (
            autoTauntsRef.current &&
            !isE2ETest &&
            liveAiModeRef.current === "off" &&
            !replayActiveRef.current
          ) {
            const hist = chessRef.current.history({ verbose: true });
            const lastMove = hist[hist.length - 1];
            const reaction = choosePostMoveEmote({
              isCheckmate: chessRef.current.isCheckmate(),
              isCheck: chessRef.current.isCheck(),
              captured: lastMove?.captured,
              moveCount: hist.length,
            });
            const quip =
              finishedStyle === "laser" && !chessRef.current.isCheckmate()
                ? "Pew pew! Vaporized your piece."
                : finishedStyle === "telepathy" && !chessRef.current.isCheckmate() && !chessRef.current.isCheck()
                  ? "Didn't even need my hands for that one."
                  : reaction.quip;
            triggerRobotEmote(reaction.kind, quip);
          }
        }
      } else {
        robotEmoteHandTarget.copy(ROBOT_HAND_REST);
        if (emotePose && emotePose.handBlend > 0) {
          robotEmoteHandTarget.x += emotePose.handOffset[0];
          robotEmoteHandTarget.y += emotePose.handOffset[1];
          robotEmoteHandTarget.z += emotePose.handOffset[2];
        } else {
          robotEmoteHandTarget.y += Math.sin(now * 0.0014) * 0.025;
        }
        const handLerp = 1 - Math.exp(-9 * deltaSeconds);
        robotHand.position.lerp(robotEmoteHandTarget, handLerp);
        const targetHandRotX = emotePose && emotePose.handBlend > 0 ? -emotePose.handRot[0] : -0.05;
        const targetHandRotY = Math.PI + (emotePose && emotePose.handBlend > 0 ? emotePose.handRot[1] : 0);
        const targetHandRotZ = emotePose && emotePose.handBlend > 0 ? -emotePose.handRot[2] : 0.04;
        robotHand.rotation.x = THREE.MathUtils.lerp(robotHand.rotation.x, targetHandRotX, handLerp);
        robotHand.rotation.y = THREE.MathUtils.lerp(robotHand.rotation.y, targetHandRotY, handLerp);
        robotHand.rotation.z = THREE.MathUtils.lerp(robotHand.rotation.z, targetHandRotZ, handLerp);
        const targetGrip = emotePose?.gripOverride ?? 0.18;
        robotGrip += (targetGrip - robotGrip) * (1 - Math.exp(-10 * deltaSeconds));
        robotSetGrip(robotGrip);
        robotHandMat.emissiveIntensity = 0.15 + robotGrip * 0.55;
      }

      // Smooth piece follow for fist grab (held just under the human hand)
      if (grabbedPieceGroup && grabbedPieceSquare) {
        grabbedPieceGroup.position.lerp(pieceFollowTarget, 0.25);
      }

      // Gesture release animation
      if (gestureAnim) {
        gestureAnim.progress += deltaSeconds / PLAYER_MOVE_DURATION;
        if (gestureAnim.progress >= 1) {
          gestureAnim.piece.position.copy(gestureAnim.to);
          const done = gestureAnim.done;
          gestureAnim = null;
          done();
        } else {
          const easedProgress = minimumJerk(gestureAnim.progress);
          framePos.lerpVectors(gestureAnim.from, gestureAnim.to, easedProgress);
          framePos.y += Math.sin(easedProgress * Math.PI) * gestureAnim.arcHeight;
          gestureAnim.piece.position.copy(framePos);
        }
      }

      particleField.update(deltaSeconds);
      arenaEnv.update(deltaSeconds, now * 0.001);
      arenaVfx.update(deltaSeconds, now * 0.001);
      renderer.render(scene, camera);
    }
    animate();

    const pieceAssets = pieceAssetsRef.current;
    const cleanupVid = videoRef.current;
    return () => {
      disposed = true;
      cancelAnimationFrame(animRef.current);
      window.clearTimeout(cameraStartTimer);
      cameraStartTimer = 0;
      frameScheduler.dispose();
      gestureRecognizer?.close();
      gestureRecognizer = null;
      resizeObserver.disconnect();
      arenaEnv.dispose();
      arenaVfx.dispose();
      lightWoodTex?.dispose();
      darkWoodTex?.dispose();
      disposeThreeResources([scene, ...pieceAssets.values()]);
      bgTex.dispose();
      legalDotGeometry.dispose();
      legalDotMaterial.dispose();
      scene.clear();
      renderer.dispose();
      renderer.domElement.remove();
      if (cleanupVid) {
        cleanupVid.pause();
        cleanupVid.srcObject = null;
      }
      if (videoStream) videoStream.getTracks().forEach((t) => t.stop());
      onCameraStreamRef.current?.(null);
      audioUnlockRef.current = () => {};
      if (audioContext) void audioContext.close();
      audioContext = null;
      audioMasterGain = null;
      const debugWindow = window as unknown as { __sentio3dDebug?: Record<string, unknown> };
      if (debugApi && debugWindow.__sentio3dDebug === debugApi) {
        delete debugWindow.__sentio3dDebug;
      }
      cancelAnimationsRef.current = () => {};
      triggerHumanEmoteRef.current = () => false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative flex h-screen w-screen bg-black light:bg-[#e9e1d1]">
      <div ref={containerRef} className="flex-1 relative overflow-hidden">
        {activeEmoteBanner ? (
          <div
            className={
              activeEmoteBanner.kind === "celebrate"
                ? "pointer-events-none absolute bottom-6 left-1/2 z-30 max-w-[min(90vw,34rem)] -translate-x-1/2 rounded-full border border-amber-400/70 bg-zinc-950/90 px-5 py-2 text-center text-sm font-medium text-amber-100 shadow-xl backdrop-blur-md light:border-amber-500 light:bg-amber-50/95 light:text-amber-950"
                : "pointer-events-none absolute bottom-6 left-1/2 z-30 max-w-[min(90vw,32rem)] -translate-x-1/2 rounded-full border border-cyan-400/40 bg-zinc-950/85 px-4 py-1.5 text-center text-xs text-cyan-100 shadow-lg backdrop-blur-md light:border-teal-400/60 light:bg-white/92 light:text-stone-900"
            }
          >
            <span
              className={
                activeEmoteBanner.kind === "celebrate"
                  ? "mr-2 inline-block h-2.5 w-2.5 rounded-full bg-amber-400 align-middle animate-ping"
                  : "mr-2 inline-block h-2 w-2 rounded-full bg-cyan-400 align-middle animate-pulse"
              }
            />
            <span
              className={
                activeEmoteBanner.kind === "celebrate"
                  ? "mr-1.5 font-bold text-amber-300 light:text-amber-700"
                  : "mr-1.5 font-semibold text-cyan-300 light:text-teal-700"
              }
            >
              Sentio AI ({ROBOT_EMOTE_LABELS[activeEmoteBanner.kind]}):
            </span>
            <span>{activeEmoteBanner.quip}</span>
          </div>
        ) : null}
        {humanEmoteBanner ? (
          <div className="pointer-events-none absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-violet-400/50 bg-zinc-950/90 px-4 py-1.5 text-xs text-violet-100 shadow-lg backdrop-blur-md light:border-violet-400 light:bg-white/92 light:text-violet-800">
            <span aria-hidden="true">{humanEmoteBanner.emoji}</span>
            <span className="font-semibold text-violet-300 light:text-violet-700">
              You:
            </span>
            <span>{humanEmoteBanner.label}</span>
          </div>
        ) : null}
        <div className="absolute top-4 left-4 z-20 flex gap-2 flex-wrap">
          <Button
            variant="outline"
            onClick={onExit}
          >
            ← Exit 3D
          </Button>
          {onOpenMultiplayer && !multiplayerActive && !replayActive ? (
            <Button
              variant="outline"
              size="sm"
              className="border-cyan-500/50 text-cyan-200 hover:bg-cyan-500/20 light:border-teal-400 light:text-teal-800 light:hover:bg-teal-100"
              onClick={() => {
                audioUnlockRef.current();
                onOpenMultiplayer();
              }}
            >
              👥 Play a friend
            </Button>
          ) : null}
          {onOpenAvatarStudio && !replayActive ? (
            <Button
              variant="outline"
              size="sm"
              className="border-violet-500/40 text-violet-200 hover:bg-violet-500/20 light:border-violet-400 light:text-violet-800 light:hover:bg-violet-100"
              onClick={() => {
                audioUnlockRef.current();
                onOpenAvatarStudio();
              }}
            >
              🎭 Avatars
            </Button>
          ) : null}
          {multiplayerActive ? (
            <Badge variant="info">
              Human vs human · You are{" "}
              {playerColor === "w" ? "White" : "Black"}
            </Badge>
          ) : null}
          {onResign && !replayActive && liveAiMode === "off" && !gameResult ? (
            <Button
              variant="outline"
              size="sm"
              className="border-rose-500/50 text-rose-300 hover:bg-rose-500/20 light:border-rose-400 light:text-rose-700 light:hover:bg-rose-100"
              onClick={() => {
                audioUnlockRef.current();
                onResign();
              }}
            >
              Resign
            </Button>
          ) : null}
          <Badge variant="outline">
            {selectedSquare
              ? `Holding ${selectedSquare}`
              : hoveredSquare
                ? `Target ${hoveredSquare} · ${gestureLabel || "move hand"}`
                : handActive
                  ? gestureLabel || "Hand detected"
                  : "Palm to aim · Fist to hold · Hold over a green square for 2s · Palm to release"}
          </Badge>
          {gestureLabel === "Palm" && (
            <Badge variant="success">
              Open palm — move over the board (green square)
            </Badge>
          )}
          {gestureLabel === "Fist" && (
                          <Badge variant="warning">
              Fist — hold the piece, then keep the target steady

            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (calibModeRef.current !== "off") {
                calibModeRef.current = "off";
                setCalibMode("off");
                setStatusMessage("Calibration cancelled");
              } else {
                calibRef.current = {
                  topY: null,
                  bottomY: null,
                  leftX: null,
                  rightX: null,
                };
                calibModeRef.current = "top";
                setCalibMode("top");
                setStatusMessage(
                  `1/4 — hold your hand over the TOP row (${playerColor === "b" ? "White" : "Black"} side) and click anywhere`,
                );
              }
            }}
            className={
              calibMode !== "off"
                ? "bg-violet-800/60 text-violet-200 border-violet-600 hover:bg-violet-700/60 light:border-violet-300/70 light:bg-violet-100 light:text-violet-800"
                : undefined
            }
          >
            {calibMode === "off"
              ? "Calibrate hand"
              : calibMode === "top"
                ? "Click: top row →"
                : calibMode === "bottom"
                  ? "Click: bottom row →"
                  : calibMode === "left"
                    ? "Click: left edge →"
                    : "Click: right edge →"}
          </Button>
        </div>
        <div className="absolute top-20 left-4 z-20 w-96">
          {/* eslint-disable-next-line react-hooks/refs */}
          <GameInfo moves={chessRef.current.history({ verbose: true })} />
        </div>
        {!replayActive ? (
          <div className="absolute bottom-4 left-4 z-20 flex max-w-[min(60vw,34rem)] flex-wrap items-center gap-1.5 rounded-lg border border-zinc-700/50 bg-black/55 p-2 backdrop-blur-sm max-sm:bottom-20 light:border-stone-300/80 light:bg-[#fffdf8]/85">
            <span className="px-1 text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">
              Emote
            </span>
            {HUMAN_EMOTES.map((emote) => (
              <Button
                key={emote.id}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[10px] text-zinc-200 light:text-stone-800"
                title={`Play the ${emote.label.toLowerCase()} emote`}
                onClick={() => {
                  audioUnlockRef.current();
                  if (triggerHumanEmoteRef.current(emote.id)) {
                    onLocalEmote?.(emote.id);
                  }
                }}
              >
                <span aria-hidden="true" className="mr-1">
                  {emote.emoji}
                </span>
                {emote.label}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="absolute bottom-4 right-4 z-20 flex items-center gap-2 rounded-lg bg-black/50 px-3 py-2 border border-zinc-700/50 backdrop-blur-sm light:border-stone-300/80 light:bg-[#fffdf8]/85">
          <Badge variant={handActive ? "success" : "muted"}>
            {handActive ? `Hand · ${gestureLabel || "tracking"}` : "No hand"}
          </Badge>
          {handCount > 1 && (
            <Badge
              variant="warning"
              title={`${handCount} hands detected — only the primary hand drives the cursor.`}
            >
              Multiple hands ({handCount}) · primary
            </Badge>
          )}
        </div>
        <Card className="absolute top-4 right-4 z-20 w-40 bg-black/50 light:bg-[#fffdf8]/85">
          <CardContent className="p-1">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="h-28 w-full scale-x-[-1] rounded-md object-cover"
          />
          <span className="block px-1 pt-1 text-[10px] uppercase tracking-wider text-zinc-400 font-mono light:text-stone-600">
            {cameraUnavailable
              ? "Camera blocked · mouse controls active"
              : "Camera"}
          </span>
          </CardContent>
        </Card>
        <div
          className={`absolute top-52 right-4 z-20 ${
            multiplayerActive ? "hidden" : ""
          } ${aiControlsOpen ? "w-52" : "w-auto"}`}
        >
          {aiControlsOpen ? (
            <Card id="ai-arena-controls" className="border-cyan-500/30 bg-black/60 light:border-teal-300/70 light:bg-[#fffdf8]/92">
            <CardContent className="p-3 text-xs text-zinc-200 light:text-stone-800">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold tracking-wide">Live AI arena</span>
            <div className="flex items-center gap-1">
              <Badge variant={liveAiMode === "off" ? "muted" : "success"}>{liveAiMode === "off" ? "Manual" : "Live"}</Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Hide AI arena controls"
                title="Hide AI arena controls"
                aria-expanded={aiControlsOpen}
                aria-controls="ai-arena-controls"
                onClick={() => setAiControlsOpen(false)}
                className="h-6 w-6 text-zinc-400 hover:bg-white/10 hover:text-white light:text-stone-600 light:hover:bg-stone-200/60 light:hover:text-stone-900"
              >
                ×
              </Button>
            </div>
          </div>
          <label className="mb-2 block">
            <span className="mb-1 block text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">Decision engine</span>
            <Select
              value={liveAiMode}
              onValueChange={(value) => onLiveAiModeChange?.(value as "off" | "minimax" | "mcts")}
            >
              <SelectTrigger id="live-ai-algorithm" />
              <SelectContent>
                <SelectItem value="off">Manual play</SelectItem>
                <SelectItem value="minimax">Minimax</SelectItem>
                <SelectItem value="mcts">MCTS</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="mb-3 block">
            <span className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600"><span>Search depth</span><span className="font-mono text-cyan-300 light:text-teal-800">{liveAiDepth}</span></span>
            <input id="live-ai-depth" type="range" min="1" max="6" value={liveAiDepth} onChange={(event) => onLiveAiDepthChange?.(Number(event.target.value))} className="w-full accent-cyan-400 light:accent-teal-700" />
          </label>
          <div className="mb-3 border-t border-zinc-700/60 pt-2 text-[10px] text-zinc-500 light:border-stone-200/80 light:text-stone-600">{liveAiMode === "off" ? "Use pointer or hand gestures to play." : `Both sides will alternate ${liveAiMode} decisions.`}</div>
          {replayActive ? <div className="mb-3 rounded border border-violet-400/25 bg-violet-400/10 p-2">
            <div className="mb-2 flex items-center justify-between"><span className="font-semibold text-violet-200 light:text-violet-800">Replay studio</span><span className="font-mono text-[10px] text-violet-300 light:text-violet-800">{Math.max(0, replayMoveIndex + 1)}/{replayGames.find((game) => game.id === replayGameId)?.moves.length ?? 0}</span></div>
            {progress && (
              <div className="mb-2 flex items-center gap-2 rounded bg-violet-400/10 px-2 py-1 text-[10px] font-mono text-violet-300 light:text-violet-700">
                <span>🏆 Lv {progress.level ?? 1}</span>
                <span className="text-violet-400/60">·</span>
                <span>{progress.xp} XP</span>
              </div>
            )}
            <Select value={replayGameId} onValueChange={(value) => onReplaySelect?.(value)}>
              <SelectTrigger id="replay-game-select" className="mb-2" />
              <SelectContent>
                {replayGames.map((game) => <SelectItem key={game.id} value={game.id}>{game.label}{game.moves.length === 0 ? " · no moves" : ""}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="flex gap-1.5">
              <Button variant="ghost" size="icon" aria-label="Replay previous move" disabled={replayBusy} onClick={() => onReplayStep?.(-1)}>Prev</Button>
              <Button variant="ghost" size="icon" aria-label={replayPlaying ? "Pause replay" : "Play replay"} onClick={() => onReplayPlayingChange?.(!replayPlaying)}>{replayPlaying ? "Pause" : "Play"}</Button>
              <Button variant="ghost" size="icon" aria-label="Replay next move" disabled={replayBusy} onClick={() => onReplayStep?.(1)}>Next</Button>
            </div>
            <div className="mt-2 text-[10px] text-zinc-500 light:text-stone-600">{replayBusy ? "Robot animating move..." : "Review each move on the 3D board."}</div>
          </div> : null}
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold tracking-wide">Scene lighting</span>
            <Badge variant="info">Live</Badge>
          </div>
          <label className="mb-2 block">
            <span className="mb-1 block text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">Preset</span>
            <Select
              value={lightingPreset}
              onValueChange={(value) => {
                const next = value as LightingPresetName;
                setLightingPreset(next);
                setStatusMessage(`Lighting preset: ${next}`);
              }}
            >
              <SelectTrigger id="lighting-preset" />
              <SelectContent>
                <SelectItem value="studio">Studio</SelectItem>
                <SelectItem value="warm">Warm gallery</SelectItem>
                <SelectItem value="cool">Cool rim</SelectItem>
                <SelectItem value="dramatic">Dramatic</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="mb-2 block">
            <span className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">
              <span>Intensity</span>
              <span>{lightingStrength.toFixed(1)}×</span>
            </span>
            <input
              id="lighting-intensity"
              type="range"
              min="0.55"
              max="1.35"
              step="0.05"
              value={lightingStrength}
              onChange={(event) => setLightingStrength(Number(event.target.value))}
              className="w-full accent-cyan-400 light:accent-teal-700"
            />
          </label>
          <label className="flex items-center justify-between text-[11px]">
            <span>Contact shadows</span>
            <Checkbox
              id="lighting-shadows"
              checked={shadowsEnabled}
              onChange={(event) => setShadowsEnabled(event.target.checked)}
            />
          </label>
          <label className="mt-2 flex items-center justify-between text-[11px]">
            <span>Mechanical audio</span>
            <Checkbox
              id="mechanical-audio"
              checked={soundEnabled}
              onChange={(event) => {
                const enabled = event.target.checked;
                setSoundEnabled(enabled);
                if (enabled) audioUnlockRef.current();
              }}
            />
          </label>
          <div className="mt-3 border-t border-zinc-700/60 pt-2.5 light:border-stone-200/80">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-semibold tracking-wide">Bot taunts</span>
              <Badge variant={autoTauntsEnabled ? "info" : "muted"}>
                {autoTauntsEnabled ? "Auto" : "Manual"}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                ["nod", "shake", "beckon", "glare", "salute", "shrug"] as RobotEmoteKind[]
              ).map((kind) => (
                <Button
                  key={kind}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-1.5 text-[10px]"
                  onClick={() => {
                    audioUnlockRef.current();
                    triggerRobotEmoteRef.current(kind);
                  }}
                >
                  {ROBOT_EMOTE_LABELS[kind]}
                </Button>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="col-span-2 h-6 border-amber-400/50 px-1.5 text-[10px] text-amber-200 hover:bg-amber-500/20 light:border-amber-500/60 light:text-amber-800 light:hover:bg-amber-100"
                onClick={() => {
                  audioUnlockRef.current();
                  triggerRobotEmoteRef.current("celebrate");
                }}
              >
                Victory Celebrate
              </Button>
            </div>
            <label className="mt-2 block">
              <span className="mb-1 block text-[10px] uppercase tracking-wider text-zinc-400 light:text-stone-600">
                Move style
              </span>
              <Select
                value={robotMoveStylePref}
                onValueChange={(value) =>
                  setRobotMoveStylePref(value as RobotMoveStylePreference)
                }
              >
                <SelectTrigger id="bot-move-style" />
                <SelectContent>
                  <SelectItem value="auto">Auto mix (Hand + Powers)</SelectItem>
                  <SelectItem value="telepathy">Telepathy only</SelectItem>
                  <SelectItem value="laser">Laser captures + Telepathy</SelectItem>
                  <SelectItem value="hand">Classic hand only</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="mt-2 flex items-center justify-between text-[11px]">
              <span>Auto reactions</span>
              <Checkbox
                id="bot-auto-taunts"
                checked={autoTauntsEnabled}
                onChange={(event) => setAutoTauntsEnabled(event.target.checked)}
              />
            </label>
          </div>
          </CardContent>
            </Card>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Show AI arena controls"
              title="Show AI arena controls"
              aria-expanded={aiControlsOpen}
              aria-controls="ai-arena-controls"
              onClick={() => setAiControlsOpen(true)}
              className="ml-auto flex h-9 items-center gap-1.5 rounded-lg border-cyan-500/30 bg-black/60 px-2.5 text-[10px] font-semibold text-cyan-200 shadow-xl backdrop-blur-md light:border-teal-300/70 light:bg-[#fffdf8]/92 light:text-teal-800"
            >
              <span aria-hidden="true">⚙</span>
              AI controls
              <span aria-hidden="true">‹</span>
            </Button>
          )}
        </div>
      </div>

      {webglError && (
        <div className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-zinc-950/95 px-6 text-center text-zinc-200">
          <p className="text-lg font-semibold">3D view could not start</p>
          <p className="max-w-md text-sm text-zinc-400">
            This browser could not create a WebGL context — usually hardware
            acceleration is disabled or the GPU is blocklisted. Enable
            hardware acceleration, or keep playing on the 2D board.
          </p>
          <Button variant="outline" onClick={onExit}>
            ← Back to the 2D board
          </Button>
        </div>
      )}
    </div>
  );
}
