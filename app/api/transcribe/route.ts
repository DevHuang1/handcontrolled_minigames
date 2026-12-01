import { Chess } from "chess.js";
import { NextResponse } from "next/server";
import {
  isNoSpeechTranscript,
  looksLikeBurmese,
  normalizeBurmeseTranscript,
} from "@/lib/burmese";
import { parseChessMove } from "@/lib/speechParser";
import {
  buildGeminiMoveJsonPrompt,
  buildGeminiTranscribePrompt,
  buildWhisperPrompt,
  fuseDualEngineMoves,
  parseGeminiMoveResponse,
  toElevenLabsLanguageCode,
  type MoveConfidence,
  type TranscribePromptOptions,
} from "@/lib/transcribeConfig";

const GROQ_API_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
// whisper-large-v3-turbo is fast for major languages, while full
// whisper-large-v3 is substantially stronger on Burmese tonality and script.
const GROQ_MODEL = process.env.GROQ_STT_MODEL ?? "whisper-large-v3-turbo";
const GROQ_BURMESE_MODEL =
  process.env.GROQ_BURMESE_STT_MODEL ??
  process.env.GROQ_STT_MODEL ??
  "whisper-large-v3";
// Reject oversized uploads before buffering them into memory (and before
// base64-encoding them for Gemini).
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_REFERENCE_AUDIO_BYTES = 1.5 * 1024 * 1024;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const BACKEND_TRANSCRIBE_URL =
  process.env.BACKEND_TRANSCRIBE_URL ?? "http://localhost:8000/api/transcribe";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
// Default to gemini-2.5-flash; if a configured GEMINI_MODEL returns 404
// (retired or typoed model ID), switch to the fallback and cache it so we
// don't pay a 404 round-trip on every subsequent voice clip.
const GEMINI_FALLBACK_MODEL = "gemini-2.5-flash";
let activeGeminiModel = process.env.GEMINI_MODEL ?? GEMINI_FALLBACK_MODEL;
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
const ELEVENLABS_MODEL = process.env.ELEVENLABS_MODEL ?? "scribe_v2";
const ASSEMBLYAI_API_KEY = process.env.ASSEMBLYAI_API_KEY;

type ReferenceAudioContext = {
  blob: Blob;
  phrase?: string;
};

function parseLegalMoveSan(
  text: string,
  lang: string,
  chess?: Chess,
): string | null {
  const parsed = parseChessMove(text, lang, chess);
  if (!parsed) return null;
  if (!chess) return parsed;
  try {
    const uci = parsed.match(/^([a-h][1-8])([a-h][1-8])$/);
    const move = uci
      ? chess.move({ from: uci[1], to: uci[2], promotion: "q" })
      : chess.move(parsed);
    chess.undo();
    return move ? move.san : null;
  } catch {
    return null;
  }
}

function isLegalParsedMove(
  text: string,
  lang: string,
  chess?: Chess,
): boolean {
  return Boolean(parseLegalMoveSan(text, lang, chess));
}

