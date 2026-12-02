"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { FilesetResolver, GestureRecognizer } from "@mediapipe/tasks-vision";
import {
  MEDIAPIPE_WASM_PATH,
  installMediaPipeConsoleFilter,
} from "@/lib/mediapipe";
import {
  createPrimaryHandSelector,
  palmCenter,
  palmSpan,
  type HandCandidate,
} from "@/lib/primaryHand";

installMediaPipeConsoleFilter();

export type HandGesture = "none" | "fist" | "palm" | "point";

export type HandTrackerFrame = {
  active: boolean;
  ndcX: number;
  ndcY: number;
  tipNdcX: number;
  tipNdcY: number;
  gesture: HandGesture;
  handCount: number;
  at: number;
};

export type HandTrackerStatus = "idle" | "loading" | "ready" | "unavailable";

const GESTURE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 960 },
  height: { ideal: 540 },
  frameRate: { ideal: 24, max: 30 },
  facingMode: "user",
};

const DETECT_INTERVAL_MS = 33;
const HAND_LOST_GRACE_MS = 300;
const SMOOTHING = 0.35;
const GESTURE_MIN_SCORE = 0.55;
const GESTURE_VOTES = 3;

type RawCategory = { categoryName?: string; score?: number };

function classify(
  categories: RawCategory[] | undefined,
): { gesture: HandGesture; score: number } {
  const top = categories?.[0];
  const name = top?.categoryName ?? "";
  const score = top?.score ?? 0;
  if (score < GESTURE_MIN_SCORE) return { gesture: "none", score };
  if (name === "Closed_Fist") return { gesture: "fist", score };
  if (name === "Open_Palm") return { gesture: "palm", score };
  if (name === "Pointing_Up") return { gesture: "point", score };
  return { gesture: "none", score };
}

/**
 * Camera + MediaPipe hand tracking for the minigames.
 *
 * Unlike Simulation3D this hook does not know about chess, boards or avatars:
 * it publishes a smoothed screen-space cursor (NDC) and a confirmed fist/palm
 * gesture through a ref. Each game raycasts that cursor into its own scene.
 * React state is only touched when the active/gesture/count actually change,
 * so the 30 Hz inference loop never re-renders the tree.
 */
export function useHandTracker({
  videoRef,
  enabled = true,
  onStream,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  /** Publish the camera stream so multiplayer can share it over WebRTC. */
  onStream?: (stream: MediaStream | null) => void;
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
    gesture: "none",
    handCount: 0,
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
    let detectTimer = 0;
    let lastVideoTime = -1;
    let lastSeenAt = 0;
    let smoothX = 0.5;
    let smoothY = 0.5;
    let tipX = 0.5;
    let tipY = 0.5;
    let smoothed = false;
    let publishedActive = false;
    let publishedGesture: HandGesture = "none";
    let publishedCount = 0;
    let vote: HandGesture[] = [];
    const selector = createPrimaryHandSelector();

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

    function detect() {
      if (cancelled || !recognizer || !video) return;
      if (
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        video.currentTime === lastVideoTime
      ) {
        return;
      }
      lastVideoTime = video.currentTime;
      const now = performance.now();
      let result: ReturnType<GestureRecognizer["recognizeForVideo"]>;
      try {
        result = recognizer.recognizeForVideo(video, now);
      } catch {
        return;
      }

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
            gesture: "none",
            handCount: count,
            at: now,
          };
          vote = [];
          publish(false, "none", count);
        } else {
          frameRef.current = {
            ...frameRef.current,
            handCount: count,
            at: now,
          };
          publish(true, publishedGesture, count);
        }
        return;
      }

      const center = candidates[pick.index].center;
      const indexTip = landmarks[pick.index][8];
      if (!smoothed || pick.changed) {
        smoothX = center.x;
        smoothY = center.y;
        tipX = indexTip?.x ?? center.x;
        tipY = indexTip?.y ?? center.y;
        smoothed = true;
      } else {
        smoothX += (center.x - smoothX) * SMOOTHING;
        smoothY += (center.y - smoothY) * SMOOTHING;
        tipX += ((indexTip?.x ?? center.x) - tipX) * SMOOTHING;
        tipY += ((indexTip?.y ?? center.y) - tipY) * SMOOTHING;
      }
      lastSeenAt = now;

      const raw = classify(
        result.gestures?.[pick.index] as RawCategory[] | undefined,
      );
      vote.push(raw.gesture);
      while (vote.length > GESTURE_VOTES) vote.shift();
      let confirmed: HandGesture = "none";
      if (
        vote.length === GESTURE_VOTES &&
        vote.every((entry) => entry === vote[0] && entry !== "none")
      ) {
        confirmed = vote[0];
      }

      frameRef.current = {
        active: true,
        ndcX: 1 - smoothX * 2,
        ndcY: 1 - smoothY * 2,
        tipNdcX: 1 - tipX * 2,
        tipNdcY: 1 - tipY * 2,
        gesture: confirmed,
        handCount: count,
        at: now,
      };
      publish(true, confirmed, count);
    }

    const startTimer = window.setTimeout(async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: VIDEO_CONSTRAINTS,
        });
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = media;
        video.muted = true;
        video.playsInline = true;
        await video.play().catch(() => {});
        onStreamRef.current?.(media);

        const fileset = await FilesetResolver.forVisionTasks(
          MEDIAPIPE_WASM_PATH,
        );
        if (cancelled) return;
        const options = (delegate: "GPU" | "CPU") => ({
          baseOptions: {
            modelAssetPath: GESTURE_MODEL_URL,
            delegate,
          },
          runningMode: "VIDEO" as const,
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
          cannedGesturesClassifierOptions: { scoreThreshold: 0.55 },
        });
        try {
          recognizer = await GestureRecognizer.createFromOptions(
            fileset,
            options("GPU"),
          );
        } catch {
          if (cancelled) return;
          recognizer = await GestureRecognizer.createFromOptions(
            fileset,
            options("CPU"),
          );
        }
        if (cancelled) {
          recognizer.close();
          recognizer = null;
          return;
        }
        setStatus("ready");
        detectTimer = window.setInterval(detect, DETECT_INTERVAL_MS);
      } catch (error) {
        if (cancelled) return;
        console.warn("Minigame hand tracker unavailable:", error);
        setStatus("unavailable");
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      window.clearInterval(detectTimer);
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
        gesture: "none",
        handCount: 0,
        at: 0,
      };
      setHandActive(false);
      setGesture("none");
      setHandCount(0);
    };
  }, [enabled, videoRef]);

  return {
    frameRef,
    status,
    handActive,
    gesture,
    handCount,
  } as const;
}
