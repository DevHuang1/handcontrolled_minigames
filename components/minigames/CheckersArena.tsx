"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SoundToggleButton from "@/components/SoundToggleButton";
import HandCamPreview from "@/components/HandCamPreview";
import OpponentCam from "@/components/OpponentCam";
import { useHandTracker } from "@/hooks/useHandTracker";
import {
  playCheckersCapture,
  playCheckersGrab,
  playCheckersKing,
  playCheckersMove,
  playGameDrawSound,
  playGameLoseSound,
  playGameWinSound,
  playUiError,
} from "@/lib/audio";
import {
  createArenaEnvironment,
  createStudioFloorTexture,
  createWoodGrainTexture,
} from "@/lib/arenaEnvironment3D";
import { getRenderQuality, shouldRenderFrame } from "@/lib/renderQuality";
import {
  countPieces,
  findMoveForDrop,
  getLegalMoves,
  isDarkSquare,
  type CheckersColor,
  type CheckersMove,
  type CheckersSquare,
  type CheckersState,
} from "@/lib/checkers";
import type { GameResult } from "@/lib/puzzleProgress";

type OnlineInfo = {
  roomCode: string | null;
  color: CheckersColor | null;
  peerName: string | null;
  connected: boolean;
  remoteStream: MediaStream | null;
  gameResult: GameResult | null;
  onLeave: () => void;
  onRematch: () => void;
  onStream: (stream: MediaStream | null) => void;
};

type CheckersArenaProps = {
  state: CheckersState;
  playerColor: CheckersColor | "both";
  canMove: boolean;
  onMove: (move: CheckersMove) => void;
  onExit: () => void;
  onRematch: () => void;
  statusMessage: string;
  online?: OnlineInfo;
};

const BOARD_OFFSET = 3.5;
const SQUARE = 1;

function squarePos(square: CheckersSquare): THREE.Vector3 {
  return new THREE.Vector3(
    (square.c - BOARD_OFFSET) * SQUARE,
    0,
    (square.r - BOARD_OFFSET) * SQUARE,
  );
}

function squareName(square: CheckersSquare): string {
  return `${"abcdefgh"[square.c]}${8 - square.r}`;
}

function squareAtWorld(x: number, z: number): CheckersSquare | null {
  const c = Math.round(x / SQUARE + BOARD_OFFSET);
  const r = Math.round(z / SQUARE + BOARD_OFFSET);
  if (r < 0 || r > 7 || c < 0 || c > 7) return null;
  if (!isDarkSquare(r, c)) return null;
  return { r, c };
}

/**
 * Hand-controlled 3D checkers.
 *
 * Both players see the same scene; the board is rotated for Black. The
 * multiplayer mode is host-authoritative: White owns the canonical state and
 * streams it over the room relay, Black sends move requests. Local mode keeps
 * the state in the parent and allows both sides on the same screen.
 */