async function transcribeWithGroq(
  audioFile: Blob,
  language?: string,
  prompt?: string,
  modelOverride?: string,
): Promise<string | null> {
  if (!GROQ_API_KEY) return null;
  const groqForm = new FormData();
  groqForm.append("file", audioFile);
  groqForm.append("model", modelOverride ?? GROQ_MODEL);
  groqForm.append("response_format", "json");
  groqForm.append("temperature", "0");
  if (language) groqForm.append("language", language);
  if (prompt) groqForm.append("prompt", prompt);

  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
    body: groqForm,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Groq API error (${response.status}): ${text}`);
  }

  const data = (await response.json()) as { text?: string };
  return (data.text ?? "").trim() || null;
}

async function transcribeEnglishFallback(
  audioFile: Blob,
  chess?: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): Promise<{ text: string; provider: string; move?: string } | null> {
  const prompt = buildWhisperPrompt("en", "move", promptOpts);
  if (GROQ_API_KEY) {
    try {
      const text = await transcribeWithGroq(audioFile, "en", prompt);
      const san = text ? parseLegalMoveSan(text, "my", chess) : null;
      if (text && san) {
        return { text, move: san, provider: "groq-en" };
      }
    } catch (error) {
      console.warn(
        "[transcribe] Groq English move fallback failed:",
        error instanceof Error ? error.message : error,
      );
    }
  }
  if (GEMINI_API_KEY) {
    try {
      const text = await transcribeWithGemini(
        audioFile,
        "en",
        "move",
        promptOpts,
        reference,
      );
      const san = text ? parseLegalMoveSan(text, "my", chess) : null;
      if (text && san) {
        return { text, move: san, provider: "gemini-en" };
      }
    } catch (error) {
      console.warn(
        "[transcribe] Gemini English move fallback failed:",
        error instanceof Error ? error.message : error,
      );
    }
  }
  return null;
}

async function transcribeWithAssemblyAI(
  audioFile: Blob,
  language?: string,
): Promise<string | null> {
  const headers = { authorization: ASSEMBLYAI_API_KEY as string };
  const buf = Buffer.from(await audioFile.arrayBuffer());

  const uploadResponse = await fetch("https://api.assemblyai.com/v2/upload", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/octet-stream" },
    body: buf,
    signal: AbortSignal.timeout(30000),
  });
  if (!uploadResponse.ok) {
    throw new Error(
      `AssemblyAI upload error (${uploadResponse.status}): ${await uploadResponse.text()}`,
    );
  }
  const { upload_url } = (await uploadResponse.json()) as {
    upload_url: string;
  };

  const transcriptResponse = await fetch(
    "https://api.assemblyai.com/v2/transcript",
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        audio_url: upload_url,
        language_code: language,
        speech_models: ["universal-3-5-pro", "universal-2"],
        punctuate: false,
        format_text: false,
      }),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!transcriptResponse.ok) {
    throw new Error(
      `AssemblyAI transcript error (${transcriptResponse.status}): ${await transcriptResponse.text()}`,
    );
  }
  const { id } = (await transcriptResponse.json()) as { id: string };

  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const pollResponse = await fetch(
      `https://api.assemblyai.com/v2/transcript/${id}`,
      {
        headers,
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!pollResponse.ok) {
      throw new Error(
        `AssemblyAI poll error (${pollResponse.status}): ${await pollResponse.text()}`,
      );
    }
    const poll = (await pollResponse.json()) as {
      status: string;
      text?: string;
    };
    if (poll.status === "completed") return (poll.text ?? "").trim() || null;
    if (poll.status === "error")
      throw new Error(`AssemblyAI transcription failed`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("AssemblyAI transcription timed out");
}

function audioMimeType(audioFile: Blob): string {
  const declared = (audioFile.type || "").toLowerCase();
  if (declared.startsWith("audio/") && declared !== "audio/octet-stream") {
    return declared;
  }
  const name =
    typeof File !== "undefined" && audioFile instanceof File
      ? audioFile.name.toLowerCase()
      : "";
  if (name.endsWith(".wav")) return "audio/wav";
  if (name.endsWith(".mp3")) return "audio/mpeg";
  if (name.endsWith(".m4a") || name.endsWith(".mp4")) return "audio/mp4";
  if (name.endsWith(".ogg") || name.endsWith(".oga")) return "audio/ogg";
  if (name.endsWith(".flac")) return "audio/flac";
  return "audio/webm";
}

function audioExtension(mimeType: string): string {
  if (mimeType === "audio/wav" || mimeType === "audio/x-wav") return "wav";
  if (mimeType === "audio/mpeg") return "mp3";
  if (mimeType.startsWith("audio/mp4")) return "m4a";
  if (mimeType.startsWith("audio/ogg")) return "ogg";
  if (mimeType === "audio/flac") return "flac";
  return "webm";
}

async function transcribeWithElevenLabs(
  audioFile: Blob,
  language = "my",
): Promise<string | null> {
  const mimeType = audioMimeType(audioFile);
  const form = new FormData();
  form.append("file", audioFile, `recording.${audioExtension(mimeType)}`);
  form.append("model_id", ELEVENLABS_MODEL);
  form.append("language_code", toElevenLabsLanguageCode(language));
  form.append("tag_audio_events", "false");
  const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": ELEVENLABS_API_KEY as string },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`ElevenLabs API error (${response.status}): ${text}`);
  }
  const data = (await response.json()) as { text?: string };
  return (data.text ?? "").trim() || null;
}

