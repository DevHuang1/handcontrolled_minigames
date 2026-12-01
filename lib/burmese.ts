/**
 * Pure helpers for normalizing, validating, and classifying Burmese (`my`)
 * speech transcriptions.
 *
 * Whisper-family engines (the local CT2 fine-tune, Groq's Whisper, and even
 * cloud tiers) can "succeed" with HTTP 200 while returning text that is
 * useless for a Burmese flow: replacement-character soup (`\uFFFD`), diacritic
 * soup (runaway Myanmar virama/asat `်` or visarga `း`), repeated-token
 * hallucination loops, a wrong script (Thai, Devanagari, Han), or English
 * hallucination. Gating on clean Myanmar Unicode (plus short chess tokens)
 * lets `/api/transcribe` skip an unusable tier and fall through to the next
 * provider.
 *
 * Pure module — no Next/server imports — so vitest can exercise it directly.
 */

/** Myanmar script + extensions (Myanmar, Tai Laing, Myanmar Extended-B). */
export const MYANMAR_BLOCK = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

/** Global regex matching individual Myanmar codepoints. */
const MYANMAR_CHAR_RE = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/g;

/** Myanmar base consonants + independent vowels + digits (non-combining). */
const MYANMAR_BASE_CHAR_RE = /[\u1000-\u102A\u103F-\u1049\u1050-\u1055]/g;

/** Myanmar combining marks / diacritics (vowel signs, medials, asat, tone marks). */
const MYANMAR_COMBINING_RE = /[\u102B-\u103E\u1056-\u1059\u105E-\u1060\u1062-\u1064\u1067-\u106D\u1071-\u1074\u1082-\u108D\u108F]/g;

/**
 * 6+ consecutive Myanmar combining marks is impossible in valid Burmese
 * (a valid syllable like ရွှေ့ can have up to 4–5 distinct combining marks:
 * medials + vowel sign + tone mark).
 */
const RUNAWAY_COMBINING_RE = /[\u102B-\u103E]{6,}/;

/** 2+ consecutive identical asat/visarga/dot-below/virama marks (impossible in valid Burmese). */
const IMPOSSIBLE_REPEAT_MARK_RE = /([\u103A\u1038\u1037\u1039])\1+/;

/** Non-Burmese, non-Latin scripts that indicate wrong-language STT output. */
const FOREIGN_SCRIPT_RE =
  /[\u0E00-\u0E7F\u0900-\u097F\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF\u0400-\u04FF]/g;

/** U+FFFD replacement character — the tell-tale of a garbage decode. */
const REPLACEMENT_RE = /\uFFFD/g;

/**
 * Audio-event annotations that cloud STT engines (especially ElevenLabs Scribe
 * and Whisper) inject around non-speech audio, e.g. "[pause]", "(music)".
 */
const AUDIO_EVENT_TAG_RE =
  /[\[(]\s*(?:pause|silence|music|applause|laughter|laughing|cough|coughing|sigh|breathing|breath|background noise|noise|inaudible|unintelligible|crosstalk|static|clicking)\s*[\])]/gi;

/** Zero-width characters that occasionally leak from STT tokenizers. */
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;

/**
 * True when the text is pure standard chess notation the speech parser
 * accepts without any Myanmar script (e.g. "O-O", "Nf3", "e4").
 */
export function hasChessNotationOnly(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^(?:O[\s-]*O(?:[\s-]*O)?|0[\s-]*0(?:[\s-]*0)?)$/i.test(t)) return true;
  return (
    t.length <= 12 &&
    /^[O0-8a-hKQRBNx+#=\s-]+$/i.test(t) &&
    /[a-h]/.test(t)
  );
}

/**
 * Silence/filler transcripts that cloud engines routinely return for an
 * empty microphone clip (`"[pause]"` from ElevenLabs, `"Okay."` or
 * `"Thank you."` from Whisper). They carry no Burmese content, but they are
 * not provider failures either: the user simply did not say anything.
 */
const NO_SPEECH_MARKERS = new Set([
  "pause",
  "silence",
  "no speech",
  "inaudible",
  "music",
  "applause",
  "background noise",
  "okay",
  "ok",
  "thank you",
  "thank you very much",
  "thank you for watching",
  "thanks",
  "thanks for watching",
  "please subscribe",
  "subtitles by",
  "bye",
  "goodbye",
  "hello",
  "hi",
  "you",
  "yeah",
  "yes",
  "no",
  "uh",
  "um",
  "hmm",
  "mm",
  "ah",
  "oh",
]);

function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Canonicalize common non-standard Myanmar combining-mark orders emitted by
 * keyboards and STT decoders (e.g. NFC + medial order: ya/ra before wa/ha).
 */
