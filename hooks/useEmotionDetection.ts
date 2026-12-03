"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import {
  classifyEmotion,
  pickEmotion,
  pickStableEmotion,
  type EmotionScores,
} from "@/lib/emotionClassifier";
import { fuseEmotion, type GameSignals } from "@/lib/emotionFusion";
import {
  createBlendshapeEmotionTracker,
  type BlendshapeEmotionReading,
} from "@/lib/blendshapeEmotion";
import {
  blendshapeEvidenceFromFeatures,
  type FaceFrame,
  type FacePoint,
} from "@/lib/faceExplain";
import { assessFacePose } from "@/lib/facePose";
import {
  boxFromLandmarks,
  createPrimaryFaceSelector,
  type FaceCandidate,
} from "@/lib/primaryFace";
import {
  installMediaPipeConsoleFilter,
} from "@/lib/mediapipe";
import { runMediaPipeInit } from "@/lib/mediapipeFileset";
import { EMOTION_LABELS, type EmotionLabel } from "@/lib/engineProfiles";

// MediaPipe logs internal INFO lines to stderr, which emscripten forwards to
// console.error. Keep those out of the Next.js dev overlay.
installMediaPipeConsoleFilter();

type FaceApiModule = typeof import("@vladmandic/face-api");
type VisionModule = typeof import("@mediapipe/tasks-vision");
type FaceLandmarkerInstance = Awaited<
  ReturnType<VisionModule["FaceLandmarker"]["createFromOptions"]>
>;

/**
 * Which facial-analysis backend drives emotion detection. Set
 * NEXT_PUBLIC_EMOTION_BACKEND=blendshapes to use the MediaPipe
 * FaceLandmarker valence/arousal pipeline (more accurate separation of
 * calm/neutral/focused/stressed); face-api.js remains the fallback when the
 * blendshape model cannot load. Both fall back to "neutral" when the
 * camera or models are unavailable.
 */
const EMOTION_BACKEND: "face-api" | "blendshapes" =
  process.env.NEXT_PUBLIC_EMOTION_BACKEND === "face-api"
    ? "face-api"
    : "blendshapes";

// MediaPipe blendshapes are cheap enough to sample several times a second.
// 300 ms keeps expressions responsive without re-rendering the whole page on
// every animation frame. Temporal smoothing lives in the blendshape tracker,
// not in a label majority buffer, so brief expressions are not lost.
const DETECTION_INTERVAL_MS = 300;
/** How many timeline samples to retain for the monitor UI. */
const EMOTION_TIMELINE_LIMIT = 120;
/**
 * Relative lead required before the displayed label changes. The blendshape
 * tracker already smooths valence/arousal, so a small margin is enough to
 * prevent flicker without hiding a stress reading that leads frustration by
 * only 6–8%.
 */
const LABEL_SWITCH_MARGIN = 0.05;

/**
 * 640x480 is enough pixels across the face for the landmarker crop. Emotion
 * runs at ~4 Hz, so 20 fps capture keeps the camera pipeline cheap while still
 * giving the detector a fresh frame each sampling tick.
 */
const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 20, max: 24 },
  facingMode: "user",
};

/** Slightly stricter than MediaPipe's 0.5 defaults to reject ghost faces. */
const FACE_LANDMARKER_CONFIDENCE = 0.6;
/**
 * One face is enough for the player. Extra faces cost another landmark
 * inference and are not used by gameplay.
 */
const FACE_LANDMARKER_MAX_FACES = 1;
/** A full Face Mesh has 478 points; fewer means a partial/failed detection. */
const MIN_FACE_LANDMARKS = 400;
/**
 * Hold the last trustworthy emotion through one or two missed detections
 * (blink, brief head turn, autofocus) before dropping to Neutral. The overlay
 * still clears immediately; only the label/scores persist.
 */
const FACE_LOSS_GRACE_MS = 700;

