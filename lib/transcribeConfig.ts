/**
 * Pure STT prompt & language-code helpers shared by `/api/transcribe` and tests.
 *
 * Keeping prompts & ISO code mappings here ensures Groq Whisper prompts stay
 * strictly below Groq's 896-character limit and lets vitest verify them without
 * importing `next/server`.
 */

export const GROQ_MAX_PROMPT_CHARS = 896;

export type TranscribePromptOptions = {
  /** Legal SAN moves on the live board, used to disambiguate homophonous squares. */
  legalMoves?: string[];
  /** Personal speaking-style & pronunciation hint from `lib/voiceProfile.ts`. */
  voiceHint?: string;
};

/**
 * Vocabulary boost for Whisper decoding of Burmese chess speech, anchored on
 * the 6 canonical Burmese piece names and 5 reference command patterns.
 */
export const BURMESE_STT_PROMPT = [
  "မြန်မာစကား စစ်တုရင်ရွှေ့ကွက်များ:",
  "မြင်း f3 ကို (myin eff three go)။ နိုင် e4 ကို (nai ee four go)။",
  "ဘုရင် e1 ကနေ e2 (ba-yin ee one ga-nay ee two)။",
  "မိဖုရား d5 ဖမ်း (mi-ba-ya dee five phan)။ O-O (castle kingside)။",
  "Pieces: ဘုရင်=ba-yin (K), မိဖုရား=mi-ba-ya (Q), ကျီ=kyi (R), ဆင်=sin (B), မြင်း=myin (N), နိုင်=nai (P).",
  "Connectors: ကို=go, ကနေ=ga-nay, ဖမ်း=phan.",
  "ဒီအခြေအနေမှာ ဘယ်လိုရွှေ့သင့်လဲ။",
].join(" ");

/**
 * Vocabulary & phonetic boost for English-mode chess commands, including
 * Burmese romanized pronunciations ("English phonetics" tab).
 */
export const ENGLISH_CHESS_STT_PROMPT = [
  "Chess move commands in English or Burmese phonetics.",
  "Canonical phrases: myin eff three go (Nf3), nai ee four go (e4), ba-yin ee one ga-nay ee two (Ke2), mi-ba-ya dee five phan (Qxd5), castle kingside (O-O).",
  "Pieces: ba-yin (king), mi-ba-ya (queen), kyi (rook), sin (bishop), myin (knight), nai (pawn); ga-nay (from), go (to), phan (takes).",
  "Squares: a1, b4, c4, d5, e1, e2, e4, f3, g6, h8.",
].join(" ");

const MOVE_STT_PROMPTS: Record<string, string> = {
  my: BURMESE_STT_PROMPT,
  en: ENGLISH_CHESS_STT_PROMPT,
  ko: "체스 기물 이동: 킹, 퀸, 룩, 비숍, 나이트, 폰, 캐슬링, 잡다. 나이트 f3, 폰 e4, e2에서 e4로, 퀸이 d5를 잡다, O-O, O-O-O.",
  ja: "チェスの駒移動: キング、クイーン、ルーク、ビショップ、ナイト、ポーン、キャスリング、取る。ナイト f3、ポーン e4、e2からe4、クイーン d5を取る、O-O、O-O-O。",
  ar: "حركات الشطرنج: ملك، ملكة، قلعة، فيل، حصان، بيون، تبييت، تأخذ. حصان f3، بيون e4، e2 إلى e4، ملكة تأخذ d5، O-O.",
  zh: "国际象棋走法: 王、后、车、象、马、兵、王车易位、吃。马 f3、兵 e4、e2 到 e4、后吃 d5、O-O、O-O-O。",
};

function clampWhisperPrompt(prompt: string): string {
  if (prompt.length <= GROQ_MAX_PROMPT_CHARS) return prompt;
  return prompt.slice(0, GROQ_MAX_PROMPT_CHARS).trimEnd();
}

/**
 * Select a concise Whisper decoder prompt (< 896 chars) for the language/purpose,
 * optionally enriched with live-board legal moves so Whisper biases toward
 * squares that are actually playable right now.
 */