export default function CheckersArena({
  state,
  playerColor,
  canMove,
  onMove,
  onExit,
  onRematch,
  statusMessage,
  online,
}: CheckersArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stateRef = useRef(state);
  const canMoveRef = useRef(canMove);
  const playerColorRef = useRef(playerColor);
  const onMoveRef = useRef(onMove);
  const [selected, setSelected] = useState<string | null>(null);
  const [hint, setHint] = useState("Fist to grab · open palm to drop");

  const hand = useHandTracker({
    videoRef,
    enabled: true,
    onStream: online?.onStream,
  });

  const prevStateRef = useRef(state);
  useEffect(() => {
    const prev = prevStateRef.current;
    if (prev !== state) {
      const prevTotal = countPieces(prev.board, "w") + countPieces(prev.board, "b");
      const nextTotal = countPieces(state.board, "w") + countPieces(state.board, "b");
      const prevKings = prev.board.flat().filter((p) => p?.king).length;
      const nextKings = state.board.flat().filter((p) => p?.king).length;
      const isReset = nextTotal > prevTotal;
      if (!isReset) {
        const captured = prevTotal - nextTotal;
        if (captured > 0) {
          playCheckersCapture(captured);
        } else if (prev.turn !== state.turn) {
          playCheckersMove();
        }
        if (nextKings > prevKings) {
          playCheckersKing();
        }
      }
      if (state.winner && state.winner !== prev.winner) {
        if (state.winner === "draw") playGameDrawSound();
        else if (playerColor === "both" || state.winner === playerColor) playGameWinSound();
        else playGameLoseSound();
      }
    }
    prevStateRef.current = state;
    stateRef.current = state;
  }, [state, playerColor]);
  useEffect(() => {
    canMoveRef.current = canMove;
  }, [canMove]);
  useEffect(() => {
    playerColorRef.current = playerColor;
  }, [playerColor]);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    const blackView = playerColor === "b";
    const placeCamera = () => {
      const aspect = container.clientWidth / Math.max(1, container.clientHeight);
      const framing = Math.min(
        2,
        Math.max(1, 1.28 / Math.max(0.45, aspect)),
      );
      camera.position.set(
        0,
        10.2 * framing,
        (blackView ? -10.8 : 10.8) * framing,
      );
      camera.lookAt(0, 0, 0.25);
    };
    placeCamera();

    let renderer: THREE.WebGLRenderer;
    const quality = getRenderQuality(1.5);
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality.antialias,
        powerPreference: "high-performance",
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false });
      } catch {
        return;
      }
    }
    renderer.setPixelRatio(quality.pixelRatio);
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = quality.shadows;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    const arenaEnv = createArenaEnvironment(scene, "checkers", {
      renderer,
      floorY: -0.22,
    });
    const floorTex = createStudioFloorTexture("#0b111d", "#1e293b");
    const lightWoodTex = createWoodGrainTexture("#e2d2b0", "#b59a6a", 1);
    const darkWoodTex = createWoodGrainTexture("#6b482f", "#3c2414", 1);
    const frameWoodTex = createWoodGrainTexture("#2f2118", "#160e0a", 2);

    scene.add(new THREE.AmbientLight(0xbfd4ff, 0.4));
    const key = new THREE.DirectionalLight(0xfff1d6, 2.3);
    key.position.set(5, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    scene.add(key);
    const rim = new THREE.PointLight(0x38bdf8, 16, 26, 2);
    rim.position.set(-6, 5, -5);
    scene.add(rim);
    const warmRim = new THREE.PointLight(0xf59e0b, 12, 22, 2);
    warmRim.position.set(6, 4.5, 5);
    scene.add(warmRim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({
        color: floorTex ? 0xffffff : 0x0b1220,
        ...(floorTex ? { map: floorTex } : {}),
        roughness: 0.86,
        metalness: 0.1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.22;
    floor.receiveShadow = true;
    scene.add(floor);

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(9.1, 0.36, 9.1),
      new THREE.MeshPhysicalMaterial({
        color: frameWoodTex ? 0xffffff : 0x2b2019,
        ...(frameWoodTex ? { map: frameWoodTex } : {}),
        roughness: 0.42,
        metalness: 0.15,
        clearcoat: 0.35,
        clearcoatRoughness: 0.35,
      }),
    );
    frame.position.y = -0.18;
    frame.receiveShadow = true;
    frame.castShadow = true;
    scene.add(frame);

    const lightSquare = new THREE.MeshPhysicalMaterial({
      color: lightWoodTex ? 0xffffff : 0xd8c7a5,
      ...(lightWoodTex ? { map: lightWoodTex } : {}),
      roughness: 0.48,
      metalness: 0.04,
      clearcoat: 0.18,
      clearcoatRoughness: 0.42,
    });
    const darkSquareMat = new THREE.MeshPhysicalMaterial({
      color: darkWoodTex ? 0xffffff : 0x6b4a32,
      ...(darkWoodTex ? { map: darkWoodTex } : {}),
      roughness: 0.54,
      metalness: 0.04,
      clearcoat: 0.22,
      clearcoatRoughness: 0.38,
    });
    const tileGeo = new THREE.BoxGeometry(SQUARE, 0.1, SQUARE);
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const tile = new THREE.Mesh(
          tileGeo,
          isDarkSquare(r, c) ? darkSquareMat : lightSquare,
        );
        tile.position.set(
          (c - BOARD_OFFSET) * SQUARE,
          -0.01,
          (r - BOARD_OFFSET) * SQUARE,
        );
        tile.receiveShadow = true;
        scene.add(tile);
      }
    }

    const pieceGeo = new THREE.CylinderGeometry(0.34, 0.36, 0.17, 28);
    const crownGeo = new THREE.TorusGeometry(0.21, 0.035, 10, 28);
    const pipGeo = new THREE.SphereGeometry(0.07, 12, 10);
    const whiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.36,
      metalness: 0.12,
      clearcoat: 0.4,
    });
    const blackMat = new THREE.MeshPhysicalMaterial({
      color: 0x1f2937,
      roughness: 0.4,
      metalness: 0.25,
      clearcoat: 0.35,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.24,
      metalness: 0.95,
      emissive: 0x6b4a00,
      emissiveIntensity: 0.25,
    });

    const pieces = new THREE.Group();
    scene.add(pieces);
    const hintGroup = new THREE.Group();
    scene.add(hintGroup);
    const hintGeo = new THREE.RingGeometry(0.38, 0.44, 32);
    const hintMatCyan = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hintMatGold = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    let lastState: CheckersState | null = null;

    function rebuildHints() {
      for (const child of [...hintGroup.children]) hintGroup.remove(child);
      if (!canMoveRef.current || stateRef.current.winner) return;
      const movable = new Map<string, boolean>();
      for (const move of getLegalMoves(stateRef.current)) {
        const key = `${move.from.r},${move.from.c}`;
        movable.set(key, (movable.get(key) ?? false) || move.captures.length > 0);
      }
      for (const [key, capture] of movable) {
        const [r, c] = key.split(",").map(Number);
        const ring = new THREE.Mesh(
          hintGeo,
          capture ? hintMatGold : hintMatCyan,
        );
        ring.rotation.x = -Math.PI / 2;
        const pos = squarePos({ r, c });
        ring.position.set(pos.x, 0.035, pos.z);
        hintGroup.add(ring);
      }
    }

    function rebuildPieces() {
      const current = stateRef.current;
      if (lastState === current) return;
      if (lastState === null && current.board.every((row) => row.every((cell) => !cell))) {
        return;
      }
      lastState = current;
      for (const child of [...pieces.children]) {
        pieces.remove(child);
      }
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const piece = current.board[r][c];
          if (!piece) continue;
          const group = new THREE.Group();
          const body = new THREE.Mesh(
            pieceGeo,
            piece.color === "w" ? whiteMat : blackMat,
          );
          body.castShadow = true;
          body.receiveShadow = true;
          group.add(body);
          if (piece.king) {
            const crown = new THREE.Mesh(crownGeo, goldMat);
            crown.rotation.x = Math.PI / 2;
            crown.position.y = 0.105;
            group.add(crown);
            const pip = new THREE.Mesh(pipGeo, goldMat);
            pip.position.y = 0.13;
            group.add(pip);
          }
          const pos = squarePos({ r, c });
          group.position.set(pos.x, 0.11, pos.z);
          pieces.add(group);
        }
      }
      rebuildHints();
    }

    const cursor = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.4, 40),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cursor.rotation.x = -Math.PI / 2;
    cursor.position.y = 0.24;
    cursor.visible = false;
    scene.add(cursor);

    const selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.44, 0.52, 40),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    selectionRing.rotation.x = -Math.PI / 2;
    selectionRing.visible = false;
    scene.add(selectionRing);

    const destDots: THREE.Mesh[] = [];
    const destRings: THREE.Mesh[] = [];
    const dotGeo = new THREE.CircleGeometry(0.16, 18);
    const dotRingGeo = new THREE.RingGeometry(0.26, 0.31, 24);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dotRingMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    function showDots(squares: CheckersSquare[]) {
      for (const dot of destDots) dot.visible = false;
      for (const ring of destRings) ring.visible = false;
      squares.forEach((square, index) => {
        let dot = destDots[index];
        if (!dot) {
          dot = new THREE.Mesh(dotGeo, dotMat);
          dot.rotation.x = -Math.PI / 2;
          dot.position.y = 0.2;
          scene.add(dot);
          destDots.push(dot);
        }
        let ring = destRings[index];
        if (!ring) {
          ring = new THREE.Mesh(dotRingGeo, dotRingMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.2;
          scene.add(ring);
          destRings.push(ring);
        }
        const pos = squarePos(square);
        dot.position.set(pos.x, 0.2, pos.z);
        dot.visible = true;
        ring.position.set(pos.x, 0.202, pos.z);
        ring.visible = true;
      });
    }

    let selectedSquare: CheckersSquare | null = null;
    let legal: CheckersMove[] = [];

    function clearSelection(message = "Fist to grab · open palm to drop") {
      selectedSquare = null;
      legal = [];
      selectionRing.visible = false;
      showDots([]);
      setSelected(null);
      setHint(message);
    }

    function legalFrom(square: CheckersSquare): CheckersMove[] {
      const current = stateRef.current;
      return getLegalMoves(current).filter(
        (move) =>
          move.from.r === square.r && move.from.c === square.c,
      );
    }

    function pieceCanMove(square: CheckersSquare): boolean {
      const current = stateRef.current;
      const piece = current.board[square.r]?.[square.c];
      if (!piece) return false;
      if (!canMoveRef.current || current.winner) return false;
      const activeColor = playerColorRef.current;
      if (activeColor !== "both" && piece.color !== activeColor) return false;
      if (piece.color !== current.turn) return false;
      return true;
    }

    function grab(square: CheckersSquare | null) {
      if (!square) return;
      if (!pieceCanMove(square)) {
        playUiError();
        setHint(
          "Only your pieces on your turn — captures are mandatory elsewhere.",
        );
        return;
      }
      const moves = legalFrom(square);
      if (moves.length === 0) {
        playUiError();
        setHint("That piece has no legal moves — a capture may be mandatory.");
        return;
      }
      playCheckersGrab();
      selectedSquare = square;
      legal = moves;
      const pos = squarePos(square);
      selectionRing.position.set(pos.x, 0.06, pos.z);
      selectionRing.visible = true;
      const unique: CheckersSquare[] = [];
      for (const move of moves) {
        if (
          !unique.some(
            (entry) => entry.r === move.to.r && entry.c === move.to.c,
          )
        ) {
          unique.push(move.to);
        }
      }
      showDots(unique);
      setSelected(squareName(square));
      setHint("Drop on a green square — open your palm.");
    }

    function drop(square: CheckersSquare | null) {
      if (!selectedSquare) return;
      if (!square) {
        clearSelection("Cancelled.");
        return;
      }
      const move = findMoveForDrop(legal, square);
      if (!move) {
        playUiError();
        clearSelection("Not a legal destination.");
        return;
      }
      const label = squareName(square);
      clearSelection(`Moved to ${label}.`);
      onMoveRef.current(move);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.16);
    const hit = new THREE.Vector3();
    const lastAnimatedState = { current: null as CheckersState | null };
    let lastGesture: "none" | "fist" | "palm" | "point" = "none";
    let prevHover: CheckersSquare | null = null;

    function squareFromNdc(ndcX: number, ndcY: number): CheckersSquare | null {
      pointer.set(ndcX, ndcY);
      raycaster.setFromCamera(pointer, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      return squareAtWorld(hit.x, hit.z);
    }

    function pickAtEvent(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      return squareFromNdc(ndcX, ndcY);
    }

    renderer.domElement.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const square = pickAtEvent(event);
      if (selectedSquare) {
        if (square) drop(square);
        else clearSelection("Cancelled.");
      } else if (square) {
        grab(square);
      }
    });

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      placeCamera();
      renderer.setSize(w, h);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let animationFrame = 0;
    let disposed = false;
    let lastFrameAt = performance.now();
    let lastRenderedAt = 0;

    function animate() {
      if (disposed) return;
      animationFrame = requestAnimationFrame(animate);
      const now = performance.now();
      if (!shouldRenderFrame(lastRenderedAt, quality, now)) return;
      lastRenderedAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;
      arenaEnv.update(dt, now * 0.001);

      rebuildPieces();

      if (stateRef.current !== lastAnimatedState.current) {
        lastAnimatedState.current = stateRef.current;
        if (selectedSquare) {
          const moves = legalFrom(selectedSquare);
          if (
            moves.length === 0 ||
            stateRef.current.winner ||
            (playerColorRef.current !== "both" &&
              stateRef.current.turn !== playerColorRef.current)
          ) {
            clearSelection("Turn changed.");
          } else {
            legal = moves;
          }
        }
        if (stateRef.current.winner) {
          setHint(
            stateRef.current.winner === "draw"
              ? "Draw."
              : `Checkers: ${stateRef.current.winner === "w" ? "White" : "Black"} wins.`,
          );
        }
      }

      const frame = hand.frameRef.current;
      if (!frame.active) {
        cursor.visible = false;
        if (prevHover) {
          prevHover = null;
        }
        if (lastGesture !== "none") lastGesture = "none";
      } else {
        const square = squareFromNdc(frame.ndcX, frame.ndcY);
        if (square) {
          const pos = squarePos(square);
          cursor.position.set(pos.x, 0.24, pos.z);
          cursor.visible = true;
          prevHover = square;
        } else {
          cursor.visible = false;
          prevHover = null;
        }

        if (frame.gesture !== lastGesture) {
          if (frame.gesture === "fist") {
            let grabTarget = square;
            if (!grabTarget || !pieceCanMove(grabTarget)) {
              // Snap to the nearest movable piece within ~0.95 squares so
              // slight drift while closing a fist still grabs reliably.
              let bestDist = 0.95;
              for (const move of getLegalMoves(stateRef.current)) {
                const p = squarePos(move.from);
                const d = Math.hypot(p.x - hit.x, p.z - hit.z);
                if (d < bestDist) {
                  bestDist = d;
                  grabTarget = move.from;
                }
              }
            }
            if (grabTarget) grab(grabTarget);
          } else if (frame.gesture === "palm") {
            drop(square);
          }
          lastGesture = frame.gesture;
        }
      }

      renderer.render(scene, camera);
    }

    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("e2e")
    ) {
      const debug = {
        getSquareCenter: (r: number, c: number) => {
          const rect = renderer.domElement.getBoundingClientRect();
          const v = squarePos({ r, c });
          v.y = 0.2;
          v.project(camera);
          return {
            x: rect.left + ((v.x + 1) / 2) * rect.width,
            y: rect.top + ((1 - v.y) / 2) * rect.height,
          };
        },
        getState: () => stateRef.current,
      };
      (
        window as unknown as { __checkersDebug?: typeof debug }
      ).__checkersDebug = debug;
    }

    rebuildPieces();
    animate();

    return () => {
      if (typeof window !== "undefined") {
        delete (
          window as unknown as { __checkersDebug?: unknown }
        ).__checkersDebug;
      }
      disposed = true;
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      arenaEnv.dispose();
      floorTex?.dispose();
      lightWoodTex?.dispose();
      darkWoodTex?.dispose();
      frameWoodTex?.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
      for (const material of [
        lightSquare,
        darkSquareMat,
        whiteMat,
        blackMat,
        goldMat,
        dotMat,
        cursor.material,
        selectionRing.material,
      ]) {
        material.dispose();
      }
      tileGeo.dispose();
      pieceGeo.dispose();
      crownGeo.dispose();
      pipGeo.dispose();
      dotGeo.dispose();
      dotRingGeo.dispose();
      dotMat.dispose();
      dotRingMat.dispose();
      hintGeo.dispose();
      hintMatCyan.dispose();
      hintMatGold.dispose();
      scene.clear();
    };
    // The scene is mounted once per colour; state and callbacks flow through
    // refs so the render loop never needs to restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerColor]);

  const score = {
    w: countPieces(state.board, "w"),
    b: countPieces(state.board, "b"),
  };
  const winnerLabel =
    state.winner === "draw"
      ? "Draw"
      : state.winner === "w"
        ? "White wins"
        : state.winner === "b"
          ? "Black wins"
          : null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070b12] text-zinc-100 light:bg-[#e9e1d1] light:text-stone-900">
      <div ref={containerRef} className="absolute inset-0" />

      <div className="absolute left-4 top-4 z-20 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onExit}>
          ← All Games
        </Button>
        <Badge variant="info">Checkers · 3D hand arena</Badge>
        <Badge variant={state.winner ? "warning" : "success"}>
          {state.winner
            ? winnerLabel
            : state.turn === "w"
              ? "White to move"
              : "Black to move"}
        </Badge>
        <Badge variant="outline">
          White {score.w} · Black {score.b}
        </Badge>
        <Button
          variant="outline"
          size="sm"
          onClick={onRematch}
        >
          Restart
        </Button>
        <SoundToggleButton />
      </div>

      <div className="absolute right-4 top-4 z-20 w-44">
        <HandCamPreview
          videoRef={videoRef}
          frameRef={hand.frameRef}
          status={hand.status}
          handActive={hand.handActive}
          gesture={hand.gesture}
          heightClass="h-28"
        />
      </div>

      {online && (
        <OpponentCam
          roomCode={online.roomCode}
          color={online.color}
          peerName={online.peerName}
          connected={online.connected}
          remoteStream={online.remoteStream}
          emotion={null}
          mediaState={online.remoteStream ? "connected" : "connecting"}
          gameResult={online.gameResult}
          emote={null}
          onLeave={online.onLeave}
          onRematch={online.onRematch}
        />
      )}

      <div className="pointer-events-none absolute bottom-4 left-4 z-20 max-w-[min(78vw,44rem)] rounded-xl border border-cyan-500/25 bg-black/60 px-4 py-3 backdrop-blur-md light:border-teal-300 light:bg-[#fffdf8]/90">
        <div className="text-[10px] uppercase tracking-[0.18em] text-cyan-300 light:text-teal-700">
          {selected ? `Holding ${selected}` : "Hand control"}
        </div>
        <div className="mt-0.5 text-xs text-zinc-300 light:text-stone-700">
          {hint}
        </div>
        <div className="mt-1 text-[11px] text-zinc-500 light:text-stone-500">
          {statusMessage}
        </div>
      </div>

      <div className="absolute bottom-4 right-4 z-20 rounded-lg border border-zinc-700/60 bg-black/55 px-3 py-2 text-right text-[11px] text-zinc-400 backdrop-blur-sm light:border-stone-300 light:bg-[#fffdf8]/90 light:text-stone-600">
        <div>{playerColor === "both" ? "Local pass & play" : playerColor === "w" ? "You are White" : "You are Black"}</div>
        <div className="text-[10px] text-zinc-500 light:text-stone-500">
          Fist grab · palm drop · click also works
        </div>
      </div>
    </div>
  );
}