export function normalizeMyanmarCombining(text: string): string {
  if (!text) return "";
  return text
    .normalize("NFC")
    .replace(/\u103E([\u103B\u103C\u103D])/g, "$1\u103E")
    .replace(/\u103D([\u103B\u103C])/g, "$1\u103D");
}

/**
 * Clean a Burmese STT transcript before validation, display, or move parsing:
 * - NFC + Myanmar combining-order normalization
 * - Strip injected audio-event tags like "[pause]" or "(background noise)"
 * - Strip zero-width characters
 * - Collapse stray duplicate spaces and fix spacing around Myanmar punctuation
 */
export function normalizeBurmeseTranscript(text: string): string {
  if (!text) return "";
  let cleaned = normalizeMyanmarCombining(text);
  cleaned = cleaned.replace(AUDIO_EVENT_TAG_RE, " ");
  cleaned = cleaned.replace(ZERO_WIDTH_RE, "");
  // Remove spaces immediately before Myanmar sentence punctuation (၊ ။).
  cleaned = cleaned.replace(/\s+([၊။])/g, "$1");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return cleaned;
}

/**
 * Detect Whisper-style repetition loops (e.g. the same word or short phrase
 * repeated 4+ times consecutively).
 */
export function hasRepetitionLoop(text: string): boolean {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 4) return false;

  let run = 1;
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i] === tokens[i - 1]) {
      run += 1;
      if (run >= 4) return true;
    } else {
      run = 1;
    }
  }
  return false;
}

/**
 * True when a Myanmar-script string is garbled diacritic soup rather than
 * valid Burmese words (e.g. Whisper emitting `းေှယ််က််း်််််`).
 */
export function isGarbledMyanmarScript(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return true;

  if (IMPOSSIBLE_REPEAT_MARK_RE.test(t)) return true;
  if (RUNAWAY_COMBINING_RE.test(t)) return true;

  const myanmarCount = (t.match(MYANMAR_CHAR_RE) ?? []).length;
  if (myanmarCount === 0) return false;

  const baseCount = (t.match(MYANMAR_BASE_CHAR_RE) ?? []).length;
  const combiningCount = (t.match(MYANMAR_COMBINING_RE) ?? []).length;

  // Real Burmese text always has base consonants/digits carrying the marks.
  if (myanmarCount >= 4 && baseCount === 0) return true;
  if (myanmarCount >= 6 && combiningCount / myanmarCount > 0.65) return true;

  return false;
}

/**
 * True when a tier returned a silence/filler marker rather than speech.
 * Used by the transcription route to tell "the user said nothing" apart from
 * "the provider returned the wrong language/script", so a silent clip can
 * fail fast with a helpful message instead of walking every provider.
 */
export function isNoSpeechTranscript(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return true;
  if (MYANMAR_BLOCK.test(t)) return false;
  if (hasChessNotationOnly(t)) return false;
  // Punctuation/symbol-only output ("...", "[pause]" normalizes to "pause").
  if (!/[\p{L}\p{N}]/u.test(t)) return true;
  return NO_SPEECH_MARKERS.has(normalizeTranscript(t));
}

/**
 * Accept a Burmese-tier result only when it plausibly contains clean Burmese
 * content. Rejects wrong-script hallucination, replacement-char soup,
 * diacritic soup, and repetition loops even when the provider returned HTTP 200.
 */
export function looksLikeBurmese(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;

  // Replacement-character soup means the model decoded gibberish; a clean
  // transcript (from any engine) never contains more than a couple.
  const replacementCount = (t.match(REPLACEMENT_RE) ?? []).length;
  if (replacementCount > 4 || replacementCount / t.length > 0.1) return false;

  if (hasRepetitionLoop(t)) return false;

  const myanmarCount = (t.match(MYANMAR_CHAR_RE) ?? []).length;
  if (myanmarCount > 0) {
    if (isGarbledMyanmarScript(t)) return false;
    // Reject mixed wrong-script hallucinations where Thai/Han/Devanagari
    // outnumbers Myanmar characters.
    const foreignCount = (t.match(FOREIGN_SCRIPT_RE) ?? []).length;
    if (foreignCount > myanmarCount) return false;
    return true;
  }

  if (t.length <= 3) return true; // "e4", "O-O", "Nf3"
  return hasChessNotationOnly(t);
}

/**
 * Detect whether a string is primarily Burmese (Myanmar Unicode) or English.
 */
export function detectScriptLanguage(text: string): "my" | "en" {
  return MYANMAR_BLOCK.test(text) ? "my" : "en";
}