export function buildWhisperPrompt(
  language?: string,
  purpose?: string,
  opts?: TranscribePromptOptions,
): string | undefined {
  const baseLang = (language ?? "").split("-")[0].toLowerCase();
  let base: string | undefined;
  if (baseLang === "my") base = BURMESE_STT_PROMPT;
  else if (purpose === "move" || baseLang === "en") {
    base = MOVE_STT_PROMPTS[baseLang] ?? ENGLISH_CHESS_STT_PROMPT;
  } else {
    base = MOVE_STT_PROMPTS[baseLang];
  }

  if (!base) return undefined;

  const extras: string[] = [];
  if (purpose === "move" && opts?.legalMoves && opts.legalMoves.length > 0) {
    extras.push(`Legal moves: ${opts.legalMoves.slice(0, 24).join(", ")}.`);
  }
  if (opts?.voiceHint && opts.voiceHint.trim()) {
    extras.push(opts.voiceHint.trim().slice(0, 140));
  }

  if (extras.length === 0) return clampWhisperPrompt(base);
  return clampWhisperPrompt(`${base} ${extras.join(" ")}`);
}

/**
 * Build a multimodal audio transcription prompt for Gemini tuned to exact
 * natural speaking style (colloquial Burmese, Bamarlish code-switching,
 * fast/casual speech), live board legal moves, and personal voice habits.
 */
export function buildGeminiTranscribePrompt(
  language?: string,
  purpose?: string,
  opts?: TranscribePromptOptions,
): string {
  const baseLang = (language ?? "").split("-")[0].toLowerCase();
  const legalMovesLine =
    purpose === "move" && opts?.legalMoves && opts.legalMoves.length > 0
      ? `Current board legal moves (use these to disambiguate similar-sounding squares like b4/d4/e4 or f3/c3): ${opts.legalMoves.slice(0, 32).join(", ")}.`
      : "";
  const voiceHintLine =
    opts?.voiceHint && opts.voiceHint.trim()
      ? `Speaker profile: ${opts.voiceHint.trim().slice(0, 600)}`
      : "";

  if (baseLang === "my") {
    return [
      "Transcribe this audio with maximum precision, capturing the exact way the speaker talks — verbatim in Burmese (Myanmar Unicode script, never Zawgyi).",
      "Preserve colloquial/spoken Burmese particles and endings exactly as spoken (e.g. တယ်, ဘူး, လဲ, နော်, ပေါ့, ကွာ, ဗျာ, ရှင်, အဲ့ဒါ, ဒီမှာ, ဘယ်လိုလုပ်မလဲ) — do NOT rewrite casual speech into stiff formal literary Burmese (စာသံ).",
      "If the speaker mixes English words into Burmese (Bamarlish, e.g. fork, pin, blunder, castle, checkmate, opening, endgame), preserve those English words accurately in Latin script alongside the Burmese Unicode.",
      "Priority Burmese chess vocabulary & spoken pronunciations: ဘုရင် (say: ba-yin = King), မိဖုရား (say: mi-ba-ya = Queen), ကျီ (say: kyi = Rook), ဆင် (say: sin = Bishop), မြင်း (say: myin = Knight), နိုင် (say: nai = Pawn); connectors ကို (go = to), ကနေ (ga-nay = from), ဖမ်း (phan = captures).",
      "Canonical move examples: 'မြင်း f3 ကို' (myin eff three go), 'နိုင် e4 ကို' (nai ee four go), 'ဘုရင် e1 ကနေ e2' (ba-yin ee one ga-nay ee two), 'မိဖုရား d5 ဖမ်း' (mi-ba-ya dee five phan), 'O-O' (castle kingside).",
      "Keep standard chess notation (squares like e4, f3, d5, e1, e2, c4, h8, castling O-O / O-O-O) in Latin letters if spoken as English letters/numbers.",
      legalMovesLine,
      voiceHintLine,
      "If the audio contains only silence or background noise with no clear speech, return an empty string.",
      "Return ONLY the transcription text — no commentary, no translation, no timestamps, no audio-event tags.",
    ]
      .filter(Boolean)
      .join(" ");
  }

  if (baseLang === "en") {
    return [
      "Transcribe this audio with maximum precision, capturing the exact way the speaker talks — verbatim.",
      purpose === "move"
        ? "The speaker is giving a spoken chess move command in English OR using phonetic Burmese chess terms."
        : "The speaker is speaking naturally about chess.",
      "Standard chess terms: pawn, knight, bishop, rook, queen, king, takes, captures, castle kingside (O-O), castle queenside (O-O-O), squares a1-h8 (e.g. f3, e4, b4, d5, h8).",
      "Priority Burmese phonetic commands: 'myin eff three go' (Nf3), 'nai ee four go' (e4), 'ba-yin ee one ga-nay ee two' (Ke2), 'mi-ba-ya dee five phan' (Qxd5), 'castle kingside' (O-O); pieces: ba-yin (king), mi-ba-ya (queen), kyi (rook), sin (bishop), myin (knight), nai (pawn).",
      legalMovesLine,
      voiceHintLine,
      "If the audio contains only silence or background noise with no clear speech, return an empty string.",
      "Return ONLY the transcription text — no commentary, no translation, no timestamps, no audio-event tags.",
    ]
      .filter(Boolean)
      .join(" ");
  }

  return [
    `Transcribe this audio faithfully and verbatim in language code "${baseLang || "auto"}", preserving the speaker's natural phrasing.`,
    "The speaker is giving a chess move command or asking about chess.",
    "Preserve algebraic chess squares (a1-h8, e4, f3, d5, O-O, O-O-O) in Latin notation if spoken as English letters/numbers.",
    legalMovesLine,
    voiceHintLine,
    "If the audio contains only silence or background noise with no clear speech, return an empty string.",
    "Return ONLY the transcription text — no commentary, no translation, no audio-event tags.",
  ]
    .filter(Boolean)
    .join(" ");
}