async function transcribeWithLocalBackend(
  audioFile: Blob,
  language = "my",
  prompt?: string,
): Promise<string | null> {
  const backendForm = new FormData();
  backendForm.append("file", audioFile);
  backendForm.append("language", language);
  if (prompt) backendForm.append("prompt", prompt);
  try {
    const response = await fetch(BACKEND_TRANSCRIBE_URL, {
      method: "POST",
      body: backendForm,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      console.error(
        "Local transcription failed:",
        response.status,
        await response.text(),
      );
      return null;
    }
    const data = (await response.json()) as { text?: string };
    const text = (data.text ?? "").trim();
    return text || null;
  } catch (error) {
    console.error(
      "Local transcription backend unavailable:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function callGeminiAudio(
  model: string,
  audioParts: Array<{ mimeType: string; data: string }>,
  prompt: string,
  jsonMode = false,
): Promise<string | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const generationConfig: Record<string, unknown> = {
    temperature: 0,
  };
  if (jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const body = {
    contents: [
      {
        role: "user",
        parts: [
          ...audioParts.map((a) => ({ inlineData: a })),
          { text: prompt },
        ],
      },
    ],
    generationConfig,
  };
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY as string,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const text = await response.text();
    const err = new Error(`Gemini API error (${response.status}): ${text}`);
    (err as Error & { status?: number }).status = response.status;
    throw err;
  }
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  return text || null;
}

async function runGeminiWithModelFallback(
  audioParts: Array<{ mimeType: string; data: string }>,
  prompt: string,
  jsonMode = false,
): Promise<string | null> {
  try {
    return await callGeminiAudio(
      activeGeminiModel,
      audioParts,
      prompt,
      jsonMode,
    );
  } catch (error) {
    const status = (error as Error & { status?: number }).status;
    if (status === 404 && activeGeminiModel !== GEMINI_FALLBACK_MODEL) {
      activeGeminiModel = GEMINI_FALLBACK_MODEL;
      return await callGeminiAudio(
        GEMINI_FALLBACK_MODEL,
        audioParts,
        prompt,
        jsonMode,
      );
    }
    throw error;
  }
}

async function buildGeminiAudioParts(
  liveAudio: Blob,
  reference?: ReferenceAudioContext,
): Promise<Array<{ mimeType: string; data: string }>> {
  const parts: Array<{ mimeType: string; data: string }> = [];
  if (reference && reference.blob.size > 0 && reference.blob.size <= MAX_REFERENCE_AUDIO_BYTES) {
    const refBuf = Buffer.from(await reference.blob.arrayBuffer());
    parts.push({
      mimeType: audioMimeType(reference.blob),
      data: refBuf.toString("base64"),
    });
  }
  const liveBuf = Buffer.from(await liveAudio.arrayBuffer());
  parts.push({
    mimeType: audioMimeType(liveAudio),
    data: liveBuf.toString("base64"),
  });
  return parts;
}

async function transcribeWithGemini(
  audioFile: Blob,
  language = "my",
  purpose?: string,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): Promise<string | null> {
  const audioParts = await buildGeminiAudioParts(audioFile, reference);
  const basePrompt = buildGeminiTranscribePrompt(language, purpose, promptOpts);
  const prompt =
    audioParts.length > 1
      ? `Two audio clips are attached. The FIRST clip is this speaker's personal voice sample ("${(reference?.phrase ?? "").slice(0, 180)}") to help you recognize their voice and accent. Transcribe ONLY the SECOND audio clip. ${basePrompt}`
      : basePrompt;
  return await runGeminiWithModelFallback(audioParts, prompt, false);
}

type GeminiMoveOutput = {
  text: string;
  move: string | null;
  confidence: MoveConfidence;
  alternatives: string[];
};

async function transcribeMoveWithGemini(
  audioFile: Blob,
  language: string | undefined,
  chess: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): Promise<GeminiMoveOutput | null> {
  if (!GEMINI_API_KEY) return null;
  const legalMoves = chess.moves();
  if (legalMoves.length === 0) return null;

  const audioParts = await buildGeminiAudioParts(audioFile, reference);
  const prompt = buildGeminiMoveJsonPrompt(language, legalMoves, {
    voiceHint: promptOpts?.voiceHint,
    hasReferenceAudio: audioParts.length > 1,
    referencePhrase: reference?.phrase,
  });
  const raw = await runGeminiWithModelFallback(audioParts, prompt, true);
  if (!raw) return null;

  const parsed = parseGeminiMoveResponse(raw, legalMoves);
  if (!parsed) return null;
  const text =
    language === "my"
      ? normalizeBurmeseTranscript(parsed.transcript)
      : parsed.transcript;
  if (!text && !parsed.move) return null;
  return {
    text: text || parsed.move || "",
    move: parsed.move,
    confidence: parsed.confidence,
    alternatives: parsed.alternatives,
  };
}

type ProviderTier = {
  name: string;
  run: () => Promise<{
    text: string | null;
    move?: string | null;
    confidence?: MoveConfidence;
    alternatives?: string[];
  }>;
};

function normalizePreferred(preferred?: string): string | undefined {
  if (!preferred) return undefined;
  const lower = preferred.toLowerCase();
  return lower === "auto" ? undefined : lower;
}

function buildBurmeseTiers(
  audioFile: Blob,
  preferred?: string,
  purpose?: string,
  chess?: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
  skipNames: Set<string> = new Set(),
): ProviderTier[] {
  const tiers: ProviderTier[] = [];
  const push = (
    name: string,
    available: boolean,
    run: ProviderTier["run"],
  ) => {
    if (available && !skipNames.has(name)) tiers.push({ name, run });
  };
  const pref = normalizePreferred(preferred);
  const whisperPrompt = buildWhisperPrompt("my", purpose, promptOpts);

  const byName: Record<string, { available: boolean; run: ProviderTier["run"] }> = {
    gemini: {
      available: Boolean(GEMINI_API_KEY),
      run: async () => {
        if (purpose === "move" && chess) {
          const result = await transcribeMoveWithGemini(
            audioFile,
            "my",
            chess,
            promptOpts,
            reference,
          );
          if (result) {
            return {
              text: result.text,
              move: result.move,
              confidence: result.confidence,
              alternatives: result.alternatives,
            };
          }
        }
        const text = await transcribeWithGemini(
          audioFile,
          "my",
          purpose,
          promptOpts,
          reference,
        );
        return { text };
      },
    },
    elevenlabs: {
      available: Boolean(ELEVENLABS_API_KEY),
      run: async () => ({
        text: await transcribeWithElevenLabs(audioFile, "my"),
      }),
    },
    groq: {
      available: Boolean(GROQ_API_KEY),
      run: async () => ({
        text: await transcribeWithGroq(
          audioFile,
          "my",
          whisperPrompt,
          GROQ_BURMESE_MODEL,
        ),
      }),
    },
    assemblyai: {
      available: Boolean(ASSEMBLYAI_API_KEY),
      run: async () => ({
        text: await transcribeWithAssemblyAI(audioFile, "my"),
      }),
    },
  };

  if (pref && byName[pref]) {
    push(pref, byName[pref].available, byName[pref].run);
  }
  for (const name of ["gemini", "elevenlabs", "groq", "assemblyai"]) {
    if (name !== pref) {
      push(name, byName[name].available, byName[name].run);
    }
  }
  push("local", true, async () => ({
    text: await transcribeWithLocalBackend(audioFile, "my", whisperPrompt),
  }));
  return tiers;
}

function buildGeneralTiers(
  audioFile: Blob,
  language: string | undefined,
  purpose: string | undefined,
  preferred?: string,
  chess?: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): ProviderTier[] {
  const tiers: ProviderTier[] = [];
  const push = (
    name: string,
    available: boolean,
    run: ProviderTier["run"],
  ) => {
    if (available) tiers.push({ name, run });
  };
  const pref = normalizePreferred(preferred);
  const whisperPrompt = buildWhisperPrompt(language, purpose, promptOpts);
  const langCode = language ?? "en";

  const byName: Record<string, { available: boolean; run: ProviderTier["run"] }> = {
    groq: {
      available: Boolean(GROQ_API_KEY),
      run: async () => ({
        text: await transcribeWithGroq(audioFile, language, whisperPrompt),
      }),
    },
    gemini: {
      available: Boolean(GEMINI_API_KEY),
      run: async () => {
        if (purpose === "move" && chess) {
          const result = await transcribeMoveWithGemini(
            audioFile,
            langCode,
            chess,
            promptOpts,
            reference,
          );
          if (result) {
            return {
              text: result.text,
              move: result.move,
              confidence: result.confidence,
              alternatives: result.alternatives,
            };
          }
        }
        return {
          text: await transcribeWithGemini(
            audioFile,
            langCode,
            purpose,
            promptOpts,
            reference,
          ),
        };
      },
    },
    elevenlabs: {
      available: Boolean(ELEVENLABS_API_KEY),
      run: async () => ({
        text: await transcribeWithElevenLabs(audioFile, langCode),
      }),
    },
    assemblyai: {
      available: Boolean(ASSEMBLYAI_API_KEY),
      run: async () => ({
        text: await transcribeWithAssemblyAI(audioFile, language),
      }),
    },
  };

  if (pref && byName[pref]) {
    push(pref, byName[pref].available, byName[pref].run);
  }
  for (const name of ["groq", "gemini", "elevenlabs", "assemblyai"]) {
    if (name !== pref) {
      push(name, byName[name].available, byName[name].run);
    }
  }
  push("local", true, async () => ({
    text: await transcribeWithLocalBackend(audioFile, langCode, whisperPrompt),
  }));
  return tiers;
}

type TranscribeOutcome =
  | {
      ok: true;
      text: string;
      move?: string | null;
      confidence?: MoveConfidence;
      alternatives?: string[];
      tier: string;
      attempts: string[];
    }
  | {
      ok: false;
      reason: "no-speech" | "no-provider" | "failed";
      attempts: string[];
    };

async function transcribeBurmese(
  audioFile: Blob,
  preferred?: string,
  purpose?: string,
  chess?: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): Promise<TranscribeOutcome> {
  const attempts: string[] = [];
  let cloudSilenceVerdicts = 0;
  let cloudHeardSpeech = false;
  let anyCloudConfigured = false;
  let nonMoveFallback: { text: string; tier: string } | null = null;
  const pref = normalizePreferred(preferred);
  const alreadyTried = new Set<string>();

  // Parallel dual-engine voting in Burmese Auto move mode: fire Gemini
  // (audio-direct + legal moves + enrollment reference) and ElevenLabs Scribe
  // concurrently so latency stays ~1 call while cross-checking disagreements.
  if (
    purpose === "move" &&
    !pref &&
    chess &&
    GEMINI_API_KEY &&
    ELEVENLABS_API_KEY
  ) {
    anyCloudConfigured = true;
    alreadyTried.add("gemini");
    alreadyTried.add("elevenlabs");

    const [geminiRes, elevenRes] = await Promise.allSettled([
      transcribeMoveWithGemini(audioFile, "my", chess, promptOpts, reference),
      transcribeWithElevenLabs(audioFile, "my"),
    ]);

    let geminiClean: GeminiMoveOutput | null = null;
    if (geminiRes.status === "fulfilled" && geminiRes.value) {
      const val = geminiRes.value;
      const textUsable = Boolean(val.text && (looksLikeBurmese(val.text) || val.move));
      if (textUsable) {
        geminiClean = val;
        cloudHeardSpeech = true;
        attempts.push(val.move ? "gemini:ok" : "gemini:no-move");
      } else {
        const noSpeech = !val.text || isNoSpeechTranscript(val.text);
        if (noSpeech) cloudSilenceVerdicts += 1;
        else cloudHeardSpeech = true;
        attempts.push(`gemini:${noSpeech ? "no-speech" : "unusable"}`);
      }
    } else if (geminiRes.status === "fulfilled") {
      cloudSilenceVerdicts += 1;
      attempts.push("gemini:no-speech");
    } else {
      attempts.push("gemini:error");
      console.warn(
        "[transcribe] parallel gemini failed:",
        geminiRes.reason instanceof Error
          ? geminiRes.reason.message
          : geminiRes.reason,
      );
    }

    let elevenClean: { text: string; parsedMove: string | null } | null = null;
    if (elevenRes.status === "fulfilled" && elevenRes.value) {
      const norm = normalizeBurmeseTranscript(elevenRes.value);
      const parsedSan = norm ? parseLegalMoveSan(norm, "my", chess) : null;
      if (norm && (looksLikeBurmese(norm) || parsedSan)) {
        elevenClean = { text: norm, parsedMove: parsedSan };
        cloudHeardSpeech = true;
        attempts.push(parsedSan ? "elevenlabs:ok" : "elevenlabs:no-move");
      } else {
        const noSpeech =
          !norm ||
          isNoSpeechTranscript(elevenRes.value) ||
          isNoSpeechTranscript(norm);
        if (noSpeech) cloudSilenceVerdicts += 1;
        else cloudHeardSpeech = true;
        attempts.push(`elevenlabs:${noSpeech ? "no-speech" : "unusable"}`);
      }
    } else if (elevenRes.status === "fulfilled") {
      cloudSilenceVerdicts += 1;
      attempts.push("elevenlabs:no-speech");
    } else {
      attempts.push("elevenlabs:error");
      console.warn(
        "[transcribe] parallel elevenlabs failed:",
        elevenRes.reason instanceof Error
          ? elevenRes.reason.message
          : elevenRes.reason,
      );
    }

    const fused = fuseDualEngineMoves({
      gemini: geminiClean,
      elevenlabs: elevenClean,
    });
    if (fused?.move) {
      return {
        ok: true,
        text: fused.text,
        move: fused.move,
        confidence: fused.confidence,
        alternatives: fused.alternatives,
        tier: fused.provider,
        attempts,
      };
    }
    if (fused?.text) {
      nonMoveFallback = { text: fused.text, tier: fused.provider };
    }
  }

  for (const tier of buildBurmeseTiers(
    audioFile,
    preferred,
    purpose,
    chess,
    promptOpts,
    reference,
    alreadyTried,
  )) {
    if (
      tier.name === "local" &&
      cloudSilenceVerdicts >= 2 &&
      !cloudHeardSpeech
    ) {
      attempts.push("local:skipped-silence");
      continue;
    }

    try {
      const {
        text: rawText,
        move: directMove,
        confidence,
        alternatives,
      } = await tier.run();
      const text = rawText ? normalizeBurmeseTranscript(rawText) : null;
      const legalMove =
        Boolean(directMove) ||
        Boolean(text && isLegalParsedMove(text, "my", chess));
      const usableBurmese = Boolean(text && looksLikeBurmese(text));

      if (text && (usableBurmese || legalMove)) {
        if (
          purpose === "move" &&
          !pref &&
          !legalMove &&
          !nonMoveFallback &&
          tier.name !== "local"
        ) {
          nonMoveFallback = { text, tier: tier.name };
          attempts.push(`${tier.name}:no-move`);
          continue;
        }
        attempts.push(`${tier.name}:ok`);
        return {
          ok: true,
          text,
          move: directMove ?? undefined,
          confidence,
          alternatives,
          tier: tier.name,
          attempts,
        };
      }

      const noSpeech =
        !text || isNoSpeechTranscript(rawText ?? "") || isNoSpeechTranscript(text);
      if (tier.name !== "local") {
        anyCloudConfigured = true;
        if (noSpeech) cloudSilenceVerdicts += 1;
        else cloudHeardSpeech = true;
      }
      attempts.push(`${tier.name}:${noSpeech ? "no-speech" : "unusable"}`);
      if (text && !noSpeech) {
        console.warn(
          `[transcribe] ${tier.name} tier returned unusable Burmese output ` +
            `(${JSON.stringify(text.slice(0, 80))}) — trying the next tier.`,
        );
      }
    } catch (error) {
      if (tier.name !== "local") anyCloudConfigured = true;
      attempts.push(`${tier.name}:error`);
      console.warn(
        `[transcribe] ${tier.name} tier failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (nonMoveFallback) {
    return {
      ok: true,
      text: nonMoveFallback.text,
      tier: nonMoveFallback.tier,
      attempts,
    };
  }
  if (cloudSilenceVerdicts > 0) {
    return { ok: false, reason: "no-speech", attempts };
  }
  if (!anyCloudConfigured) {
    return { ok: false, reason: "no-provider", attempts };
  }
  return { ok: false, reason: "failed", attempts };
}

async function transcribeGeneral(
  audioFile: Blob,
  language: string | undefined,
  purpose: string | undefined,
  preferred: string | undefined,
  chess?: Chess,
  promptOpts?: TranscribePromptOptions,
  reference?: ReferenceAudioContext,
): Promise<TranscribeOutcome> {
  const attempts: string[] = [];
  const langKey = (language ?? "en").split("-")[0].toLowerCase();
  let cloudSilenceVerdicts = 0;
  let cloudHeardSpeech = false;
  let anyCloudConfigured = false;
  let nonMoveFallback: { text: string; tier: string } | null = null;

  for (const tier of buildGeneralTiers(
    audioFile,
    language,
    purpose,
    preferred,
    chess,
    promptOpts,
    reference,
  )) {
    if (
      tier.name === "local" &&
      cloudSilenceVerdicts >= 2 &&
      !cloudHeardSpeech
    ) {
      attempts.push("local:skipped-silence");
      continue;
    }

    try {
      const {
        text: rawText,
        move: directMove,
        confidence,
        alternatives,
      } = await tier.run();
      const text = (rawText ?? "").trim();
      const noSpeech = !text || isNoSpeechTranscript(text);

      if (noSpeech && !directMove) {
        if (tier.name !== "local") {
          anyCloudConfigured = true;
          cloudSilenceVerdicts += 1;
        }
        attempts.push(`${tier.name}:no-speech`);
        continue;
      }

      if (tier.name !== "local") {
        anyCloudConfigured = true;
        cloudHeardSpeech = true;
      }

      if (purpose !== "move") {
        attempts.push(`${tier.name}:ok`);
        return { ok: true, text, tier: tier.name, attempts };
      }

      if (directMove || isLegalParsedMove(text, langKey, chess)) {
        attempts.push(`${tier.name}:ok`);
        return {
          ok: true,
          text,
          move: directMove ?? undefined,
          confidence,
          alternatives,
          tier: tier.name,
          attempts,
        };
      }

      if (!nonMoveFallback) {
        nonMoveFallback = { text, tier: tier.name };
        attempts.push(`${tier.name}:no-move`);
        if (tier.name === "local") break;
        continue;
      }

      attempts.push(`${tier.name}:no-move`);
      break;
    } catch (error) {
      if (tier.name !== "local") anyCloudConfigured = true;
      attempts.push(`${tier.name}:error`);
      console.warn(
        `[transcribe] ${tier.name} tier failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (nonMoveFallback) {
    return {
      ok: true,
      text: nonMoveFallback.text,
      tier: nonMoveFallback.tier,
      attempts,
    };
  }
  if (cloudSilenceVerdicts > 0) {
    return { ok: false, reason: "no-speech", attempts };
  }
  if (!anyCloudConfigured) {
    return { ok: false, reason: "no-provider", attempts };
  }
  return { ok: false, reason: "failed", attempts };
}

function errorResponseForOutcome(
  outcome: Extract<TranscribeOutcome, { ok: false }>,
  languageLabel: string,
) {
  const debug =
    process.env.NODE_ENV === "production"
      ? {}
      : { attempts: outcome.attempts };

  if (outcome.reason === "no-speech") {
    return NextResponse.json(
      {
        detail:
          "No speech detected. Check your microphone, record again, and speak clearly — or type your command instead.",
        code: "NO_SPEECH",
        ...debug,
      },
      { status: 422 },
    );
  }

  if (outcome.reason === "no-provider") {
    return NextResponse.json(
      {
        detail: `No ${languageLabel} transcription provider is available. Add a cloud API key or start the local Whisper backend.`,
        code: "NO_PROVIDER",
        ...debug,
      },
      { status: 503 },
    );
  }

  return NextResponse.json(
    {
      detail:
        "Transcription failed. Check the dev-server logs for the provider that failed, then try again.",
      code: "TRANSCRIPTION_FAILED",
      ...debug,
    },
    { status: 502 },
  );
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ detail: "Invalid form data." }, { status: 400 });
  }

  const audioFile = formData.get("file");
  if (!audioFile || !(audioFile instanceof Blob)) {
    return NextResponse.json(
      { detail: "No audio file provided." },
      { status: 400 },
    );
  }

  if (audioFile.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { detail: "Audio file too large (max 15MB)." },
      { status: 413 },
    );
  }

  const language = formData.get("language")?.toString() || undefined;
  const provider = formData.get("provider")?.toString() || undefined;
  const purpose = formData.get("purpose")?.toString() || undefined;
  const fen = formData.get("fen")?.toString() || undefined;
  const voiceHint =
    formData.get("voiceHint")?.toString()?.trim().slice(0, 600) || undefined;

  const refFile = formData.get("referenceAudio");
  const refPhrase =
    formData.get("referencePhrase")?.toString()?.trim().slice(0, 220) ||
    undefined;
  const reference: ReferenceAudioContext | undefined =
    refFile instanceof Blob &&
    refFile.size > 0 &&
    refFile.size <= MAX_REFERENCE_AUDIO_BYTES
      ? { blob: refFile, phrase: refPhrase }
      : undefined;

  let chess: Chess | undefined;
  if (fen) {
    try {
      chess = new Chess(fen);
    } catch {
      chess = undefined;
    }
  }

  const promptOpts: TranscribePromptOptions = {
    legalMoves: chess ? chess.moves() : undefined,
    voiceHint,
  };

  if (language === "my") {
    const outcome = await transcribeBurmese(
      audioFile,
      provider,
      purpose,
      chess,
      promptOpts,
      reference,
    );
    if (outcome.ok) {
      if (
        purpose === "move" &&
        !outcome.move &&
        !isLegalParsedMove(outcome.text, "my", chess)
      ) {
        const fallback = await transcribeEnglishFallback(
          audioFile,
          chess,
          promptOpts,
          reference,
        );
        if (fallback) return NextResponse.json(fallback);
      }
      return NextResponse.json({
        text: outcome.text,
        ...(outcome.move ? { move: outcome.move } : {}),
        ...(outcome.confidence ? { confidence: outcome.confidence } : {}),
        ...(outcome.alternatives?.length
          ? { alternatives: outcome.alternatives }
          : {}),
        provider: outcome.tier,
      });
    }

    if (purpose === "move") {
      const fallback = await transcribeEnglishFallback(
        audioFile,
        chess,
        promptOpts,
        reference,
      );
      if (fallback) return NextResponse.json(fallback);
    }

    return errorResponseForOutcome(outcome, "Burmese");
  }

  const outcome = await transcribeGeneral(
    audioFile,
    language,
    purpose,
    provider,
    chess,
    promptOpts,
    reference,
  );
  if (outcome.ok) {
    return NextResponse.json({
      text: outcome.text,
      ...(outcome.move ? { move: outcome.move } : {}),
      ...(outcome.confidence ? { confidence: outcome.confidence } : {}),
      ...(outcome.alternatives?.length
        ? { alternatives: outcome.alternatives }
        : {}),
      provider: outcome.tier,
    });
  }

  return errorResponseForOutcome(outcome, "speech");
}
