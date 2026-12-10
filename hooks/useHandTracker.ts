"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GestureRecognizer } from "@mediapipe/tasks-vision";
import { createHandDepthTracker } from "@/lib/handDepth";
import {
  classifyHandGesture,
  createGestureSmoother,
  mapCameraToNdc,
  type CannedGestureCategory,
  type HandGesture,
  type LandmarkPoint,
} from "@/lib/handGesture";
import { installMediaPipeConsoleFilter } from "@/lib/mediapipe";
import { runMediaPipeInit } from "@/lib/mediapipeFileset";
import { OneEuroFilter } from "@/lib/oneEuroFilter";
import {
  createPointerPredictor,
  type PointerPredictor,
} from "@/lib/pointerDynamics";
import { getRenderQuality } from "@/lib/renderQuality";
import { createVideoFrameScheduler } from "@/lib/videoFrameScheduler";
import {
  createPrimaryHandSelector,
  palmCenter,
  palmSpan,
  type HandCandidate,
} from "@/lib/primaryHand";

installMediaPipeConsoleFilter();

export type { HandGesture };

export type HandTrackerFrame = {
  active: boolean;
  ndcX: number;
  ndcY: number;
  tipNdcX: number;
  tipNdcY: number;
  /** Tilt-compensated normalized hand depth in [0, 1] (0 = far, 0.5 = neutral, 1 = close/pushed forward). */
  depth: number;
  /** Signed forward-push velocity in normalized units/sec (+ = pushing toward camera). */
  depthVelocity: number;
  /** Filtered physical distance from the webcam in meters. */
  distanceMeters: number;
  gesture: HandGesture;
  /** Confidence of the current gesture classification in [0, 1]. */
  gestureScore: number;
  /** Composite tracking quality in [0, 1] (span stability, depth and gesture confidence). */
  quality: number;
  /** Smoothed screen-space cursor velocity in NDC units/second. */
  velocityX: number;
  velocityY: number;
  /** Predicted fingertip velocity in NDC units/second (wand drawing/swipes). */
  tipVelocityX: number;
  tipVelocityY: number;
  /** Approximate inference + render latency in milliseconds. */
  latencyMs: number;
  handCount: number;
  /** Latest 21 normalized camera-space landmarks (unmirrored) for overlay rendering. */
  landmarks: LandmarkPoint[] | null;
  /** Smoothed normalized camera-space palm center (unmirrored). */
  palm: { x: number; y: number } | null;
  at: number;
};

export type HandTrackerStatus = "idle" | "loading" | "ready" | "unavailable";

const GESTURE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

/**
 * Camera constraints are chosen from a progressive ladder. MediaPipe
 * downscales to 224x224 internally, so low-power devices do not need a
 * 640x480 decode; falling back prevents OverconstrainedError on
 * external/virtual webcams.
 */
const VIDEO_CONSTRAINT_FALLBACKS: MediaStreamConstraints[] = [
  {
    video: { facingMode: "user" },
    audio: false,
  },
  {
    video: true,
    audio: false,
  },
];

const DETECT_MIN_INTERVAL_MS = 33;
const DETECT_MAX_INTERVAL_MS = 100;
const DETECT_HEADROOM = 1.8;
const IDLE_DETECT_INTERVAL_MS = 90;
const HIDDEN_DETECT_INTERVAL_MS = 300;
const HAND_LOST_GRACE_MS = 380;

// Palm-span outlier rejection: ignore 1-2 frame landmark glitches without
// blocking real depth movement toward/away from the camera.
const HAND_MIN_SPAN = 0.025;
const HAND_SPAN_MIN_RATIO = 0.45;
const HAND_SPAN_MAX_RATIO = 2.1;
const HAND_SPAN_MAX_REJECTS = 2;

// One Euro filter tuned for games: steady when hovering, snappy on fast swings.
const PALM_FILTER_OPTIONS = { minCutoff: 1.4, beta: 6.0, dCutoff: 1.5 };
const TIP_FILTER_OPTIONS = { minCutoff: 1.6, beta: 7.5, dCutoff: 1.5 };