export type MoveConfidence = "high" | "medium" | "low";

export type GeminiMovePromptOptions = {
  voiceHint?: string;
  hasReferenceAudio?: boolean;
  referencePhrase?: string;
};

/**
 * Build a structured JSON multimodal prompt for Gemini when `purpose === "move"`
 * and the live board's legal moves are known. Anchored directly on the 6
 * canonical Burmese piece pronunciations and 5 reference command patterns.
 */
export function buildGeminiMoveJsonPrompt(
  language: string | undefined,
  legalMoves: string[],
  voiceHintOrOpts?: string | GeminiMovePromptOptions,
): string {
  const opts: GeminiMovePromptOptions =
    typeof voiceHintOrOpts === "string"
      ? { voiceHint: voiceHintOrOpts }
      : (voiceHintOrOpts ?? {});
  const baseLang = (language ?? "my").split("-")[0].toLowerCase();
  const moveList = legalMoves.slice(0, 64).join(", ");
  const voiceLine =
    opts.voiceHint && opts.voiceHint.trim()
      ? `Speaker profile: ${opts.voiceHint.trim().slice(0, 500)}`
      : "";
  const refLine = opts.hasReferenceAudio
    ? `Two audio clips are attached. The FIRST audio clip is this speaker's personal voice enrollment sample where they say: "${(opts.referencePhrase ?? "မြင်း f3 ကို၊ နိုင် e4 ကို၊ ဘုရင် e1 ကနေ e2၊ မိဖုရား d5 ဖမ်း၊ ဆင် c4၊ ကျီ d1").slice(0, 200)}". Listen closely to their voice, tone, accent, and how they pronounce each chess piece in the FIRST clip. Then transcribe and decode ONLY the SECOND audio clip.`
    : "";

  return [
    "You are an ultra-precise Burmese & English chess voice-command listener.",
    refLine,
    baseLang === "my"
      ? "The speaker is saying a chess move in Burmese (Myanmar Unicode), Burmese-accented phonetic English, mixed Bamarlish, or English."
      : `The speaker is saying a chess move (primary language: "${baseLang || "en"}"), possibly using Burmese phonetic piece names.`,
    "PRIMARY BURMESE PIECES (recognize BOTH native Burmese pronunciation and English-style pronunciation): ဘုရင် (say: 'ba-yin' / 'bayin') = King (K); မိဖုရား (say: 'mi-ba-ya' / 'mibaya' / 'me-ba-ya') = Queen (Q); ကျီ (say: 'kyi' / 'chi' / 'kyee', also လှေ) = Rook (R); ဆင် (say: 'sin' / 'hsin') = Bishop (B); မြင်း (say: 'myin' / 'min' / 'mean') = Knight (N); နိုင် (say: 'nai' / 'naing', also စစ်သား) = Pawn (no piece letter).",
    "PRIMARY CONNECTORS & COMMAND PATTERNS: ကို ('go'/'ko' = to), ကနေ ('ga-nay'/'ka-nay' = from), ဖမ်း ('phan'/'fan' = takes/captures 'x').",
    "EXACT REFERENCE EXAMPLES: 'မြင်း f3 ကို' ('myin eff three go') -> Nf3; 'နိုင် e4 ကို' ('nai ee four go') -> e4; 'ဘုရင် e1 ကနေ e2' ('ba-yin ee one ga-nay ee two') -> Ke2; 'မိဖုရား d5 ဖမ်း' ('mi-ba-ya dee five phan') -> Qxd5; 'O-O' ('castle kingside') -> O-O.",
    "MULTI-ACCENT TOLERANCE: Speakers may have Yangon, Mandalay, regional Burmese, or English-influenced accents, or fast/relaxed delivery. Expect wide phonetic variation: 'myin' may sound like myee/min/mean/ming/nyin; 'ba-yin' like pa-yin/bar-yin/by-in/brian/buy-in; 'mi-ba-ya' like me-ba-yar/mi-pa-ya/mi-bya/mi-phu-ya; 'kyi' like chi/chee/key/gee/hle; 'sin' like hsin/seen/sen/thin/shin; 'nai' like nye/naing/nain; 'ga-nay' like ka-nay/gonna; 'go' like ko/gu; 'phan' like fan/fun/fahn; 'eff' like ap/af/up; 'three' like tree/free/sri. Always map these accent variants to the intended legal SAN move!",
    "CRITICAL DISAMBIGUATION RULES: Never drop the piece word! If you hear 'myin'/'min'/'မြင်း' + 'f3', output Nf3 (NOT pawn f3). If you hear 'sin'/'ဆင်' + square, output Bishop (B). If you hear 'kyi'/'chi'/'ကျီ' + square, output Rook (R) (do NOT confuse 'kyi' with file 'g'). If you hear 'ba-yin'/'ဘုရင်' + squares, output King (K) (do NOT confuse 'ba-yin' with file 'b'). If you hear 'mi-ba-ya'/'မိဖုရား' + square, output Queen (Q). Only output a bare pawn move (e.g. e4) if the speaker said 'နိုင်'/'nai'/'pawn' or ONLY a square with no piece word.",
    `Legal moves on the board right now (canonical SAN): ${moveList}.`,
    voiceLine,
    'Return ONLY a JSON object: {"transcript": string, "move": string | null, "confidence": "high" | "medium" | "low", "alternatives": string[]}.',
    'Set "transcript" to the exact verbatim words spoken in the live clip (Myanmar Unicode for Burmese piece/connector words + Latin for squares like f3, e4, e1, e2, d5, O-O; empty string if silent/noise).',
    'Set "move" to the EXACT matching SAN string from the legal moves list above if the speaker clearly intended a legal chess move, or null if silent, unclear, or not a move.',
    'Set "confidence" to "high" when clear, "medium" when slightly ambiguous (e.g. soft piece name where a pawn move to the same square is also legal), or "low" when noisy/uncertain.',
    'Set "alternatives" to up to 2 plausible runner-up SAN moves from the legal moves list (empty array if unambiguous).',
  ]
    .filter(Boolean)
    .join(" ");
}

