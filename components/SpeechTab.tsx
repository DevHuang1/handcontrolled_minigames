"use client";

import { Chess, Square, type Move } from "chess.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseChessMove, parseChessMoveAlternatives } from "@/lib/speechParser";
import { censorText } from "@/lib/censor";
import { playMoveSound, playCaptureSound, playCheckSound } from "@/lib/audio";
import { prepareSpeechAudio } from "@/lib/audioPreprocess";
import {
  attachAudioLevelMonitor,
  createVoiceRecorder,
  MIC_CAPTURE_CONSTRAINTS,
  recorderExtension,
  startVoiceRecording,
  type VoiceRecordingHandle,
} from "@/lib/voiceRecorder";
import {
  clearVoiceEnrollment,
  DEFAULT_ENROLLMENT_PHRASE,
  loadVoiceEnrollment,
  saveVoiceEnrollment,
  type VoiceEnrollmentRecord,
} from "@/lib/voiceEnrollment";
import { createWarmMicSession, type WarmMicSession } from "@/lib/warmMic";
import {
  applyVoiceCorrections,
  defaultVoiceProfile,
  formatVoiceProfileHint,
  loadVoiceProfile,
  saveVoiceProfile,
  SPEAKING_STYLE_META,
  upsertVoiceCorrection,
  type SpeakingStyleTag,
  type VoiceProfile,
} from "@/lib/voiceProfile";
import type { MoveConfidence } from "@/lib/transcribeConfig";
import { detectScriptLanguage } from "@/lib/burmese";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";