async function openCameraStream(): Promise<MediaStream> {
  const quality = getRenderQuality(1.5);
  const candidates: MediaStreamConstraints[] = [
    {
      video: {
        width: { ideal: quality.lowPower ? 480 : 640 },
        height: { ideal: quality.lowPower ? 360 : 480 },
        frameRate: { ideal: quality.lowPower ? 24 : 30 },
        facingMode: "user",
      },
      audio: false,
    },
    ...VIDEO_CONSTRAINT_FALLBACKS,
  ];
  let lastError: unknown;
  for (const constraints of candidates) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
      if (
        error instanceof DOMException &&
        (error.name === "NotAllowedError" ||
          error.name === "PermissionDeniedError" ||
          error.name === "NotReadableError")
      ) {
        throw error;
      }
    }
  }
  throw lastError ?? new Error("Camera unavailable");
}

function waitForVideoReady(
  video: HTMLVideoElement,
  timeoutMs = 3000,
): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("loadedmetadata", finish);
      video.removeEventListener("loadeddata", finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    video.addEventListener("loadedmetadata", finish, { once: true });
    video.addEventListener("loadeddata", finish, { once: true });
  });
}

function recognizerOptions(delegate: "GPU" | "CPU") {
  return {
    baseOptions: {
      modelAssetPath: GESTURE_MODEL_URL,
      delegate,
    },
    runningMode: "VIDEO" as const,
    numHands: 1,
    minHandDetectionConfidence: 0.35,
    minHandPresenceConfidence: 0.35,
    minTrackingConfidence: 0.35,
    cannedGesturesClassifierOptions: { scoreThreshold: 0.35 },
  };
}

/**
 * Camera + MediaPipe hand tracking for the minigames.
 *
 * Uses One Euro filtering, ergonomic comfort-zone NDC mapping, palm-span
 * outlier rejection, hybrid canned + 21-landmark geometric gesture recognition,
 * and automatic GPU -> CPU fallback on runtime inference errors.
 */