function matchLegalSan(rawMove: string, legalMoves: string[]): string | null {
  const trimmed = rawMove.trim();
  if (!trimmed) return null;
  return (
    legalMoves.find((m) => m === trimmed) ??
    legalMoves.find((m) => m.toLowerCase() === trimmed.toLowerCase()) ??
    legalMoves.find(
      (m) =>
        m.replace(/[+#]/g, "").toLowerCase() ===
        trimmed.replace(/[+#]/g, "").toLowerCase(),
    ) ??
    null
  );
}

/**
 * Parse and validate Gemini's JSON move-transcription output against the live
 * board's legal SAN moves so an illegal move can never slip through.
 */
export function parseGeminiMoveResponse(
  rawText: string,
  legalMoves: string[],
): {
  transcript: string;
  move: string | null;
  confidence: MoveConfidence;
  alternatives: string[];
} | null {
  const trimmed = (rawText ?? "").trim();
  if (!trimmed) return null;

  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: {
    transcript?: unknown;
    move?: unknown;
    confidence?: unknown;
    alternatives?: unknown;
  };
  try {
    parsed = JSON.parse(cleaned) as typeof parsed;
  } catch {
    return null;
  }

  const transcript =
    typeof parsed.transcript === "string" ? parsed.transcript.trim() : "";
  const rawMove =
    typeof parsed.move === "string" ? parsed.move.trim() : "";
  const move = rawMove ? matchLegalSan(rawMove, legalMoves) : null;

  const rawConfidence =
    typeof parsed.confidence === "string"
      ? parsed.confidence.toLowerCase().trim()
      : "";
  const confidence: MoveConfidence =
    rawConfidence === "high" ||
    rawConfidence === "medium" ||
    rawConfidence === "low"
      ? rawConfidence
      : move
        ? "high"
        : "low";

  const alternatives: string[] = [];
  if (Array.isArray(parsed.alternatives)) {
    for (const item of parsed.alternatives) {
      if (typeof item !== "string") continue;
      const canonical = matchLegalSan(item, legalMoves);
      if (canonical && canonical !== move && !alternatives.includes(canonical)) {
        alternatives.push(canonical);
        if (alternatives.length >= 2) break;
      }
    }
  }

  return { transcript, move, confidence, alternatives };
}

export type DualEngineInput = {
  gemini: {
    text: string;
    move: string | null;
    confidence: MoveConfidence;
    alternatives: string[];
  } | null;
  elevenlabs: {
    text: string;
    parsedMove: string | null;
  } | null;
};

export type DualEngineResult = {
  text: string;
  move: string | null;
  confidence: MoveConfidence;
  alternatives: string[];
  provider: string;
};

/**
 * Fuse parallel Gemini (audio-direct + legal moves) and ElevenLabs Scribe
 * results into a single consensus decision with confidence & 1-tap alternatives.
 */
export function fuseDualEngineMoves(
  input: DualEngineInput,
): DualEngineResult | null {
  const { gemini, elevenlabs } = input;

  if (gemini && (gemini.move || gemini.text)) {
    const alts = [...gemini.alternatives];
    let confidence: MoveConfidence = gemini.confidence;
    let provider = "gemini";

    if (elevenlabs?.parsedMove) {
      if (gemini.move && elevenlabs.parsedMove === gemini.move) {
        confidence = "high";
        provider = "gemini+elevenlabs";
      } else if (gemini.move && elevenlabs.parsedMove !== gemini.move) {
        if (!alts.includes(elevenlabs.parsedMove)) {
          alts.unshift(elevenlabs.parsedMove);
        }
        const geminiIsPawn = /^[a-h][1-8]/.test(gemini.move);
        const elevenIsPiece = /^[KQRBN]/.test(elevenlabs.parsedMove);
        if (geminiIsPawn && elevenIsPiece) {
          confidence = "medium";
        }
      } else if (!gemini.move) {
        return {
          text: elevenlabs.text || gemini.text,
          move: elevenlabs.parsedMove,
          confidence: "medium",
          alternatives: alts.slice(0, 2),
          provider: "elevenlabs",
        };
      }
    }

    return {
      text: gemini.text || elevenlabs?.text || gemini.move || "",
      move: gemini.move,
      confidence,
      alternatives: alts.slice(0, 2),
      provider,
    };
  }

  if (elevenlabs && (elevenlabs.parsedMove || elevenlabs.text)) {
    return {
      text: elevenlabs.text,
      move: elevenlabs.parsedMove,
      confidence: elevenlabs.parsedMove ? "medium" : "low",
      alternatives: [],
      provider: "elevenlabs",
    };
  }

  return null;
}

const ELEVENLABS_LANG_CODES: Record<string, string> = {
  my: "mya",
  en: "eng",
  ko: "kor",
  ja: "jpn",
  ar: "ara",
  zh: "zho",
  es: "spa",
  fr: "fra",
  de: "deu",
  it: "ita",
  pt: "por",
};

/**
 * Map BCP-47 / ISO-639-1 language codes to ElevenLabs Scribe ISO-639-3 codes.
 */
export function toElevenLabsLanguageCode(language?: string): string {
  const baseLang = (language ?? "my").split("-")[0].toLowerCase();
  return ELEVENLABS_LANG_CODES[baseLang] ?? "eng";
}