/** Log a persistent inference failure once per session, not every tick. */
let faceApiFailureLogged = false;
let blendshapeFailureLogged = false;

export type EmotionSource = "face-api" | "blendshapes" | "fallback";

export type DetectionOutcome = {
  emotion: EmotionLabel;
  scores: EmotionScores;
};

type DetectionResult = DetectionOutcome & {
  frame: FaceFrame | null;
  /** The primary face changed, so the caller should drop previous smoothing. */
  primaryChanged?: boolean;
  /** How many usable faces were in the frame (for the "multiple faces" UI). */
  faceCount?: number;
};

function fallbackResult(): DetectionResult {
  return {
    ...fallbackOutcome(),
    frame: null,
  };
}

/** One smoothed emotion sample with the time it became active. */
export type EmotionTimelineEntry = {
  emotion: EmotionLabel;
  at: number;
};

function isE2ETestRun(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    new URLSearchParams(window.location.search).has("e2e")
  );
}

function fallbackOutcome(): DetectionOutcome {
  return { emotion: "neutral", scores: classifyEmotion(null).scores };
}

/** face-api.js path: landmarks + full expression distribution → classifier. */
async function detectWithFaceApi(
  faceapi: FaceApiModule,
  videoElement: HTMLVideoElement | null,
  selector: ReturnType<typeof createPrimaryFaceSelector>,
): Promise<DetectionResult> {
  if (
    !videoElement ||
    videoElement.videoWidth === 0 ||
    videoElement.videoHeight === 0
  ) {
    return fallbackResult();
  }

  try {
    // Detect every face so two people in frame do not make the backend
    // alternate between them; the selector picks a stable primary.
    const detections = await faceapi
      .detectAllFaces(
        videoElement,
        new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }),
      )
      .withFaceLandmarks()
      .withFaceExpressions();

    if (detections.length === 0) {
      selector.select([]);
      return fallbackResult();
    }

    const vw = videoElement.videoWidth;
    const vh = videoElement.videoHeight;
    const faces: FaceCandidate[] = detections.map((detection) => {
      const rawBox = detection.detection.box;
      return {
        landmarks: detection.landmarks.positions.map((p) => ({
          x: p.x / vw,
          y: p.y / vh,
        })),
        box: {
          x: rawBox.x / vw,
          y: rawBox.y / vh,
          width: rawBox.width / vw,
          height: rawBox.height / vh,
        },
      };
    });

    const pick = selector.select(faces);
    if (pick.index < 0) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }
    const detection = detections[pick.index];
    if (!detection?.expressions) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }

    // Pass every channel's probability to the classifier instead of argmax:
    // elevated-but-not-dominant fear/disgust/surprise still carry signal.
    const raw = detection.expressions as unknown as Record<string, unknown>;
    const expressions: Record<string, number> = {};
    for (const key of [
      "happy",
      "neutral",
      "sad",
      "angry",
      "fearful",
      "disgusted",
      "surprised",
    ]) {
      const value = raw[key];
      expressions[key] = typeof value === "number" ? value : 0;
    }
    const outcome = classifyEmotion(expressions);

    const { landmarks, box } = faces[pick.index];
    const channels = Object.entries(expressions)
      .map(([name, score]) => ({ name, score }))
      .sort((a, b) => b.score - a.score);

    return {
      ...outcome,
      primaryChanged: pick.changed,
      faceCount: pick.faceCount,
      frame: {
        at: Date.now(),
        source: "face-api",
        videoWidth: vw,
        videoHeight: vh,
        box,
        landmarks,
        evidence: { kind: "expressions", channels },
        emotion: outcome.emotion,
        fusionNotes: [],
      },
    };
  } catch (error) {
    if (process.env.NODE_ENV !== "production" && !faceApiFailureLogged) {
      faceApiFailureLogged = true;
      console.warn(
        "Face-api inference failed; emotion falls back to neutral.",
        error,
      );
    }
    return fallbackResult();
  }
}