export function useHandTracker({
  videoRef,
  enabled = true,
  onStream,
  marginX = 0.14,
  marginY = 0.14,
  pointerLeadMs = 34,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  /** Publish the camera stream so multiplayer can share it over WebRTC. */
  onStream?: (stream: MediaStream | null) => void;
  /**
   * Comfort-zone margins (fractions of the camera frame) mapped to full
   * NDC range. Smaller values reach the interaction extremes with less hand
   * travel; per-game call sites tune these (board corners, racket height,
   * glyph-drawing range).
   */
  marginX?: number;
  marginY?: number;
  /** Palm prediction lead in ms. Sports call sites raise it for snappier paddles. */
  pointerLeadMs?: number;
}) {
  const onStreamRef = useRef(onStream);
  useEffect(() => {
    onStreamRef.current = onStream;
  }, [onStream]);
  const frameRef = useRef<HandTrackerFrame>({
    active: false,
    ndcX: 0,
    ndcY: 0,
    tipNdcX: 0,
    tipNdcY: 0,
    depth: 0.5,
    depthVelocity: 0,
    distanceMeters: 0.55,
    gesture: "none",
    gestureScore: 0,
    quality: 0,
    velocityX: 0,
    velocityY: 0,
    tipVelocityX: 0,
    tipVelocityY: 0,
    latencyMs: 0,
    handCount: 0,
    landmarks: null,
    palm: null,
    at: 0,
  });
  const [status, setStatus] = useState<HandTrackerStatus>(
    enabled ? "loading" : "idle",
  );
  const [handActive, setHandActive] = useState(false);
  const [gesture, setGesture] = useState<HandGesture>("none");
  const [handCount, setHandCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let recognizer: GestureRecognizer | null = null;
    let activeDelegate: "GPU" | "CPU" = "GPU";
    let consecutiveErrors = 0;
    let switchingDelegate = false;
    const frameScheduler = createVideoFrameScheduler(() => videoRef.current);
    let detectInterval = DETECT_MIN_INTERVAL_MS;
    let lastVideoTime = -1;
    let lastTimestampMs = 0;
    let lastSeenAt = 0;
    let publishedActive = false;
    let publishedGesture: HandGesture = "none";
    let publishedCount = 0;

    const selector = createPrimaryHandSelector();
    const smoother = createGestureSmoother();
    const depthTracker = createHandDepthTracker();
    const palmFilterX = new OneEuroFilter(PALM_FILTER_OPTIONS);
    const palmFilterY = new OneEuroFilter(PALM_FILTER_OPTIONS);
    const tipFilterX = new OneEuroFilter(TIP_FILTER_OPTIONS);
    const tipFilterY = new OneEuroFilter(TIP_FILTER_OPTIONS);
    const pointerPredictor: PointerPredictor = createPointerPredictor({
      leadMs: pointerLeadMs,
      maxLead: 0.085,
    });
    const tipPredictor: PointerPredictor = createPointerPredictor({
      leadMs: 26,
      maxLead: 0.06,
    });
    let lastRawCenter: { x: number; y: number } | null = null;

    function resetPositionFilters() {
      palmFilterX.reset();
      palmFilterY.reset();
      tipFilterX.reset();
      tipFilterY.reset();
      pointerPredictor.reset();
      tipPredictor.reset();
    }
    const spanGuard = { value: 0, ready: false, rejects: 0 };

    function resetFilters() {
      palmFilterX.reset();
      palmFilterY.reset();
      tipFilterX.reset();
      tipFilterY.reset();
      pointerPredictor.reset();
      tipPredictor.reset();
      lastRawCenter = null;
      depthTracker.reset();
      spanGuard.ready = false;
      spanGuard.rejects = 0;
      smoother.reset();
    }

    function publish(
      active: boolean,
      nextGesture: HandGesture,
      count: number,
    ) {
      if (publishedActive !== active) {
        publishedActive = active;
        setHandActive(active);
      }
      if (publishedGesture !== nextGesture) {
        publishedGesture = nextGesture;
        setGesture(nextGesture);
      }
      if (publishedCount !== count) {
        publishedCount = count;
        setHandCount(count);
      }
    }

    function scheduleNext(delayMs: number) {
      if (cancelled) return;
      frameScheduler.schedule(detect, Math.max(16, delayMs));
    }

    async function fallbackToCpu() {
      if (cancelled || switchingDelegate || activeDelegate === "CPU") {
        return;
      }
      switchingDelegate = true;
      try {
        recognizer?.close();
        recognizer = null;
        const cpuRecognizer = await runMediaPipeInit(
          (fs) =>
            GestureRecognizer.createFromOptions(fs, recognizerOptions("CPU")),
          { shouldCancel: () => cancelled },
        );
        if (cancelled) {
          cpuRecognizer.close();
          return;
        }
        recognizer = cpuRecognizer;
        activeDelegate = "CPU";
        consecutiveErrors = 0;
        lastTimestampMs = 0;
      } catch (error) {
        if (!cancelled) {
          console.warn("Hand tracker CPU fallback failed:", error);
          setStatus("unavailable");
        }
      } finally {
        switchingDelegate = false;
        if (!cancelled && recognizer) {
          scheduleNext(DETECT_MIN_INTERVAL_MS);
        }
      }
    }

    function detect() {
      if (cancelled || !recognizer || !video || switchingDelegate) return;
      if (document.visibilityState === "hidden") {
        scheduleNext(HIDDEN_DETECT_INTERVAL_MS);
        return;
      }

      const loopStart = performance.now();
      if (
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        video.currentTime === lastVideoTime
      ) {
        scheduleNext(publishedActive ? DETECT_MIN_INTERVAL_MS : IDLE_DETECT_INTERVAL_MS);
        return;
      }

      lastVideoTime = video.currentTime;
      const now = performance.now();
      // MediaPipe VIDEO mode requires strictly monotonically increasing integer timestamps.
      const timestampMs = Math.max(lastTimestampMs + 1, Math.round(now));
      lastTimestampMs = timestampMs;

      let result: ReturnType<GestureRecognizer["recognizeForVideo"]>;
      try {
        result = recognizer.recognizeForVideo(video, timestampMs);
        consecutiveErrors = 0;
      } catch (error) {
        consecutiveErrors += 1;
        if (consecutiveErrors >= 3 && activeDelegate === "GPU") {
          console.warn(
            "GPU hand inference failed repeatedly; switching to CPU delegate:",
            error,
          );
          void fallbackToCpu();
          return;
        }
        scheduleNext(DETECT_MAX_INTERVAL_MS);
        return;
      }

      const inferenceMs = performance.now() - now;
      detectInterval = Math.max(
        DETECT_MIN_INTERVAL_MS,
        Math.min(DETECT_MAX_INTERVAL_MS, inferenceMs * DETECT_HEADROOM),
      );

      const landmarks = result.landmarks ?? [];
      const candidates: HandCandidate[] = landmarks.map((hand) => ({
        center: palmCenter(hand),
        span: palmSpan(hand),
      }));
      const pick = selector.select(candidates);
      const count = pick.handCount;

      if (pick.index < 0 || !landmarks[pick.index]) {
        if (now - lastSeenAt > HAND_LOST_GRACE_MS) {
          frameRef.current = {
            ...frameRef.current,
            active: false,
            depth: 0.5,
            depthVelocity: 0,
            gesture: "none",
            gestureScore: 0,
            quality: 0,
            velocityX: 0,
            velocityY: 0,
            tipVelocityX: 0,
            tipVelocityY: 0,
            latencyMs: 0,
            handCount: count,
            landmarks: null,
            palm: null,
            at: now,
          };
          resetFilters();
          publish(false, "none", count);
        } else {
          frameRef.current = {
            ...frameRef.current,
            quality: frameRef.current.quality * 0.82,
            handCount: count,
            at: now,
          };
          publish(true, publishedGesture, count);
        }
        const elapsed = performance.now() - loopStart;
        scheduleNext(
          (publishedActive ? detectInterval : Math.max(detectInterval, IDLE_DETECT_INTERVAL_MS)) -
            elapsed,
        );
        return;
      }

      const selectedHand = landmarks[pick.index];
      const candidate = candidates[pick.index];

      // Reject sudden 1-2 frame palm-span glitches so bad detections cannot
      // teleport cursors or paddles across the screen.
      if (candidate.span < HAND_MIN_SPAN) {
        const elapsed = performance.now() - loopStart;
        scheduleNext(detectInterval - elapsed);
        return;
      }
      if (pick.changed || !spanGuard.ready) {
        resetFilters();
        spanGuard.value = candidate.span;
        spanGuard.ready = true;
        spanGuard.rejects = 0;
      } else if (
        candidate.span < spanGuard.value * HAND_SPAN_MIN_RATIO ||
        candidate.span > spanGuard.value * HAND_SPAN_MAX_RATIO
      ) {
        spanGuard.rejects += 1;
        if (spanGuard.rejects <= HAND_SPAN_MAX_REJECTS) {
          const elapsed = performance.now() - loopStart;
          scheduleNext(detectInterval - elapsed);
          return;
        }
        spanGuard.value = candidate.span;
        spanGuard.rejects = 0;
      } else {
        spanGuard.rejects = 0;
        spanGuard.value += (candidate.span - spanGuard.value) * 0.15;
      }

      const center = candidate.center;
      const indexTip = selectedHand[8] ?? center;

      // A >0.32 frame-to-frame teleport (hand re-entering far away, tracker
      // swap) should snap the position filters instead of gliding across.
      if (
        lastRawCenter &&
        Math.hypot(center.x - lastRawCenter.x, center.y - lastRawCenter.y) > 0.32
      ) {
        resetPositionFilters();
      }
      lastRawCenter = { x: center.x, y: center.y };

      const smoothX = palmFilterX.filter(center.x, now);
      const smoothY = palmFilterY.filter(center.y, now);
      const smoothTipX = tipFilterX.filter(indexTip.x, now);
      const smoothTipY = tipFilterY.filter(indexTip.y, now);
      lastSeenAt = now;

      const palmNdc = mapCameraToNdc(smoothX, smoothY, marginX, marginY);
      const tipNdc = mapCameraToNdc(smoothTipX, smoothTipY, marginX, marginY);
      const pointer = pointerPredictor.update(palmNdc.ndcX, palmNdc.ndcY, now);
      const tipPointer = tipPredictor.update(tipNdc.ndcX, tipNdc.ndcY, now);
      const aspectRatio =
        video.videoWidth > 0 && video.videoHeight > 0
          ? video.videoWidth / video.videoHeight
          : 4 / 3;
      const worldHand = result.worldLandmarks?.[pick.index];

      const depthSample = depthTracker.update(selectedHand, now, {
        worldLandmarks: worldHand,
        aspectRatio,
      });

      const classified = classifyHandGesture(
        selectedHand,
        result.gestures?.[pick.index] as CannedGestureCategory[] | undefined,
        {
          worldLandmarks: worldHand,
          aspectRatio,
        },
      );
      const confirmed = smoother.update(
        classified.gesture,
        classified.score,
        now,
      );

      const spanStability = Math.max(
        0.25,
        Math.min(
          1,
          1 -
            (Math.abs(candidate.span - spanGuard.value) /
              Math.max(1e-4, spanGuard.value)) *
              2.2,
        ),
      );
      const detectionHealth = Math.max(
        0.2,
        Math.min(1, 1 - inferenceMs / 85),
      );
      const gestureConfidence =
        classified.gesture === "none" ? 0.55 : Math.min(1, classified.score);
      const quality = Math.max(
        0,
        Math.min(
          1,
          0.34 * spanStability +
            0.24 * depthSample.confidence +
            0.24 * gestureConfidence +
            0.18 * detectionHealth,
        ),
      );

      frameRef.current = {
        active: true,
        ndcX: pointer.x,
        ndcY: pointer.y,
        tipNdcX: tipPointer.x,
        tipNdcY: tipPointer.y,
        depth: depthSample.depth,
        depthVelocity: depthSample.depthVelocity,
        distanceMeters: depthSample.distanceMeters,
        gesture: confirmed,
        gestureScore: classified.score,
        quality,
        velocityX: pointer.vx,
        velocityY: pointer.vy,
        tipVelocityX: tipPointer.vx,
        tipVelocityY: tipPointer.vy,
        latencyMs: Math.round(inferenceMs + 1000 / 60),
        handCount: count,
        landmarks: selectedHand.map((pt) => ({ x: pt.x, y: pt.y })),
        palm: { x: smoothX, y: smoothY },
        at: now,
      };
      publish(true, confirmed, count);

      const elapsed = performance.now() - loopStart;
      scheduleNext(detectInterval - elapsed);
    }

    const startTimer = window.setTimeout(async () => {
      try {
        const media = await openCameraStream();
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = media;
        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        await waitForVideoReady(video);
        await video.play().catch(() => {});
        if (cancelled) return;
        onStreamRef.current?.(media);

        recognizer = await runMediaPipeInit(
          async (fs) => {
            try {
              activeDelegate = "GPU";
              return await GestureRecognizer.createFromOptions(
                fs,
                recognizerOptions("GPU"),
              );
            } catch {
              if (cancelled) {
                throw new Error("MediaPipe initialization cancelled");
              }
              activeDelegate = "CPU";
              return GestureRecognizer.createFromOptions(
                fs,
                recognizerOptions("CPU"),
              );
            }
          },
          { shouldCancel: () => cancelled },
        );
        if (cancelled) {
          recognizer.close();
          recognizer = null;
          return;
        }
        setStatus("ready");
        detect();
      } catch (error) {
        if (cancelled) return;
        console.warn("Minigame hand tracker unavailable:", error);
        setStatus("unavailable");
      }
    }, 0);

    return () => {
      cancelled = true;
      frameScheduler.dispose();
      window.clearTimeout(startTimer);
      recognizer?.close();
      recognizer = null;
      if (stream) {
        onStreamRef.current?.(null);
        stream.getTracks().forEach((track) => track.stop());
      }
      if (video.srcObject === stream) video.srcObject = null;
      frameRef.current = {
        active: false,
        ndcX: 0,
        ndcY: 0,
        tipNdcX: 0,
        tipNdcY: 0,
        depth: 0.5,
        depthVelocity: 0,
        distanceMeters: 0.55,
        gesture: "none",
        gestureScore: 0,
        quality: 0,
        velocityX: 0,
        velocityY: 0,
        tipVelocityX: 0,
        tipVelocityY: 0,
        latencyMs: 0,
        handCount: 0,
        landmarks: null,
        palm: null,
        at: 0,
      };
      setHandActive(false);
      setGesture("none");
      setHandCount(0);
    };
  }, [enabled, videoRef, marginX, marginY, pointerLeadMs]);

  return {
    frameRef,
    status,
    handActive,
    gesture,
    handCount,
  } as const;
}
