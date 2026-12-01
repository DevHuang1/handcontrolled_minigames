/**
 * Shared browser voice-recording + transcription helpers for the Voice Coach
 * flow. This deliberately does NOT touch move parsing — the Voice Move path in
 * SpeechTab.tsx keeps its own MediaRecorder wiring (but shares these capture
 * helpers). Voice Coach reuses the same /api/transcribe endpoint (language=my)
 * that Voice Move already relies on.
 */

import { prepareSpeechAudio } from "./audioPreprocess";

/**
 * Mic constraints tuned for Burmese speech: mono 48 kHz with browser noise
 * suppression and auto gain. Burmese is tonal and has creaky-voice finals,
 * so a clean, level-consistent mono signal matters more than stereo width.
 */
export const MIC_CAPTURE_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    sampleRate: 48_000,
  },
};

/** Preferred recording container/codecs, best first. */
const RECORDER_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4", // Safari
];

/**
 * Infer a clean file extension for an audio MIME type so backend decoders
 * receive accurate container hints (e.g. Safari's audio/mp4 vs Chrome webm
 * vs conditioned 16 kHz WAV).
 */
export function recorderExtension(mimeType?: string): string {
  const lower = (mimeType ?? "").toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "mp4";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  return "webm";
}

/**
 * Attach a lightweight Web Audio RMS level monitor (0..1) to an active
 * MediaStream. Fails closed to a no-op cleanup in SSR/headless environments.
 */
export function attachAudioLevelMonitor(
  stream: MediaStream,
  onLevel: (level: number) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return () => {};

  let stopped = false;
  let rafId = 0;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;

  try {
    ctx = new AudioCtx();
    if (typeof ctx.createMediaStreamSource !== "function") {
      void ctx.close();
      return () => {};
    }
    source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.6;
    source.connect(analyser);

    const samples = new Uint8Array(analyser.fftSize);
    let lastEmit = 0;

    const tick = (now: number) => {
      if (stopped) return;
      if (now - lastEmit >= 65) {
        lastEmit = now;
        analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const centered = (samples[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        // Scale conversational mic RMS (~0.02..0.25) into a responsive 0..1 meter.
        onLevel(Math.min(1, rms * 4.5));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  } catch {
    return () => {};
  }

  return () => {
    stopped = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    try {
      source?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => {});
    }
    onLevel(0);
  };
}

/**
 * Pick the first recording mimeType the browser actually supports. Pure in
 * the `isSupported` predicate so tests can inject fake support tables.
 */
export function selectRecorderMimeType(
  isSupported: (mimeType: string) => boolean,
): string | null {
  for (const mimeType of RECORDER_MIME_CANDIDATES) {
    if (isSupported(mimeType)) return mimeType;
  }
  return null;
}

/**
 * Wrap a MediaStream in a MediaRecorder using the best supported format at a
 * bitrate high enough to preserve Burmese tones (the default Opus VOIP mode
 * sits near 24-32 kbps, which smears tone contours). Returns null when the
 * browser exposes no usable recorder configuration.
 */
export function createVoiceRecorder(stream: MediaStream): MediaRecorder | null {
  if (typeof MediaRecorder === "undefined") return null;
  const isSupported = (mimeType: string) => {
    try {
      return MediaRecorder.isTypeSupported(mimeType);
    } catch {
      return false;
    }
  };
  const mimeType = selectRecorderMimeType(isSupported);
  try {
    if (mimeType === null) return new MediaRecorder(stream);
    // 128 kbps keeps tonal contours and consonant clusters intact.
    return new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 128_000 });
  } catch {
    try {
      return new MediaRecorder(stream); // Fall back to browser defaults.
    } catch {
      return null;
    }
  }
}

/**
 * A handle for an in-progress microphone recording.
 */
export type VoiceRecordingHandle = {
  /** Stop the recorder, stop all media tracks, and return the audio blob. */
  stop: () => Promise<Blob | null>;
  /** Abort the recording and release the microphone immediately. */
  cancel: () => void;
};

/**
 * Opens the microphone and starts recording. Returns null when getUserMedia or
 * MediaRecorder is unavailable (e.g. permission denied, unsupported browser).
 * Callers MUST always invoke stop() or cancel() so microphone tracks are
 * released and the mic does not stay active.
 */
export async function startVoiceRecording(opts?: {
  onAudioLevel?: (level: number) => void;
}): Promise<VoiceRecordingHandle | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  ) {
    return null;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(MIC_CAPTURE_CONSTRAINTS);
  } catch {
    return null;
  }

  const recorder = createVoiceRecorder(stream);
  if (!recorder) {
    stream.getTracks().forEach((track) => track.stop());
    return null;
  }
  const stopLevelMonitor = opts?.onAudioLevel
    ? attachAudioLevelMonitor(stream, opts.onAudioLevel)
    : () => {};
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  recorder.start();
  let stopped = false;

  return {
    stop: () => {
      if (stopped) return Promise.resolve(null);
      stopped = true;
      stopLevelMonitor();
      return new Promise<Blob | null>((resolve) => {
        recorder.onstop = () => {
          // Always stop every track so the mic light turns off and the
          // microphone is released to other apps.
          stream.getTracks().forEach((track) => track.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          resolve(blob.size > 0 ? blob : null);
        };
        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          stream.getTracks().forEach((track) => track.stop());
          resolve(null);
        }
      });
    },
    cancel: () => {
      stopLevelMonitor();
      stream.getTracks().forEach((track) => track.stop());
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Ignore recorder teardown errors.
        }
      }
    },
  };
}

export type TranscribeResult =
  | { ok: true; text: string; provider?: string }
  | { ok: false; detail: string };

/**
 * Posts an audio blob to /api/transcribe with language=my and optional
 * provider, purpose, FEN, and personal speaking-style hint. Conditions the
 * recording into a clean 16 kHz mono high-pass-filtered, silence-trimmed WAV
 * before upload unless `conditionAudio: false` is passed.
 */
export async function transcribeVoiceAudio(
  blob: Blob,
  opts?: {
    provider?: string;
    purpose?: "coach" | "move";
    fen?: string;
    voiceHint?: string;
    conditionAudio?: boolean;
  },
): Promise<TranscribeResult> {
  const uploadBlob =
    opts?.conditionAudio === false ? blob : await prepareSpeechAudio(blob);

  const formData = new FormData();
  formData.append(
    "file",
    uploadBlob,
    `recording.${recorderExtension(uploadBlob.type)}`,
  );
  formData.append("language", "my");
  if (opts?.provider) formData.append("provider", opts.provider);
  if (opts?.purpose) formData.append("purpose", opts.purpose);
  if (opts?.fen) formData.append("fen", opts.fen);
  if (opts?.voiceHint) formData.append("voiceHint", opts.voiceHint);

  try {
    const response = await fetch("/api/transcribe", {
      method: "POST",
      body: formData,
    });
    const data = (await response.json()) as {
      text?: string;
      provider?: string;
      detail?: string;
    };
    if (response.ok && data.text) {
      return { ok: true, text: data.text, provider: data.provider };
    }
    return { ok: false, detail: data.detail ?? `Transcription failed (${response.status}).` };
  } catch (error) {
    return {
      ok: false,
      detail:
        error instanceof Error
          ? error.message
          : "Transcription service is unavailable.",
    };
  }
}