/** MediaPipe path: blendshapes → calibrated valence/arousal → scores. */
function detectWithBlendshapes(
  landmarker: FaceLandmarkerInstance,
  videoElement: HTMLVideoElement | null,
  tracker: ReturnType<typeof createBlendshapeEmotionTracker>,
  selector: ReturnType<typeof createPrimaryFaceSelector>,
): DetectionResult {
  if (
    !videoElement ||
    videoElement.readyState < 2 ||
    videoElement.videoWidth === 0 ||
    videoElement.videoHeight === 0
  ) {
    return fallbackResult();
  }

  try {
    const result = landmarker.detectForVideo(videoElement, performance.now());

    // FaceLandmarker emits landmarks and blendshapes in the same order. Build
    // candidates from full meshes only, then let the selector keep the same
    // person even if a second face is more prominent in this frame.
    const faces: FaceCandidate[] = [];
    const sourceIndexes: number[] = [];
    result.faceLandmarks?.forEach((rawLandmarks, sourceIndex) => {
      if (rawLandmarks.length < MIN_FACE_LANDMARKS) return;
      const landmarks: FacePoint[] = rawLandmarks.map((p) => ({
        x: p.x,
        y: p.y,
      }));
      faces.push({ landmarks, box: boxFromLandmarks(landmarks) });
      sourceIndexes.push(sourceIndex);
    });

    const pick = selector.select(faces);
    if (pick.index < 0) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }

    const { landmarks, box } = faces[pick.index];
    const categories =
      result.faceBlendshapes?.[sourceIndexes[pick.index]]?.categories;
    if (!categories?.length) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }
    const plain = categories.map((c) => ({
      categoryName: c.categoryName,
      score: c.score,
    }));

    // Ignore frames that cannot produce a trustworthy blendshape reading:
    // a face too small for fine mouth/eyelid detail, or one with enough yaw
    // or roll that the left/right channels are observing different geometry.
    // The pose estimate is scale-independent (eye line + nose offset), unlike
    // the old bounding-box heuristic.
    if (box.width < 0.14 || box.height < 0.14) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }
    const pose = assessFacePose(landmarks);
    if (!pose?.usable) {
      return { ...fallbackResult(), primaryChanged: pick.changed };
    }

    // A new person should not inherit the previous resting face.
    if (pick.changed) tracker.reset();
    // Blend the trained 52-coefficient model with scale-normalized landmark
    // geometry (eye openness, brow lift/furrow, mouth-corner drop).
    const reading: BlendshapeEmotionReading = tracker.update(plain, landmarks);
    const evidence = blendshapeEvidenceFromFeatures(reading.features);

    return {
      emotion: reading.emotion,
      scores: reading.scores,
      primaryChanged: pick.changed,
      faceCount: pick.faceCount,
      frame: {
        at: Date.now(),
        source: "blendshapes",
        videoWidth: videoElement.videoWidth,
        videoHeight: videoElement.videoHeight,
        box,
        landmarks,
        pose: { yaw: pose.yaw, roll: pose.roll },
        evidence: {
          kind: "blendshapes",
          contributions: evidence.contributions,
          valence: evidence.valence,
          arousal: evidence.arousal,
        },
        emotion: reading.emotion,
        fusionNotes: [],
      },
    };
  } catch (error) {
    if (process.env.NODE_ENV !== "production" && !blendshapeFailureLogged) {
      blendshapeFailureLogged = true;
      console.warn(
        "Blendshape inference failed; emotion falls back to neutral.",
        error,
      );
    }
    return fallbackResult();
  }
}

