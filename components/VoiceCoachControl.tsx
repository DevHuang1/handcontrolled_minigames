"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  startVoiceRecording,
  transcribeVoiceAudio,
  type VoiceRecordingHandle,
} from "@/lib/voiceRecorder";
import {
  applyVoiceCorrections,
  defaultVoiceProfile,
  formatVoiceProfileHint,
  loadVoiceProfile,
  saveVoiceProfile,
  upsertVoiceCorrection,
  type VoiceProfile,
} from "@/lib/voiceProfile";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";

type VoiceCoachControlProps = {
  /** Called with the transcribed (and user-editable) Burmese question. */
  onTranscriptReady: (text: string) => void;
  /** Called to ask the coach with the given question text. */
  onSubmit: (text: string) => void;
  /** True while a coach request is in flight — disables all actions. */
  disabled: boolean;
};

type Phase =
  | "idle"
  | "recording"
  | "transcribing"
  | "hasTranscript"
  | "error";

/**
 * Voice Coach control — a push-to-talk mic that records a Burmese clip,
 * conditions it into clean 16 kHz mono WAV, transcribes it with personal
 * speaking-style context, lets the user teach corrections to their voice
 * profile, and submits the question to handleAskCoach().
 */
export default function VoiceCoachControl({
  onTranscriptReady,
  onSubmit,
  disabled,
}: VoiceCoachControlProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [rawHeard, setRawHeard] = useState("");
  const [taughtFeedback, setTaughtFeedback] = useState(false);
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfile>(defaultVoiceProfile);
  const [sttProvider, setSttProvider] = useState<string | null>(null);
  const [englishPreview, setEnglishPreview] = useState("");
  const [isTranslating, setIsTranslating] = useState(false);
  const [autoSubmit, setAutoSubmit] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);

  const recordingRef = useRef<VoiceRecordingHandle | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setVoiceProfile(loadVoiceProfile());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const stopRecording = useCallback(() => {
    const handle = recordingRef.current;
    recordingRef.current = null;
    return handle?.stop() ?? Promise.resolve(null);
  }, []);

  const releaseRecording = useCallback(() => {
    const handle = recordingRef.current;
    recordingRef.current = null;
    if (handle) handle.cancel();
  }, []);

  // On unmount, guarantee the microphone is released.
  useEffect(() => {
    return () => {
      releaseRecording();
    };
  }, [releaseRecording]);

  const handleStopRecording = useCallback(async () => {
    setPhase("recording");
    const blob = await stopRecording();
    if (!blob) {
      setError("No audio was captured. Try again.");
      setPhase("idle");
      return;
    }

    setPhase("transcribing");
    setError("");
    setEnglishPreview("");
    setTaughtFeedback(false);
    const activeProfile = loadVoiceProfile();
    setVoiceProfile(activeProfile);
    const result = await transcribeVoiceAudio(blob, {
      purpose: "coach",
      voiceHint: formatVoiceProfileHint(activeProfile),
    });
    if (result.ok) {
      const raw = result.text.trim();
      const adapted = applyVoiceCorrections(raw, activeProfile.corrections);
      setRawHeard(raw);
      setTranscript(adapted);
      setSttProvider(result.provider ?? null);
      setPhase("hasTranscript");
      onTranscriptReady(adapted);
      if (autoSubmit && adapted) {
        setIsSubmitting(true);
        try {
          onSubmit(adapted);
        } finally {
          setIsSubmitting(false);
        }
      }
    } else {
      setError(result.detail);
      setSttProvider(null);
      setPhase("idle");
    }
  }, [autoSubmit, onTranscriptReady, onSubmit, stopRecording]);

  const handleMicClick = useCallback(async () => {
    setError("");
    if (phase === "idle" || phase === "hasTranscript") {
      const handle = await startVoiceRecording({ onAudioLevel: setAudioLevel });
      if (!handle) {
        setError("Microphone permission denied or unavailable.");
        return;
      }
      recordingRef.current = handle;
      setTranscript("");
      setRawHeard("");
      setTaughtFeedback(false);
      setEnglishPreview("");
      setSttProvider(null);
      setPhase("recording");
      return;
    }
    if (phase === "recording") {
      await handleStopRecording();
    }
  }, [phase, handleStopRecording]);

  const handleTeachCorrection = useCallback(() => {
    const heard = rawHeard.trim();
    const intended = transcript.trim();
    if (!heard || !intended || heard === intended) return;
    const updated = upsertVoiceCorrection(voiceProfile, heard, intended);
    setVoiceProfile(updated);
    saveVoiceProfile(updated);
    setRawHeard(intended);
    setTaughtFeedback(true);
  }, [rawHeard, transcript, voiceProfile]);

  const handleTranslatePreview = useCallback(async () => {
    const text = transcript.trim();
    if (!text || isTranslating) return;
    setIsTranslating(true);
    setError("");
    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, targetLang: "en", domain: "chess" }),
      });
      const data = (await response.json()) as {
        translatedText?: string;
        detail?: string;
      };
      if (!response.ok || !data.translatedText) {
        throw new Error(data.detail ?? "Translation failed.");
      }
      setEnglishPreview(data.translatedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed.");
    } finally {
      setIsTranslating(false);
    }
  }, [transcript, isTranslating]);

  const handleSubmitClick = useCallback(() => {
    if (!transcript.trim() || disabled || isSubmitting) return;
    onTranscriptReady(transcript.trim());
    setIsSubmitting(true);
    try {
      onSubmit(transcript.trim());
    } finally {
      setIsSubmitting(false);
    }
  }, [transcript, disabled, isSubmitting, onTranscriptReady, onSubmit]);

  const busy = isSubmitting || phase === "transcribing";
  const buttonDisabled = disabled || busy || !transcript.trim();
  const canTeach =
    Boolean(rawHeard.trim()) &&
    Boolean(transcript.trim()) &&
    rawHeard.trim() !== transcript.trim();

  return (
    <Card
      data-voice-coach-control
      className="mb-3 border-teal-500/20 bg-zinc-950/50 light:border-teal-300/70 light:bg-teal-50/40"
    >
      <CardContent className="p-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-bold text-teal-300 light:text-teal-800">
              Burmese Voice Coach
            </p>
            {sttProvider && (
              <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 light:bg-stone-200/80 light:text-stone-600">
                {sttProvider}
              </span>
            )}
          </div>
          <Badge
            variant={
              phase === "recording"
                ? "destructive"
                : phase === "transcribing"
                  ? "warning"
                  : "muted"
            }
            className={`text-[10px] ${phase === "recording" ? "animate-pulse" : ""}`}
          >
            {phase === "recording"
              ? "RECORDING"
              : phase === "transcribing"
                ? "TRANSCRIBING"
                : phase === "hasTranscript"
                  ? "READY"
                  : "IDLE"}
          </Badge>
        </div>

        <p className="mb-2 text-[11px] text-zinc-400 light:text-stone-700">
          Ask the coach naturally in Burmese (e.g. ဒီအခြေအနေမှာ ဘယ်လိုရွှေ့သင့်လဲ).
          Audio is noise-cleaned and tuned to your speaking style.
        </p>

        <div className="mb-2 flex items-center gap-2">
          <Button
            onClick={handleMicClick}
            disabled={phase === "transcribing" || disabled}
            variant={phase === "recording" ? "destructive" : "default"}
            className="flex-1"
          >
            {phase === "recording"
              ? "■ Stop"
              : phase === "transcribing"
                ? "Transcribing..."
                : "🎙️ Tap to ask"}
          </Button>
          <Button
            onClick={handleStopRecording}
            disabled={phase !== "recording"}
            variant="secondary"
            size="icon"
            title="Stop recording"
          >
            ✕
          </Button>
        </div>

        {phase === "recording" && (
          <div
            aria-hidden="true"
            className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200"
          >
            <div
              className="h-full rounded-full bg-teal-400 transition-[width] duration-75"
              style={{ width: `${Math.max(8, Math.round(audioLevel * 100))}%` }}
            />
          </div>
        )}

        <label className="mb-2 flex items-center gap-2 text-[11px] text-zinc-400 light:text-stone-700">
          <Checkbox
            checked={autoSubmit}
            onChange={(event) => setAutoSubmit(event.target.checked)}
          />
          Send automatically after transcription
        </label>

        <Textarea
          value={transcript}
          onChange={(event) => {
            setTranscript(event.target.value);
            setTaughtFeedback(false);
            if (englishPreview) setEnglishPreview("");
          }}
          placeholder="Burmese transcript appears here — edit before asking."
          rows={2}
          aria-label="Voice coach transcript"
          className="mb-2 text-xs"
        />

        {(canTeach || taughtFeedback) && (
          <div className="mb-2 flex items-center justify-between gap-2 text-[10px]">
            {taughtFeedback ? (
              <span className="text-emerald-400 light:text-emerald-700">
                ✓ Saved to your voice profile
              </span>
            ) : (
              <>
                <span className="text-zinc-400 light:text-stone-600">
                  Edited transcript — teach this phrasing?
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  onClick={handleTeachCorrection}
                >
                  Save to my voice
                </Button>
              </>
            )}
          </div>
        )}

        {englishPreview && (
          <div className="mb-2 rounded-md border border-zinc-800/80 bg-zinc-900/70 px-2.5 py-1.5 text-[11px] text-zinc-300 light:border-stone-300/80 light:bg-stone-100/80 light:text-stone-700">
            <span className="font-semibold text-teal-300 light:text-teal-800">
              EN:{" "}
            </span>
            {englishPreview}
          </div>
        )}

        <div className="flex gap-2">
          <Button
            onClick={handleSubmitClick}
            disabled={buttonDisabled}
            className="flex-1"
          >
            {disabled || busy ? "Waiting..." : "Ask Coach"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleTranslatePreview()}
            disabled={!transcript.trim() || isTranslating}
            title="Check English meaning of your Burmese transcript"
          >
            {isTranslating ? "…" : "EN"}
          </Button>
        </div>

        {error && (
          <p className="mt-2 text-[11px] text-rose-300 light:text-rose-700">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