declare global {
  interface SpeechRecognition extends EventTarget {
    continuous: boolean;
    interimResults: boolean;
    maxAlternatives: number;
    lang: string;
    start(): void;
    stop(): void;
    abort(): void;
    onresult: ((event: SpeechRecognitionEvent) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
    onend: (() => void) | null;
  }

  interface SpeechRecognitionEvent extends Event {
    resultIndex: number;
    results: SpeechRecognitionResultList;
  }

  interface SpeechRecognitionErrorEvent extends Event {
    error: string;
    message: string;
  }

  interface Window {
    SpeechRecognition: new () => SpeechRecognition;
    webkitSpeechRecognition: new () => SpeechRecognition;
  }
}

type LanguageKey = "my" | "en" | "ko" | "ja" | "ar" | "zh";

const LANGUAGES: Array<{
  code: string;
  label: string;
  langKey: LanguageKey;
}> = [
  { code: "my-MM", label: "မြန်မာ", langKey: "my" },
  { code: "en-US", label: "English phonetics", langKey: "en" },
  { code: "ko-KR", label: "한국어", langKey: "ko" },
  { code: "ja-JP", label: "日本語", langKey: "ja" },
  { code: "ar-SA", label: "العربية", langKey: "ar" },
  { code: "zh-CN", label: "中文", langKey: "zh" },
];

type PronouncedCommand = {
  command: string;
  pronunciation: string;
};

const SPEECH_EXAMPLES: Record<LanguageKey, PronouncedCommand[]> = {
  my: [
    { command: "မြင်း f3 ကို", pronunciation: "myin eff three go" },
    { command: "နိုင် e4 ကို", pronunciation: "nai ee four go" },
    {
      command: "ဘုရင် e1 ကနေ e2",
      pronunciation: "ba-yin ee one ga-nay ee two",
    },
    {
      command: "မိဖုရား d5 ဖမ်း",
      pronunciation: "mi-ba-ya dee five phan",
    },
    { command: "O-O", pronunciation: "castle kingside" },
  ],
  en: [
    { command: "myin eff three go", pronunciation: "knight f3" },
    { command: "nai ee four go", pronunciation: "pawn e4" },
    { command: "ba-yin ee one ga-nay ee two", pronunciation: "king e1 to e2" },
    { command: "mi-ba-ya dee five phan", pronunciation: "queen captures d5" },
    { command: "castle kingside", pronunciation: "O-O" },
  ],
  ko: [
    { command: "나이트 f3", pronunciation: "na-ee-teu eff three" },
    { command: "폰 e4", pronunciation: "pon ee four" },
    {
      command: "e2에서 e4로",
      pronunciation: "ee two-eh-seo ee four-ro",
    },
    {
      command: "퀸이 d5를 잡다",
      pronunciation: "kwin-ee dee five-reul jap-da",
    },
    { command: "캐슬링", pronunciation: "kae-seul-ling" },
  ],
  ja: [
    { command: "ナイト f3", pronunciation: "nai-toh eff three" },
    { command: "ポーン e4", pronunciation: "poh-n ee four" },
    {
      command: "e2からe4",
      pronunciation: "ee two ka-ra ee four",
    },
    {
      command: "クイーン d5を取る",
      pronunciation: "koo-ee-n dee five oh toh-roo",
    },
    { command: "キャスリング", pronunciation: "kya-soo-rin-goo" },
  ],
  ar: [
    { command: "حصان f3", pronunciation: "hi-saan eff three" },
    { command: "بيون e4", pronunciation: "bee-yawn ee four" },
    {
      command: "e2 إلى e4",
      pronunciation: "ee two ee-laa ee four",
    },
    {
      command: "ملكة تأخذ d5",
      pronunciation: "ma-li-ka ta-khuth dee five",
    },
    { command: "قلعة", pronunciation: "qal-ah" },
  ],
  zh: [
    { command: "马 f3", pronunciation: "mah eff three" },
    { command: "兵 e4", pronunciation: "bing ee four" },
    { command: "e2 到 e4", pronunciation: "ee two dao ee four" },
    { command: "后吃 d5", pronunciation: "hoh chir dee five" },
    { command: "王车易位", pronunciation: "wahng joo yee way" },
  ],
};

type PiecePronunciation = {
  native: string;
  english: string;
  pronunciation: string;
};

const PIECE_PRONUNCIATIONS: Record<LanguageKey, PiecePronunciation[]> = {
  my: [
    { native: "ဘုရင်", english: "King", pronunciation: "ba-yin" },
    { native: "မိဖုရား", english: "Queen", pronunciation: "mi-ba-ya" },
    { native: "ကျီ", english: "Rook", pronunciation: "kyi" },
    { native: "ဆင်", english: "Bishop", pronunciation: "sin" },
    { native: "မြင်း", english: "Knight", pronunciation: "myin" },
    { native: "နိုင်", english: "Pawn", pronunciation: "nai" },
  ],
  en: [
    { native: "ba-yin", english: "King", pronunciation: "ba-yin" },
    { native: "mi-ba-ya", english: "Queen", pronunciation: "mi-ba-ya" },
    { native: "kyi", english: "Rook", pronunciation: "kyi" },
    { native: "sin", english: "Bishop", pronunciation: "sin" },
    { native: "myin", english: "Knight", pronunciation: "myin" },
    { native: "nai", english: "Pawn", pronunciation: "nai" },
  ],
  ko: [
    { native: "킹", english: "King", pronunciation: "king" },
    { native: "퀸", english: "Queen", pronunciation: "kwin" },
    { native: "룩", english: "Rook", pronunciation: "rook" },
    { native: "비숍", english: "Bishop", pronunciation: "bee-shop" },
    { native: "나이트", english: "Knight", pronunciation: "na-ee-teu" },
    { native: "폰", english: "Pawn", pronunciation: "pon" },
  ],
  ja: [
    { native: "キング", english: "King", pronunciation: "kin-goo" },
    { native: "クイーン", english: "Queen", pronunciation: "koo-ee-n" },
    { native: "ルーク", english: "Rook", pronunciation: "roo-koo" },
    { native: "ビショップ", english: "Bishop", pronunciation: "bee-shop-poo" },
    { native: "ナイト", english: "Knight", pronunciation: "nai-toh" },
    { native: "ポーン", english: "Pawn", pronunciation: "poh-n" },
  ],
  ar: [
    { native: "ملك", english: "King", pronunciation: "ma-lik" },
    { native: "ملكة", english: "Queen", pronunciation: "ma-li-ka" },
    { native: "قلعة", english: "Rook", pronunciation: "qal-ah" },
    { native: "فيل", english: "Bishop", pronunciation: "feel" },
    { native: "حصان", english: "Knight", pronunciation: "hi-saan" },
    { native: "بيون", english: "Pawn", pronunciation: "bee-yawn" },
  ],
  zh: [
    { native: "王", english: "King", pronunciation: "wahng" },
    { native: "后", english: "Queen", pronunciation: "hoh" },
    { native: "車", english: "Rook", pronunciation: "joo" },
    { native: "象", english: "Bishop", pronunciation: "shyahng" },
    { native: "马", english: "Knight", pronunciation: "mah" },
    { native: "兵", english: "Pawn", pronunciation: "bing" },
  ],
};

const MOVE_PATTERNS: Record<LanguageKey, [string, string]> = {
  my: ["<piece name> <file><rank> ကို", "<piece name> <from> ကနေ <to>"],
  en: ["<piece pronunciation> <file><rank>", "<piece> <from> to <to>"],
  ko: ["<기물> <file><rank>", "<기물> <from>에서 <to>로"],
  ja: ["<駒名> <file><rank>", "<駒名> <from>から<to>"],
  ar: ["<piece> <file><rank>", "<piece> <from> إلى <to>"],
  zh: ["<棋子> <file><rank>", "<棋子> <from> 到 <to>"],
};

const PIECE_LABELS: Record<LanguageKey, string> = {
  my: "Pieces (မြန်မာ):",
  en: "Pieces (English phonetics):",
  ko: "Pieces (기물):",
  ja: "Pieces (駒):",
  ar: "Pieces (قطع):",
  zh: "Pieces (棋子):",
};

type SpeechMode = "auto" | "elevenlabs" | "gemini" | "groq" | "assemblyai" | "browser";

const SPEECH_MODE_LABELS: Record<SpeechMode, string> = {
  auto: "Auto",
  elevenlabs: "ElevenLabs",
  gemini: "Gemini",
  groq: "Groq",
  assemblyai: "Assembly",
  browser: "Browser",
};

const SPEECH_LANGUAGE_STORAGE_KEY = "sentio-speech-language-v1";
const SPEECH_SESSION_STORAGE_KEY = "sentio-speech-session-v1";

const BROWSER_SPEECH_LANGS = new Set([
  "af", "id", "ms", "ca", "cs", "de", "en", "es", "eu", "fil", "fr", "gl",
  "hr", "zu", "is", "it", "jv", "lv", "lt", "hu", "nl", "nb", "pl", "pt",
  "ro", "sk", "sl", "fi", "sv", "vi", "tr", "el", "bg", "ru", "sr", "uk",
  "he", "ar", "fa", "hi", "th", "cmn", "yue", "ja", "ko",
]);

const SPEAKING_STYLE_TAGS: SpeakingStyleTag[] = [
  "colloquial-burmese",
  "bamarlish",
  "fast-casual",
  "soft-voice",
];

type SpeechTabProps = {
  chessRef: React.MutableRefObject<Chess>;
  gameOutcome: string;
  isBotThinking: boolean;
  onMoveExecuted: () => void;
  setStatusMessage: (msg: string) => void;
};

export default function SpeechTab({
  chessRef,
  gameOutcome,
  isBotThinking,
  onMoveExecuted,
  setStatusMessage,
}: SpeechTabProps) {
  const [mode, setMode] = useState<SpeechMode>("auto");
  const [isListening, setIsListening] = useState(false);
  const [language, setLanguage] = useState("my-MM");
  const [languageReady, setLanguageReady] = useState(false);
  const [speechSessionReady, setSpeechSessionReady] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [parsedPreview, setParsedPreview] = useState<string | null>(null);
  const [moveConfidence, setMoveConfidence] = useState<MoveConfidence | null>(null);
  const [moveAlternatives, setMoveAlternatives] = useState<string[]>([]);
  const [awaitingMoveConfirm, setAwaitingMoveConfirm] = useState(false);
  const [lastProvider, setLastProvider] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState("");
  const [attempts, setAttempts] = useState<string[]>([]);
  const [autoExecute, setAutoExecute] = useState(true);
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [autoStopOnPause, setAutoStopOnPause] = useState(false);
  const [holdToTalk, setHoldToTalk] = useState(false);
  const [warmMicReady, setWarmMicReady] = useState(false);

  const [voiceProfile, setVoiceProfile] = useState<VoiceProfile>(defaultVoiceProfile);
  const [enrollment, setEnrollment] = useState<VoiceEnrollmentRecord | null>(null);
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [showVoiceTuning, setShowVoiceTuning] = useState(false);
  const [heardInput, setHeardInput] = useState("");
  const [intendedInput, setIntendedInput] = useState("");

  const [transcriptTranslation, setTranscriptTranslation] = useState("");
  const [isTranslatingTranscript, setIsTranslatingTranscript] = useState(false);

  const [showTranslator, setShowTranslator] = useState(false);
  const [translatorInput, setTranslatorInput] = useState("");
  const [translatorTarget, setTranslatorTarget] = useState<"my" | "en">("my");
  const [translatorOutput, setTranslatorOutput] = useState("");
  const [isTranslatingBox, setIsTranslatingBox] = useState(false);
  const [isSpeakingTranslation, setIsSpeakingTranslation] = useState(false);

  const [error, setError] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [rawTranscript, setRawTranscript] = useState("");
  const [showSpeechHelp, setShowSpeechHelp] = useState(false);

  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const isListeningRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const stopLevelMonitorRef = useRef<(() => void) | null>(null);
  const warmMicRef = useRef<WarmMicSession | null>(null);
  const enrollmentRecRef = useRef<VoiceRecordingHandle | null>(null);
  const cancelRecordingRef = useRef(false);
  const unmountedRef = useRef(false);
  const audioChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const heardSpeechRef = useRef(false);
  const silenceSinceRef = useRef<number | null>(null);

  const langEntry = LANGUAGES.find((l) => l.code === language) ?? LANGUAGES[0];
  const browserSupported = BROWSER_SPEECH_LANGS.has(language.split("-")[0]);
  const getLangKey = useCallback(() => langEntry.langKey, [langEntry]);
  const availableModes: SpeechMode[] =
    langEntry.langKey === "en"
      ? ["auto", "browser", "gemini", "groq", "elevenlabs", "assemblyai"]
      : ["auto", "elevenlabs", "gemini", "groq", "assemblyai", "browser"];

  // Restore saved language, personal voice profile, and voice enrollment on mount.
  useEffect(() => {
    let active = true;
    const frame = window.requestAnimationFrame(() => {
      let next = "my-MM";
      try {
        const stored = window.localStorage.getItem(SPEECH_LANGUAGE_STORAGE_KEY);
        if (stored && LANGUAGES.some((entry) => entry.code === stored)) {
          next = stored;
        } else if (window.navigator.language.toLowerCase().startsWith("en")) {
          next = "en-US";
        }
      } catch {
        // Storage unavailable — keep the Burmese default.
      }
      setLanguage(next);
      setVoiceProfile(loadVoiceProfile());
      setLanguageReady(true);
    });
    void loadVoiceEnrollment().then((record) => {
      if (active) setEnrollment(record);
    });
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    if (!languageReady) return;
    try {
      window.localStorage.setItem(SPEECH_LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Preferences are optional.
    }
  }, [language, languageReady]);

  // Keep the latest voice result across a refresh. sessionStorage is deliberate:
  // it survives reloads but disappears when the tab is closed.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.sessionStorage.getItem(SPEECH_SESSION_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as {
            transcript?: string;
            parsedPreview?: string | null;
            lastProvider?: string | null;
            lastMove?: string;
          };
          if (typeof saved.transcript === "string") {
            setTranscript(saved.transcript);
          }
          if (
            typeof saved.parsedPreview === "string" ||
            saved.parsedPreview === null
          ) {
            setParsedPreview(saved.parsedPreview ?? null);
          }
          if (
            typeof saved.lastProvider === "string" ||
            saved.lastProvider === null
          ) {
            setLastProvider(saved.lastProvider ?? null);
          }
          if (typeof saved.lastMove === "string") {
            setLastMove(saved.lastMove);
          }
        }
      } catch {
        // Corrupt or unavailable session storage is non-fatal.
      }
      setSpeechSessionReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!speechSessionReady) return;
    try {
      window.sessionStorage.setItem(
        SPEECH_SESSION_STORAGE_KEY,
        JSON.stringify({ transcript, parsedPreview, lastProvider, lastMove }),
      );
    } catch {
      // Session persistence is optional.
    }
  }, [
    speechSessionReady,
    transcript,
    parsedPreview,
    lastProvider,
    lastMove,
  ]);

  // Arm/disarm the warm mic with 350ms pre-roll when Hold-to-talk is toggled.
  useEffect(() => {
    if (!holdToTalk || mode === "browser") {
      warmMicRef.current?.dispose();
      warmMicRef.current = null;
      const frame = window.requestAnimationFrame(() => setWarmMicReady(false));
      return () => window.cancelAnimationFrame(frame);
    }
    let cancelled = false;
    void createWarmMicSession({
      preRollMs: 350,
      onAudioLevel: setAudioLevel,
    }).then((session) => {
      if (cancelled) {
        session?.dispose();
        return;
      }
      if (!session) {
        setError("Could not arm warm mic — check microphone permission.");
        setHoldToTalk(false);
        return;
      }
      warmMicRef.current = session;
      setWarmMicReady(true);
    });
    return () => {
      cancelled = true;
      warmMicRef.current?.dispose();
      warmMicRef.current = null;
      setWarmMicReady(false);
    };
  }, [holdToTalk, mode]);

  const updateVoiceProfile = useCallback((next: VoiceProfile) => {
    setVoiceProfile(next);
    saveVoiceProfile(next);
  }, []);

  const toggleStyleTag = useCallback(
    (tag: SpeakingStyleTag) => {
      const exists = voiceProfile.styles.includes(tag);
      const nextStyles = exists
        ? voiceProfile.styles.filter((s) => s !== tag)
        : [...voiceProfile.styles, tag];
      updateVoiceProfile({ ...voiceProfile, styles: nextStyles });
    },
    [voiceProfile, updateVoiceProfile],
  );

  const handleAddCorrection = useCallback(() => {
    if (!heardInput.trim() || !intendedInput.trim()) return;
    const updated = upsertVoiceCorrection(voiceProfile, heardInput, intendedInput);
    updateVoiceProfile(updated);
    setHeardInput("");
    setIntendedInput("");
  }, [heardInput, intendedInput, voiceProfile, updateVoiceProfile]);

  const handleRemoveCorrection = useCallback(
    (heard: string) => {
      updateVoiceProfile({
        ...voiceProfile,
        corrections: voiceProfile.corrections.filter((c) => c.heard !== heard),
      });
    },
    [voiceProfile, updateVoiceProfile],
  );

  const handleToggleEnrollment = useCallback(async () => {
    if (isEnrolling) {
      const handle = enrollmentRecRef.current;
      enrollmentRecRef.current = null;
      setIsEnrolling(false);
      const raw = await handle?.stop();
      if (!raw || raw.size < 1000) {
        setError("Voice sample was too short — speak the phrase for ~4-6 seconds.");
        return;
      }
      const wav = await prepareSpeechAudio(raw);
      const ok = await saveVoiceEnrollment(wav, DEFAULT_ENROLLMENT_PHRASE);
      if (ok) {
        setEnrollment({
          blob: wav,
          phrase: DEFAULT_ENROLLMENT_PHRASE,
          savedAt: Date.now(),
        });
        setError("");
      } else {
        setError("Could not save voice sample in browser storage.");
      }
      return;
    }

    setError("");
    const handle = await startVoiceRecording({ onAudioLevel: setAudioLevel });
    if (!handle) {
      setError("Microphone access denied.");
      return;
    }
    enrollmentRecRef.current = handle;
    setIsEnrolling(true);
  }, [isEnrolling]);

  const handleClearEnrollment = useCallback(async () => {
    await clearVoiceEnrollment();
    setEnrollment(null);
  }, []);

  const handleLanguageChange = useCallback((nextCode: string) => {
    const nextEntry =
      LANGUAGES.find((entry) => entry.code === nextCode) ?? LANGUAGES[0];
    setLanguage(nextEntry.code);
    setParsedPreview(null);
    setMoveConfidence(null);
    setMoveAlternatives([]);
    setAwaitingMoveConfirm(false);
    setAttempts([]);
    setError("");
    setMode((current) => {
      if (
        current === "browser" &&
        !BROWSER_SPEECH_LANGS.has(nextEntry.code.split("-")[0])
      ) {
        return "auto";
      }
      return current;
    });
  }, []);

  const translateTranscriptText = useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsTranslatingTranscript(true);
    try {
      const targetLang = detectScriptLanguage(trimmed) === "my" ? "en" : "my";
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, targetLang, domain: "chess" }),
      });
      const data = (await response.json()) as {
        translatedText?: string;
        detail?: string;
      };
      if (response.ok && data.translatedText) {
        setTranscriptTranslation(data.translatedText);
      } else if (data.detail) {
        setError(data.detail);
      }
    } catch {
      // Non-fatal — keep the raw transcript visible.
    } finally {
      setIsTranslatingTranscript(false);
    }
  }, []);

  const handleQuickTranslate = useCallback(async () => {
    const trimmed = translatorInput.trim();
    if (!trimmed || isTranslatingBox) return;
    setIsTranslatingBox(true);
    setError("");
    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          targetLang: translatorTarget,
          domain: "chess",
        }),
      });
      const data = (await response.json()) as {
        translatedText?: string;
        detail?: string;
      };
      if (!response.ok || !data.translatedText) {
        throw new Error(data.detail ?? "Translation failed.");
      }
      setTranslatorOutput(data.translatedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed.");
    } finally {
      setIsTranslatingBox(false);
    }
  }, [translatorInput, translatorTarget, isTranslatingBox]);

  const handleSpeakBurmese = useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isSpeakingTranslation) return;
    setIsSpeakingTranslation(true);
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, language: "my-MM" }),
      });
      if (!response.ok) throw new Error("TTS unavailable");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      const audio = new Audio(url);
      ttsAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setIsSpeakingTranslation(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setIsSpeakingTranslation(false);
      };
      await audio.play();
    } catch {
      setIsSpeakingTranslation(false);
    }
  }, [isSpeakingTranslation]);

  const tryMove = useCallback(
    (text: string, directMove?: string | null) => {
      const langKey = getLangKey();
      const parsed = directMove || parseChessMove(text, langKey, chessRef.current);
      if (!parsed) {
        setParsedPreview(null);
        setError(`Couldn't understand a move in: "${text.trim()}"`);
        setStatusMessage(`Couldn't understand a move in: "${text.trim()}"`);
        return;
      }
      setParsedPreview(parsed);
      setAwaitingMoveConfirm(false);

      const chess = chessRef.current;
      if (chess.turn() !== "w" || gameOutcome !== "active" || isBotThinking) {
        const reason = isBotThinking
          ? "Engine is thinking — wait for your turn."
          : gameOutcome !== "active"
            ? "Game is over — reset to play again."
            : "It's not your turn yet.";
        setError(reason);
        setStatusMessage(reason);
        return;
      }

      const playMove = (move: Move) => {
        if (move.captured) playCaptureSound();
        else if (chess.inCheck()) playCheckSound();
        else playMoveSound();
        setLastMove(`${parsed} (${move.san})`);
        setStatusMessage(`Voice move: ${move.san}`);
        setError("");
        onMoveExecuted();
      };

      try {
        const uciMatch = parsed.match(/^([a-h][1-8])([a-h][1-8])$/);
        if (uciMatch) {
          const from = uciMatch[1] as Square;
          const to = uciMatch[2] as Square;
          const move = chess.move({ from, to, promotion: "q" });
          if (move) {
            playMove(move);
            return;
          }
        }

        const move = chess.move(parsed);
        if (move) {
          playMove(move);
        } else {
          const msg = `"${parsed}" is not a legal move right now.`;
          setError(msg);
          setStatusMessage(msg);
        }
      } catch {
        const msg = `"${parsed}" is not a legal move right now.`;
        setError(msg);
        setStatusMessage(msg);
      }
    },
    [chessRef, gameOutcome, isBotThinking, onMoveExecuted, setStatusMessage, getLangKey],
  );

  const submitAudioForTranscription = useCallback(
    async (audioBlob: Blob, alreadyConditioned = false) => {
      setIsTranscribing(true);
      try {
        const conditionedBlob = alreadyConditioned
          ? audioBlob
          : await prepareSpeechAudio(audioBlob);
        const activeProfile = loadVoiceProfile();
        setVoiceProfile(activeProfile);
        const voiceHint = formatVoiceProfileHint(activeProfile);

        const formData = new FormData();
        formData.append(
          "file",
          conditionedBlob,
          `recording.${recorderExtension(conditionedBlob.type)}`,
        );
        const langCode = language.split("-")[0];
        formData.append("language", langCode);
        formData.append("purpose", "move");
        formData.append("fen", chessRef.current.fen());
        if (voiceHint) formData.append("voiceHint", voiceHint);
        if (enrollment?.blob) {
          formData.append(
            "referenceAudio",
            enrollment.blob,
            `enrollment.${recorderExtension(enrollment.blob.type)}`,
          );
          formData.append("referencePhrase", enrollment.phrase);
        }
        if (mode !== "auto") {
          formData.append("provider", mode);
        }

        const response = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
        });
        if (unmountedRef.current) return;
        const data = (await response.json()) as {
          text?: string;
          move?: string;
          confidence?: MoveConfidence;
          alternatives?: string[];
          provider?: string;
          detail?: string;
          attempts?: string[];
        };
        if (data.text || data.move) {
          const adapted = applyVoiceCorrections(
            data.text ?? data.move ?? "",
            activeProfile.corrections,
          );
          const censored = censorText(adapted);
          const resolvedMove =
            data.move ??
            parseChessMove(adapted, getLangKey(), chessRef.current);
          const confidence: MoveConfidence =
            data.confidence ?? (resolvedMove ? "high" : "low");
          const alternatives = (data.alternatives ?? []).filter(
            (m) => m !== resolvedMove,
          );

          setRawTranscript(adapted);
          setTranscript(censored);
          setLastProvider(data.provider ?? (mode === "auto" ? "auto" : mode));
          setParsedPreview(resolvedMove);
          setMoveConfidence(confidence);
          setMoveAlternatives(alternatives);
          setAttempts([]);
          setError("");

          // Confidence gating: if confidence is medium/low AND there are
          // competing legal moves (e.g. f3 vs Nf3), let the user 1-tap the
          // right chip instead of blindly playing the wrong pawn!
          const shouldGate =
            Boolean(resolvedMove) &&
            confidence !== "high" &&
            alternatives.length > 0;
          setAwaitingMoveConfirm(shouldGate);

          if (autoExecute && resolvedMove && !shouldGate) {
            tryMove(adapted, resolvedMove);
          } else if (autoExecute && !resolvedMove) {
            tryMove(adapted);
          }
          if (autoTranslate && censored) void translateTranscriptText(censored);
        } else if (data.detail) {
          setError(data.detail);
          setAttempts(data.attempts ?? []);
          setParsedPreview(null);
          setMoveConfidence(null);
          setMoveAlternatives([]);
          setAwaitingMoveConfirm(false);
        }
      } catch (err) {
        if (!unmountedRef.current) {
          setError(err instanceof Error ? err.message : "Transcription failed");
        }
      } finally {
        if (!unmountedRef.current) {
          setIsTranscribing(false);
          setIsRecording(false);
        }
      }
    },
    [
      language,
      chessRef,
      enrollment,
      mode,
      getLangKey,
      autoExecute,
      autoTranslate,
      tryMove,
      translateTranscriptText,
    ],
  );

  const beginWarmCapture = useCallback(() => {
    if (!warmMicRef.current || isTranscribing || isRecording) return;
    setError("");
    setParsedPreview(null);
    setMoveConfidence(null);
    setMoveAlternatives([]);
    setAwaitingMoveConfirm(false);
    setAttempts([]);
    warmMicRef.current.beginCapture();
    setIsRecording(true);
  }, [isTranscribing, isRecording]);

  const endWarmCapture = useCallback(() => {
    if (!warmMicRef.current || !isRecording) return;
    setIsRecording(false);
    const wavBlob = warmMicRef.current.endCapture();
    if (!wavBlob) {
      setError("Hold a little longer while speaking.");
      return;
    }
    void submitAudioForTranscription(wavBlob, true);
  }, [isRecording, submitAudioForTranscription]);

  // Global Space-bar Hold-to-Talk shortcut when Hold-to-Talk is armed.
  useEffect(() => {
    if (!holdToTalk || !warmMicReady || mode === "browser") return;
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || isEditable(event.target)) {
        return;
      }
      event.preventDefault();
      beginWarmCapture();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space" || isEditable(event.target)) return;
      event.preventDefault();
      endWarmCapture();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [holdToTalk, warmMicReady, mode, beginWarmCapture, endWarmCapture]);

  const startBrowserListening = useCallback(() => {
    const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      setError("Browser speech recognition not supported. Try Chrome or use Auto mode.");
      return;
    }
    if (!BROWSER_SPEECH_LANGS.has(language.split("-")[0])) {
      setError(`${langEntry.label} isn't supported by Chrome's built-in speech. Switch to Auto mode.`);
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let finalDisplay = "";
      let interimDisplay = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          const activeProfile = loadVoiceProfile();
          const alternatives = Array.from(
            { length: result.length },
            (_, altIdx) =>
              applyVoiceCorrections(
                result[altIdx]?.transcript ?? "",
                activeProfile.corrections,
              ),
          ).filter(Boolean);
          const bestAlt = parseChessMoveAlternatives(
            alternatives,
            getLangKey(),
            chessRef.current,
          );
          const rawFinal = bestAlt?.transcript ?? alternatives[0] ?? result[0].transcript;
          finalDisplay += censorText(rawFinal);
          setRawTranscript(rawFinal);
          setParsedPreview(
            bestAlt?.move ??
              parseChessMove(rawFinal, getLangKey(), chessRef.current),
          );
          setMoveConfidence(bestAlt?.isLegal ? "high" : "low");
          setMoveAlternatives([]);
          setAwaitingMoveConfirm(false);
          setAttempts([]);
          if (autoExecute) tryMove(rawFinal);
          if (autoTranslate && rawFinal.trim()) {
            void translateTranscriptText(rawFinal);
          }
        } else {
          interimDisplay += censorText(result[0].transcript);
          const interimPreview = parseChessMove(
            result[0].transcript,
            getLangKey(),
            chessRef.current,
          );
          if (interimPreview) setParsedPreview(interimPreview);
        }
      }
      const display = finalDisplay + interimDisplay;
      setTranscript(display);
      setLastProvider("browser");
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error === "no-speech" || event.error === "aborted") {
        return;
      }
      isListeningRef.current = false;
      setError(`Recognition error: ${event.error}`);
      setIsListening(false);
    };

    recognition.onend = () => {
      if (isListeningRef.current && !unmountedRef.current) {
        try {
          recognition.start();
        } catch {
          isListeningRef.current = false;
          setIsListening(false);
        }
      }
    };

    recognitionRef.current = recognition;
    isListeningRef.current = true;
    recognition.start();
    setIsListening(true);
    setError("");
    setParsedPreview(null);
    setMoveConfidence(null);
    setMoveAlternatives([]);
    setAwaitingMoveConfirm(false);
    setAttempts([]);
  }, [language, autoExecute, autoTranslate, translateTranscriptText, tryMove, langEntry, getLangKey, chessRef]);

  const stopBrowserListening = useCallback(() => {
    isListeningRef.current = false;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setIsListening(false);
  }, []);

  const stopRecordingResources = useCallback(() => {
    stopLevelMonitorRef.current?.();
    stopLevelMonitorRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    heardSpeechRef.current = false;
    silenceSinceRef.current = null;
  }, []);

  const stopCloudRecording = useCallback(() => {
    setIsRecording(false);
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      stopRecordingResources();
    }
  }, [stopRecordingResources]);

  const startCloudRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        MIC_CAPTURE_CONSTRAINTS,
      );
      const recorder = createVoiceRecorder(stream);
      if (!recorder) {
        stream.getTracks().forEach((t) => t.stop());
        setError("Recording is not supported in this browser.");
        return;
      }
      cancelRecordingRef.current = false;
      heardSpeechRef.current = false;
      silenceSinceRef.current = null;
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      stopLevelMonitorRef.current = attachAudioLevelMonitor(stream, (level) => {
        setAudioLevel(level);
        if (!autoStopOnPause) return;
        if (level >= 0.14) {
          heardSpeechRef.current = true;
          silenceSinceRef.current = null;
        } else if (heardSpeechRef.current && level < 0.06) {
          const now = Date.now();
          if (silenceSinceRef.current === null) {
            silenceSinceRef.current = now;
          } else if (now - silenceSinceRef.current >= 1100) {
            heardSpeechRef.current = false;
            silenceSinceRef.current = null;
            stopCloudRecording();
          }
        }
      });

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stopRecordingResources();
        if (cancelRecordingRef.current || unmountedRef.current) {
          return;
        }
        const rawBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (rawBlob.size < 1000) {
          setIsRecording(false);
          setError("Recording was too short — hold the mic and speak.");
          return;
        }
        await submitAudioForTranscription(rawBlob, false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setError("");
      setParsedPreview(null);
      setMoveConfidence(null);
      setMoveAlternatives([]);
      setAwaitingMoveConfirm(false);
      setAttempts([]);
    } catch {
      setError("Microphone access denied.");
    }
  }, [
    autoStopOnPause,
    stopRecordingResources,
    stopCloudRecording,
    submitAudioForTranscription,
  ]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      cancelRecordingRef.current = true;
      isListeningRef.current = false;
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      enrollmentRecRef.current?.cancel();
      enrollmentRecRef.current = null;
      warmMicRef.current?.dispose();
      warmMicRef.current = null;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Ignore recorder teardown errors.
        }
      }
      stopRecordingResources();
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
    };
  }, [stopRecordingResources]);

  const candidateChips = [
    ...(parsedPreview ? [parsedPreview] : []),
    ...moveAlternatives,
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-lg font-medium text-zinc-300 light:text-stone-800">
          Speech Control
        </p>
        <div className="flex items-center gap-1.5">
          {warmMicReady && !isRecording && (
            <Badge variant="info" className="text-[10px]">
              MIC WARM
            </Badge>
          )}
          <Badge
            variant={
              isListening || isRecording
                ? "success"
                : isTranscribing
                  ? "warning"
                  : "muted"
            }
          >
            {isListening || isRecording
              ? "LISTENING"
              : isTranscribing
                ? "TRANSCRIBING"
                : "IDLE"}
          </Badge>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-1 light:border-stone-300/80 light:bg-stone-100/90">
        <Button
          variant={langEntry.langKey === "my" ? "accent" : "ghost"}
          size="sm"
          onClick={() => handleLanguageChange("my-MM")}
          title="Speak Burmese script commands"
        >
          မြန်မာ · Burmese
        </Button>
        <Button
          variant={langEntry.langKey === "en" ? "accent" : "ghost"}
          size="sm"
          onClick={() => handleLanguageChange("en-US")}
          title="Speak the English pronunciations shown in the examples"
        >
          English phonetics
        </Button>
      </div>

      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {availableModes.map((m) => (
          <Button
            key={m}
            variant={mode === m ? "accent" : "outline"}
            size="sm"
            className="min-w-0 text-xs"
            disabled={m === "browser" && !browserSupported}
            title={
              m === "auto"
                ? langEntry.langKey === "en"
                  ? "Chess-prompted chain: Groq Whisper → Gemini native audio → ElevenLabs → AssemblyAI → Local"
                  : "Parallel Gemini + ElevenLabs voting with live legal moves & your enrolled voice"
                : m === "browser" && !browserSupported
                  ? `${langEntry.label} isn't supported by Chrome's built-in speech — use Auto mode.`
                  : undefined
            }
            onClick={() => setMode(m)}
          >
            {SPEECH_MODE_LABELS[m]}
          </Button>
        ))}
      </div>

      {langEntry.langKey === "en" ? (
        <div className="mb-3 rounded border border-teal-500/20 bg-teal-950/20 px-2.5 py-1.5 text-[11px] text-teal-200/90 light:border-teal-300/80 light:bg-teal-50/80 light:text-teal-800">
          Speak English-style Burmese pronunciations. Audio is noise-cleaned and
          matched against legal moves on the board.
        </div>
      ) : !browserSupported ? (
        <div className="mb-3 rounded border border-amber-500/20 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-300/90 light:border-amber-300/80 light:bg-amber-50/80 light:text-amber-800">
          Auto runs Gemini + ElevenLabs in parallel on clean 16 kHz WAV with live
          board moves{enrollment ? " + your enrolled voice sample" : ""}.
        </div>
      ) : null}

      <div className="mb-3 flex items-center gap-1.5">
        <Select value={language} onValueChange={handleLanguageChange}>
          <SelectTrigger className="flex-1 h-8 text-sm" aria-label="Speech language" />
          <SelectContent>
            {LANGUAGES.map((l) => (
              <SelectItem key={l.code} value={l.code}>
                {l.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant={showVoiceTuning ? "accent" : "outline"}
          size="sm"
          className="h-8 shrink-0 px-2 text-xs"
          title="Enroll your voice & tune speaking style"
          onClick={() => setShowVoiceTuning((prev) => !prev)}
        >
          🎛️ Tune{enrollment ? " ✓" : ""}
        </Button>
        <Button
          variant={showTranslator ? "accent" : "outline"}
          size="sm"
          className="h-8 shrink-0 px-2 text-xs"
          title="Open Burmese <-> English translator"
          onClick={() => setShowTranslator((prev) => !prev)}
        >
          🌐
        </Button>
        <Button
          variant={showSpeechHelp ? "accent" : "outline"}
          size="icon"
          className="h-8 w-8 shrink-0"
          title="What to say"
          onClick={() => setShowSpeechHelp((prev) => !prev)}
        >
          ?
        </Button>
      </div>

      {showVoiceTuning && (
        <Card className="mb-3 border-amber-500/25 bg-zinc-950/60 light:border-amber-300/70 light:bg-amber-50/40">
          <CardContent className="p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-amber-300 light:text-amber-800">
                Voice Enrollment &amp; Style
              </p>
              <span className="text-[10px] text-zinc-500 light:text-stone-600">
                Saved on device
              </span>
            </div>

            <div className="rounded-md border border-zinc-800/80 bg-zinc-900/60 p-2 space-y-1.5 light:border-stone-300/80 light:bg-stone-100/70">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-medium text-zinc-300 light:text-stone-800">
                  5s Voice Sample (lets Gemini hear your accent)
                </p>
                {enrollment && (
                  <Badge variant="success" className="px-1.5 py-0 text-[9px]">
                    Enrolled
                  </Badge>
                )}
              </div>
              <p className="font-mono text-[10px] leading-relaxed text-amber-200/90 light:text-amber-900">
                Say: &ldquo;{DEFAULT_ENROLLMENT_PHRASE}&rdquo;
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant={isEnrolling ? "destructive" : "outline"}
                  className="h-7 flex-1 text-[10px]"
                  onClick={() => void handleToggleEnrollment()}
                >
                  {isEnrolling
                    ? "■ Stop & Save Sample"
                    : enrollment
                      ? "🎙️ Re-record 5s Sample"
                      : "🎙️ Record 5s Sample"}
                </Button>
                {enrollment && !isEnrolling && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[10px] text-zinc-400 hover:text-rose-400"
                    onClick={() => void handleClearEnrollment()}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SPEAKING_STYLE_TAGS.map((tag) => {
                const active = voiceProfile.styles.includes(tag);
                return (
                  <Button
                    key={tag}
                    variant={active ? "accent" : "outline"}
                    size="sm"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => toggleStyleTag(tag)}
                  >
                    {SPEAKING_STYLE_META[tag].label}
                  </Button>
                );
              })}
            </div>

            <Input
              value={voiceProfile.customNote}
              onChange={(e) =>
                updateVoiceProfile({
                  ...voiceProfile,
                  customNote: e.target.value,
                })
              }
              placeholder="Optional note (e.g. Yangon accent, fast talker, mix English)"
              className="h-7 text-[11px]"
            />

            <div className="space-y-1.5 border-t border-zinc-800/80 pt-2 light:border-stone-300/80">
              <p className="text-[10px] font-medium text-zinc-400 light:text-stone-700">
                Teach misheard words (applied automatically):
              </p>
              <div className="flex items-center gap-1.5">
                <Input
                  value={heardInput}
                  onChange={(e) => setHeardInput(e.target.value)}
                  placeholder="Heard (e.g. mean)"
                  className="h-7 flex-1 text-[11px]"
                />
                <span className="text-[10px] text-zinc-500">→</span>
                <Input
                  value={intendedInput}
                  onChange={(e) => setIntendedInput(e.target.value)}
                  placeholder="Meant (e.g. မြင်း)"
                  className="h-7 flex-1 text-[11px]"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddCorrection();
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[10px]"
                  disabled={!heardInput.trim() || !intendedInput.trim()}
                  onClick={handleAddCorrection}
                >
                  Add
                </Button>
              </div>
              {voiceProfile.corrections.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {voiceProfile.corrections.map((c) => (
                    <span
                      key={c.heard}
                      className="inline-flex items-center gap-1 rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] text-zinc-300 light:bg-stone-200/80 light:text-stone-800"
                    >
                      <span>
                        {c.heard} → {c.intended}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCorrection(c.heard)}
                        className="text-zinc-500 hover:text-rose-400"
                        aria-label={`Remove correction ${c.heard}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {showTranslator && (
        <Card className="mb-3 border-teal-500/25 bg-zinc-950/60 light:border-teal-300/70 light:bg-teal-50/40">
          <CardContent className="p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-teal-300 light:text-teal-800">
                Burmese Translator
              </p>
              <Button
                variant="outline"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => {
                  setTranslatorTarget((prev) => (prev === "my" ? "en" : "my"));
                  if (translatorOutput) {
                    setTranslatorInput(translatorOutput);
                    setTranslatorOutput("");
                  }
                }}
              >
                {translatorTarget === "my" ? "EN → မြန်မာ ⇄" : "မြန်မာ → EN ⇄"}
              </Button>
            </div>
            <Textarea
              value={translatorInput}
              onChange={(e) => setTranslatorInput(e.target.value)}
              placeholder={
                translatorTarget === "my"
                  ? "Type English chess text or phrase to translate to Burmese..."
                  : "Type or paste Burmese text to translate to English..."
              }
              rows={2}
              className="text-xs"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                className="flex-1"
                disabled={!translatorInput.trim() || isTranslatingBox}
                onClick={() => void handleQuickTranslate()}
              >
                {isTranslatingBox
                  ? "Translating..."
                  : translatorTarget === "my"
                    ? "Translate to မြန်မာ"
                    : "Translate to English"}
              </Button>
              {translatorOutput && translatorTarget === "my" && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSpeakingTranslation}
                  onClick={() => void handleSpeakBurmese(translatorOutput)}
                  title="Listen to Burmese pronunciation"
                >
                  {isSpeakingTranslation ? "⏳" : "🔊"}
                </Button>
              )}
            </div>
            {translatorOutput && (
              <div className="rounded-md border border-zinc-800/80 bg-zinc-900/80 p-2 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap light:border-stone-300/80 light:bg-white light:text-stone-900">
                {translatorOutput}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {showSpeechHelp && (
        <div className="mb-3 rounded border border-amber-500/20 bg-amber-950/20 p-3 text-xs light:border-amber-300/80 light:bg-amber-50/80">
          <p className="mb-1.5 font-bold text-amber-300 light:text-amber-800">
            Voice Commands — {langEntry.label}
          </p>

          <p className="mb-1 text-[11px] font-semibold text-zinc-300 light:text-stone-800">
            How to say a move:
          </p>
          <ul className="mb-2 space-y-0.5 text-zinc-300 light:text-stone-800">
            {MOVE_PATTERNS[langEntry.langKey].map((pattern) => (
              <li key={pattern} className="font-mono">• {pattern}</li>
            ))}
            <li className="font-mono">• UCI: e2e4, g1f3</li>
          </ul>

          <p className="mb-1 text-[11px] font-semibold text-zinc-300 light:text-stone-800">
            Example commands:
          </p>
          <ul className="mb-2 space-y-1.5 text-zinc-300 light:text-stone-800">
            {SPEECH_EXAMPLES[langEntry.langKey].map((example) => (
              <li key={example.command} className="font-mono">
                <span>• {example.command}</span>
                <span className="block pl-3 text-[10px] italic text-zinc-500 light:text-stone-600">
                  {langEntry.langKey === "en"
                    ? "Means: "
                    : "English pronunciation: "}
                  {example.pronunciation}
                </span>
              </li>
            ))}
          </ul>

          <p className="mb-1 text-[11px] font-semibold text-zinc-300 light:text-stone-800">
            {PIECE_LABELS[langEntry.langKey]}
          </p>
          <ul className="mb-2 grid grid-cols-2 gap-x-2 gap-y-1.5 text-zinc-300 light:text-stone-800">
            {PIECE_PRONUNCIATIONS[langEntry.langKey].map((piece) => (
              <li key={piece.english} className="font-mono">
                <span>{piece.native} = {piece.english}</span>
                <span className="block text-[10px] italic text-zinc-500 light:text-stone-600">
                  say: {piece.pronunciation}
                </span>
              </li>
            ))}
          </ul>

          <p className="mb-1 text-[11px] font-semibold text-zinc-300 light:text-stone-800">
            Tips:
          </p>
          <ul className="space-y-0.5 text-zinc-400 light:text-stone-700">
            <li>• Record a 5s sample in 🎛️ Tune so Gemini learns your exact voice.</li>
            <li>• Enable Hold-to-talk (Space) for 0ms start with 350ms pre-roll.</li>
            <li>• You can also say &quot;takes&quot; / &quot;ဖမ်း&quot; / &quot;잡다&quot; / &quot;を取る&quot; / &quot;تأخذ&quot; / &quot;吃&quot; for captures.</li>
            <li>• For castling, say &quot;castle&quot; / &quot;O-O&quot; / &quot;ကာဆယ်&quot; / &quot;캐슬링&quot; / &quot;キャスリング&quot; / &quot;قلعة&quot; / &quot;王车易位&quot;.</li>
          </ul>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        <label className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer light:text-stone-700">
          <Checkbox
            checked={autoExecute}
            onChange={(e) => setAutoExecute(e.target.checked)}
          />
          Auto-execute
        </label>
        <label className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer light:text-stone-700">
          <Checkbox
            checked={autoTranslate}
            onChange={(e) => setAutoTranslate(e.target.checked)}
          />
          Auto-translate
        </label>
        {mode !== "browser" && (
          <label
            className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer light:text-stone-700"
            title="Keep mic warm with a 350ms pre-roll buffer — hold Space or the mic button so first syllables never clip"
          >
            <Checkbox
              checked={holdToTalk}
              onChange={(e) => {
                setHoldToTalk(e.target.checked);
                if (e.target.checked) setAutoStopOnPause(false);
              }}
            />
            Hold-to-talk (Space)
          </label>
        )}
        {mode !== "browser" && !holdToTalk && (
          <label
            className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer light:text-stone-700"
            title="Automatically stop and transcribe ~1.1s after you finish speaking"
          >
            <Checkbox
              checked={autoStopOnPause}
              onChange={(e) => setAutoStopOnPause(e.target.checked)}
            />
            Auto-stop on pause
          </label>
        )}
      </div>

      {holdToTalk && mode !== "browser" ? (
        <Button
          variant={isRecording ? "destructive" : "default"}
          className="w-full py-2.5 select-none"
          disabled={isTranscribing || !warmMicReady}
          onMouseDown={(e) => {
            e.preventDefault();
            beginWarmCapture();
          }}
          onMouseUp={endWarmCapture}
          onMouseLeave={() => {
            if (isRecording) endWarmCapture();
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            beginWarmCapture();
          }}
          onTouchEnd={endWarmCapture}
        >
          {isTranscribing
            ? "Transcribing..."
            : !warmMicReady
              ? "Arming warm mic..."
              : isRecording
                ? "Release to send..."
                : "Hold Button or Space to Talk"}
        </Button>
      ) : (
        <Button
          variant={isListening || isRecording ? "destructive" : "default"}
          className="w-full py-2.5"
          disabled={isTranscribing}
          onClick={
            mode === "browser"
              ? isListening
                ? stopBrowserListening
                : startBrowserListening
              : isRecording
                ? stopCloudRecording
                : startCloudRecording
          }
        >
          {isTranscribing
            ? "Transcribing..."
            : isListening || isRecording
              ? "Stop Listening"
              : "Start Listening"}
        </Button>
      )}

      {(isRecording || isEnrolling) && (
        <div
          aria-hidden="true"
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800 light:bg-stone-200"
        >
          <div
            className="h-full rounded-full bg-emerald-400 transition-[width] duration-75"
            style={{ width: `${Math.max(8, Math.round(audioLevel * 100))}%` }}
          />
        </div>
      )}

      <Card className="mt-3 min-h-0 flex-1 overflow-y-auto border-zinc-800/80 bg-zinc-900/80 light:border-stone-300/80 light:bg-[#fffdf8]">
        <CardContent className="p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs text-zinc-500 light:text-stone-600">Transcript:</p>
              {lastProvider && (
                <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 light:bg-stone-200/80 light:text-stone-600">
                  via {lastProvider}
                </span>
              )}
              {transcript && (
                <Badge
                  variant={
                    parsedPreview
                      ? moveConfidence === "high"
                        ? "success"
                        : "warning"
                      : "warning"
                  }
                  className="px-1.5 py-0 text-[9px]"
                >
                  {parsedPreview
                    ? `→ ${parsedPreview}${moveConfidence && moveConfidence !== "high" ? ` (${moveConfidence})` : ""}`
                    : "no move"}
                </Badge>
              )}
            </div>
            {transcript && (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1.5 text-[10px] text-teal-300 hover:text-teal-200 light:text-teal-700"
                  disabled={isTranslatingTranscript}
                  onClick={() => void translateTranscriptText(transcript)}
                >
                  {isTranslatingTranscript ? "…" : "Translate"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1.5 text-[10px] text-zinc-500 hover:text-zinc-300"
                  onClick={() => {
                    setRawTranscript("");
                    setTranscript("");
                    setTranscriptTranslation("");
                    setLastProvider(null);
                    setParsedPreview(null);
                    setMoveConfidence(null);
                    setMoveAlternatives([]);
                    setAwaitingMoveConfirm(false);
                    setAttempts([]);
                    setError("");
                  }}
                >
                  Clear
                </Button>
              </div>
            )}
          </div>

          <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300 light:text-stone-800">
            {transcript || (
              <span className="italic text-zinc-600 light:text-stone-600">
                Waiting for speech...
              </span>
            )}
          </p>

          {transcript && (
            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-2 light:border-stone-300/80">
              {awaitingMoveConfirm && candidateChips.length > 0 ? (
                <>
                  <span className="text-[11px] text-amber-300 light:text-amber-800">
                    Pick move:
                  </span>
                  {candidateChips.map((san) => (
                    <Button
                      key={san}
                      variant="accent"
                      size="sm"
                      className="h-7 px-2.5 font-mono text-xs"
                      onClick={() => tryMove(rawTranscript || transcript, san)}
                    >
                      ▶ {san}
                    </Button>
                  ))}
                </>
              ) : parsedPreview ? (
                <>
                  <span className="text-[11px] text-emerald-300 light:text-emerald-700">
                    Detected move:{" "}
                    <strong className="font-mono">{parsedPreview}</strong>
                  </span>
                  {!autoExecute && (
                    <Button
                      variant="default"
                      size="sm"
                      className="h-7 px-2 text-[10px]"
                      onClick={() => tryMove(rawTranscript || transcript, parsedPreview)}
                    >
                      ▶ Play move
                    </Button>
                  )}
                  {moveAlternatives.length > 0 && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-zinc-500">or:</span>
                      {moveAlternatives.map((alt) => (
                        <Button
                          key={alt}
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 font-mono text-[10px]"
                          onClick={() => tryMove(rawTranscript || transcript, alt)}
                        >
                          {alt}
                        </Button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <span className="text-[11px] text-amber-300 light:text-amber-800">
                    Heard speech, but couldn&apos;t map a chess move.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[10px]"
                    onClick={() => {
                      setHeardInput(rawTranscript || transcript);
                      setShowVoiceTuning(true);
                    }}
                  >
                    Teach correction
                  </Button>
                  {langEntry.langKey !== "en" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[10px]"
                      onClick={() => handleLanguageChange("en-US")}
                    >
                      Try English phonetics
                    </Button>
                  )}
                </>
              )}
            </div>
          )}

          {(transcriptTranslation || isTranslatingTranscript) && (
            <div className="border-t border-zinc-800/80 pt-2 light:border-stone-300/80">
              <p className="mb-1 text-[11px] font-medium text-teal-300 light:text-teal-800">
                Translation:
              </p>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300 light:text-stone-700">
                {isTranslatingTranscript && !transcriptTranslation
                  ? "Translating..."
                  : transcriptTranslation}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {lastMove && (
        <Badge variant="success" className="mt-2">
          Last move: {lastMove}
        </Badge>
      )}

      {error && (
        <div className="mt-2 space-y-2">
          <Badge
            variant="destructive"
            className="h-auto whitespace-normal px-2.5 py-1.5 text-left text-[11px] leading-relaxed"
          >
            {error}
          </Badge>
          {langEntry.langKey !== "en" && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-[10px]"
              onClick={() => handleLanguageChange("en-US")}
            >
              Try English phonetics
            </Button>
          )}
          {attempts.length > 0 && (
            <details className="rounded border border-zinc-800/80 bg-zinc-950/40 px-2.5 py-1.5 text-[10px] text-zinc-500 light:border-stone-300/80 light:bg-stone-100/70 light:text-stone-600">
              <summary className="cursor-pointer select-none">
                Provider attempts
              </summary>
              <p className="mt-1 font-mono leading-relaxed">
                {attempts.join(" · ")}
              </p>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