/**
 * Encapsulates the webcam emotion-detection subsystem: camera lifecycle,
 * model loading, periodic inference, gameplay-signal fusion, and temporal
 * smoothing.
 *
 * Detection runs one of two backends (see EMOTION_BACKEND):
 *   - "face-api"     TinyFaceDetector + FaceExpressionNet, scored by the
 *                    composite classifier (lib/emotionClassifier.ts)
 *   - "blendshapes"  MediaPipe FaceLandmarker blendshapes mapped through a
 *                    valence/arousal circumplex (lib/blendshapeEmotion.ts)
 *
 * When `getGameSignals` is supplied, each reading is additionally fused with
 * gameplay telemetry (lib/emotionFusion.ts) before smoothing.
 *
 * The camera and detector pause while the Board workspace is hidden, the 3D
 * tab is active, or during e2e tests (via the ?e2e query flag).
 */
export function useEmotionDetection(options: {
  activeTab: string;
  workspaceActive: boolean;
  auto: boolean;
  onStatus?: (message: string) => void;
  getGameSignals?: () => Partial<GameSignals> | null;
  /**
   * Keep the face pipeline running while the 3D arena owns the screen. Used
   * by multiplayer, where each player shares their camera and emotion.
   */
  forceActive?: boolean;
  /**
   * The 3D arena already holds the camera for hand tracking, so multiplayer
   * borrows that stream instead of opening a second one. When the mode is on
   * the hook waits for the stream and never falls back to getUserMedia.
   */
  externalStreamMode?: boolean;
  externalStream?: MediaStream | null;
}) {
  const {
    activeTab,
    workspaceActive,
    auto,
    onStatus,
    getGameSignals,
    forceActive = false,
    externalStreamMode = false,
    externalStream = null,
  } = options;
  // Only 3D/replay actually hide the board camera. Depending on the raw tab
  // name restarted the camera every time the user switched coach tabs.
  const cameraPaused =
    (activeTab === "3d" || activeTab === "replay") && !forceActive;

  const videoRef = useRef<HTMLVideoElement>(null);
  const faceapiRef = useRef<FaceApiModule | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerInstance | null>(null);
  // Latest raw detection snapshot for the face-marker overlay. Kept in a ref
  // so the canvas can poll it at rAF cadence without re-rendering the tree.
  const latestFrameRef = useRef<FaceFrame | null>(null);
  // Last usable face reading, for the short dropout grace window.
  const lastFaceReadingRef = useRef<{
    at: number;
    result: DetectionResult;
  } | null>(null);
  const lastUiPublishAtRef = useRef(0);
  const emotionHistoryRef = useRef<EmotionLabel[]>([]);
  const lastSmoothedRef = useRef<EmotionLabel>("neutral");
  // Stable access to the latest telemetry provider without re-triggering
  // the inference effect below.
  const gameSignalsRef = useRef(getGameSignals);
  useEffect(() => {
    gameSignalsRef.current = getGameSignals;
  }, [getGameSignals]);

  // One tracker per session: it owns the adaptive resting baseline, temporal
  // valence/arousal smoothing and label hysteresis.
  const [blendshapeTracker] = useState(() =>
    createBlendshapeEmotionTracker(),
  );
  // Picks the player when more than one face is visible and keeps that choice
  // sticky across frames so a bystander cannot hijack the emotion reading.
  const [primaryFaceSelector] = useState(() =>
    createPrimaryFaceSelector(),
  );

  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [emotion, setEmotion] = useState<EmotionLabel>("neutral");
  const [emotionScores, setEmotionScores] = useState<EmotionScores | null>(
    null,
  );
  const [emotionTimeline, setEmotionTimeline] = useState<
    EmotionTimelineEntry[]
  >([]);
  // State mirror of latestFrameRef for React consumers (the "why" card);
  // updates once per detection cycle, not per animation frame.
  const [latestFrame, setLatestFrame] = useState<FaceFrame | null>(null);
  // How many usable faces are in frame, for the "multiple faces" indicator.
  const [faceCount, setFaceCount] = useState(0);
  const lastFaceCountRef = useRef(0);

  const mountedRef = useRef(true);
  const modelsRequestedRef = useRef(false);
  const shouldLoadModels =
    workspaceActive && auto && (!cameraPaused || forceActive);

  // The page owns viewport scrolling for the lifetime of this hook.
  useEffect(() => {
    mountedRef.current = true;
    document.body.style.overflow = "hidden";
    return () => {
      mountedRef.current = false;
      modelsRequestedRef.current = false;
      document.body.style.overflow = "";
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      faceapiRef.current = null;
    };
  }, []);

  // Load the selected detector once emotion detection is actually needed
  // (Chess active in Auto mood mode). Workspace navigation pauses the camera
  // without repeatedly disposing and reloading the model, and waiting keeps
  // minigame/hub loads from racing a 15MB WASM + model download.
  useEffect(() => {
    if (
      isE2ETestRun() ||
      !shouldLoadModels ||
      modelsRequestedRef.current ||
      landmarkerRef.current ||
      faceapiRef.current
    ) {
      return;
    }
    modelsRequestedRef.current = true;

    const loadFaceApi = (): void => {
      import("@vladmandic/face-api")
        .then((mod) => {
          Promise.all([
            mod.nets.tinyFaceDetector.loadFromUri("/models"),
            mod.nets.faceExpressionNet.loadFromUri("/models"),
            // FaceLandmark68Net is required for .withFaceLandmarks(), which
            // feeds the face-marker overlay (box + 68 landmarks).
            mod.nets.faceLandmark68Net.loadFromUri("/models"),
          ])
            .then(() => {
              if (!mountedRef.current) return;
              faceapiRef.current = mod;
              setModelsLoaded(true);
            })
            .catch((loadErr) => {
              modelsRequestedRef.current = false;
              console.error("Failed to load face-api models:", loadErr);
              onStatus?.("Emotion models failed to load.");
            });
        })
        .catch((importErr) => {
          modelsRequestedRef.current = false;
          console.error("Failed to import face-api:", importErr);
        });
    };

    if (EMOTION_BACKEND === "blendshapes") {
      import("@mediapipe/tasks-vision")
        .then(async (vision) => {
          const createLandmarker = async (
            fileset: Parameters<typeof vision.FaceLandmarker.createFromOptions>[0],
            delegate: "GPU" | "CPU",
          ) =>
            vision.FaceLandmarker.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: "/models/face_landmarker.task",
                delegate,
              },
              runningMode: "VIDEO",
              numFaces: FACE_LANDMARKER_MAX_FACES,
              outputFaceBlendshapes: true,
              outputFacialTransformationMatrixes: false,
              minFaceDetectionConfidence: FACE_LANDMARKER_CONFIDENCE,
              minFacePresenceConfidence: FACE_LANDMARKER_CONFIDENCE,
              minTrackingConfidence: FACE_LANDMARKER_CONFIDENCE,
            });

          const landmarker = await runMediaPipeInit(
            async (fileset) => {
              try {
                return await createLandmarker(fileset, "GPU");
              } catch {
                if (!mountedRef.current) {
                  throw new Error("MediaPipe initialization cancelled");
                }
                return createLandmarker(fileset, "CPU");
              }
            },
            { shouldCancel: () => !mountedRef.current },
          );
          if (!mountedRef.current) {
            landmarker.close();
            return;
          }
          landmarkerRef.current = landmarker;
          setModelsLoaded(true);
        })
        .catch((err) => {
          if (!mountedRef.current) {
            modelsRequestedRef.current = false;
            return;
          }
          console.error(
            "Blendshape backend unavailable; falling back to face-api:",
            err,
          );
          loadFaceApi();
        });
    } else {
      loadFaceApi();
    }
    // onStatus is a stable setState function; omitting it is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldLoadModels]);

  // The Board workspace owns the webcam element. Stop the stream while that
  // element is unmounted, then acquire and attach a fresh stream when Board
  // becomes active again.
  useEffect(() => {
    if (
      isE2ETestRun() ||
      !workspaceActive ||
      cameraPaused ||
      !auto ||
      externalStreamMode
    ) {
      return;
    }

    let mediaStream: MediaStream | null = null;
    let attachedVideo: HTMLVideoElement | null = null;
    let cancelled = false;

    navigator.mediaDevices
      .getUserMedia({ video: VIDEO_CONSTRAINTS })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaStream = stream;
        attachedVideo = videoRef.current;
        if (attachedVideo) {
          attachedVideo.srcObject = stream;
        }
        // New stream can mean new lighting, camera or person — recalibrate
        // the resting face instead of carrying an hour-old baseline forward.
        blendshapeTracker.reset();
        primaryFaceSelector.reset();
        lastSmoothedRef.current = "neutral";
        emotionHistoryRef.current = [];
        lastFaceReadingRef.current = null;
      })
      .catch((err) => {
        if (cancelled) return;
        // Permission denial and "no camera" are expected states, not app
        // faults. Avoid logging them as errors (which also trips the dev
        // overlay); only unexpected media failures need diagnostics.
        const name = err instanceof Error ? err.name : "";
        const expected =
          name === "NotAllowedError" ||
          name === "NotFoundError" ||
          name === "NotReadableError";
        if (!expected) {
          console.warn("Webcam video source offline:", err);
        }
        onStatus?.("Webcam unavailable. Emotion fallback set to neutral.");
      });

    return () => {
      cancelled = true;
      mediaStream?.getTracks().forEach((track) => track.stop());
      if (attachedVideo?.srcObject === mediaStream) {
        attachedVideo.srcObject = null;
      }
    };
    // onStatus is a stable setState function; omitting it is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cameraPaused,
    workspaceActive,
    auto,
    externalStreamMode,
    blendshapeTracker,
    primaryFaceSelector,
  ]);

  // Multiplayer borrows the 3D arena's camera (hand tracking already opened
  // it) instead of requesting a second stream from the same device. The arena
  // owns the tracks, so this effect only attaches and detaches them.
  useEffect(() => {
    if (
      isE2ETestRun() ||
      !externalStreamMode ||
      !externalStream ||
      !workspaceActive ||
      cameraPaused ||
      !auto
    ) {
      return;
    }

    const attachedVideo = videoRef.current;
    if (!attachedVideo) return;
    attachedVideo.srcObject = externalStream;
    attachedVideo.play().catch(() => {
      // Autoplay can reject before the first gesture; the frame loop still
      // receives pixels once the element is allowed to play.
    });

    // A new stream can mean a new person in front of the lens.
    blendshapeTracker.reset();
    primaryFaceSelector.reset();
    lastSmoothedRef.current = "neutral";
    emotionHistoryRef.current = [];
    lastFaceReadingRef.current = null;

    return () => {
      if (attachedVideo.srcObject === externalStream) {
        attachedVideo.srcObject = null;
      }
    };
  }, [
    externalStreamMode,
    externalStream,
    workspaceActive,
    cameraPaused,
    auto,
    blendshapeTracker,
    primaryFaceSelector,
  ]);

  // Periodic inference with fusion + temporal smoothing.
  useEffect(() => {
    const backendReady =
      EMOTION_BACKEND === "blendshapes"
        ? landmarkerRef.current !== null
        : faceapiRef.current !== null;
    if (
      isE2ETestRun() ||
      !workspaceActive ||
      cameraPaused ||
      !auto ||
      !backendReady ||
      !modelsLoaded
    ) {
      return;
    }

    const intervalId = window.setInterval(async () => {
      // Hidden tabs get no useful expression data; skip inference entirely so
      // the webcam/model do not burn CPU in the background.
      if (document.visibilityState === "hidden") return;

      let result: DetectionResult;
      if (EMOTION_BACKEND === "blendshapes") {
        const landmarker = landmarkerRef.current;
        if (!landmarker) return;
        result = detectWithBlendshapes(
          landmarker,
          videoRef.current,
          blendshapeTracker,
          primaryFaceSelector,
        );
      } else {
        const faceapi = faceapiRef.current;
        if (!faceapi) return;
        result = await detectWithFaceApi(
          faceapi,
          videoRef.current,
          primaryFaceSelector,
        );
      }

      const detectedFaces = result.faceCount ?? 0;
      if (detectedFaces !== lastFaceCountRef.current) {
        lastFaceCountRef.current = detectedFaces;
        setFaceCount(detectedFaces);
      }

      // A different person means the previous scores and resting baseline do
      // not apply; start the new face from neutral.
      if (result.primaryChanged) {
        lastFaceReadingRef.current = null;
        lastSmoothedRef.current = "neutral";
        emotionHistoryRef.current = [];
      }

      // A single missed detection (blink, micro head-turn) should not flash
      // Neutral. Reuse the last trustworthy scores for a short grace window,
      // while still reporting no current frame to the overlay.
      const now = Date.now();
      if (result.frame) {
        lastFaceReadingRef.current = { at: now, result };
      } else if (
        lastFaceReadingRef.current &&
        now - lastFaceReadingRef.current.at <= FACE_LOSS_GRACE_MS
      ) {
        result = { ...lastFaceReadingRef.current.result, frame: null };
      } else {
        lastFaceReadingRef.current = null;
      }

      // Fuse with gameplay telemetry when a provider is wired up.
      const signals = gameSignalsRef.current?.();
      const fused = signals
        ? fuseEmotion(result.scores, signals)
        : {
            emotion: pickEmotion(result.scores),
            scores: result.scores,
            notes: [] as string[],
          };

      // Keep the displayed label unless a challenger leads by a clear margin.
      const smoothed = pickStableEmotion(
        fused.scores,
        lastSmoothedRef.current,
        LABEL_SWITCH_MARGIN,
      );
      lastSmoothedRef.current = smoothed;

      // The frame (with fusion notes attached) feeds both the marker overlay
      // (via ref, read at rAF cadence) and the "why" card (via state). The
      // overlay already has the ref immediately; publish the React-visible
      // copy at ~1 Hz so a busy board render never blocks camera sampling.
      if (result.frame) {
        latestFrameRef.current = {
          ...result.frame,
          emotion: smoothed,
          fusionNotes: fused.notes,
        };
      } else {
        latestFrameRef.current = null;
      }

      setEmotion(smoothed);
      setEmotionScores((previous) => {
        if (!previous) return fused.scores;
        for (const label of EMOTION_LABELS) {
          if (Math.abs(previous[label] - fused.scores[label]) > 0.01) {
            return fused.scores;
          }
        }
        return previous;
      });

      if (now - lastUiPublishAtRef.current >= 1000) {
        lastUiPublishAtRef.current = now;
        startTransition(() => {
          setLatestFrame(latestFrameRef.current);
          setEmotionTimeline((prev) => [
            ...prev.slice(-(EMOTION_TIMELINE_LIMIT - 1)),
            { emotion: smoothed, at: Date.now() },
          ]);
        });
      }
      emotionHistoryRef.current.push(smoothed);
      if (emotionHistoryRef.current.length > 7) {
        emotionHistoryRef.current.shift();
      }
    }, DETECTION_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      emotionHistoryRef.current = [];
      lastFaceCountRef.current = 0;
      setFaceCount(0);
    };
  }, [cameraPaused, workspaceActive, auto, modelsLoaded, blendshapeTracker, primaryFaceSelector]);

  return {
    videoRef,
    modelsLoaded,
    emotion,
    setEmotion,
    emotionHistoryRef,
    emotionScores,
    emotionTimeline,
    latestFrame,
    latestFrameRef,
    faceCount,
    emotionBackend: EMOTION_BACKEND,
  };
}
