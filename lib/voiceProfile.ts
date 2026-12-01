/**
 * Personal voice & speaking-style profile for adapting STT to the exact way
 * the user talks.
 *
 * Stored locally in browser `localStorage` (no server storage, zero PII):
 *   - `speakingStyle`: colloquial Burmese, Bamarlish code-switching, fast/casual,
 *     soft voice, or a custom short description of how they talk.
 *   - `corrections`: learned `heard -> intended` phrase pairs taught whenever
 *     the user corrects a misheard transcript (e.g. "mean" -> "မြင်း").
 *
 * Pure helpers (`applyVoiceCorrections`, `formatVoiceProfileHint`) can be used
 * on both client and server and tested directly in Vitest.
 */

export type SpeakingStyleTag =
  | "colloquial-burmese"
  | "bamarlish"
  | "fast-casual"
  | "soft-voice";

export type VoiceCorrection = {
  heard: string;
  intended: string;
};

export type VoiceProfile = {
  styles: SpeakingStyleTag[];
  customNote: string;
  corrections: VoiceCorrection[];
};

export const VOICE_PROFILE_STORAGE_KEY = "sentio-voice-profile-v1";
const MAX_CORRECTIONS = 30;
const MAX_NOTE_CHARS = 180;

export const SPEAKING_STYLE_META: Record<
  SpeakingStyleTag,
  { label: string; promptHint: string }
> = {
  "colloquial-burmese": {
    label: "Colloquial (စကားပြော)",
    promptHint:
      "The speaker uses natural spoken/colloquial Burmese (စကားပြော, e.g. တယ်, ဘူး, လဲ, နော်, ပေါ့, အဲ့ဒါ, ဒီမှာ) — transcribe verbatim in spoken Burmese rather than formal literary Burmese (စာသံ).",
  },
  bamarlish: {
    label: "Burmese + English mix",
    promptHint:
      "The speaker frequently code-switches between Burmese and English (Bamarlish), mixing English chess/everyday words into Burmese sentences. Keep spoken English words in Latin script and Burmese words in Myanmar Unicode.",
  },
  "fast-casual": {
    label: "Fast / casual pace",
    promptHint:
      "The speaker talks quickly and casually with blended syllables and relaxed endings; listen carefully for elided particles and short chess squares.",
  },
  "soft-voice": {
    label: "Soft voice",
    promptHint:
      "The speaker speaks softly; pay extra attention to quiet consonant onsets and Burmese creaky-voice/glottal-stop finals.",
  },
};

export function defaultVoiceProfile(): VoiceProfile {
  return {
    styles: ["colloquial-burmese", "bamarlish"],
    customNote: "",
    corrections: [],
  };
}

export function loadVoiceProfile(): VoiceProfile {
  if (typeof window === "undefined") return defaultVoiceProfile();
  try {
    const raw = window.localStorage.getItem(VOICE_PROFILE_STORAGE_KEY);
    if (!raw) return defaultVoiceProfile();
    const parsed = JSON.parse(raw) as Partial<VoiceProfile>;
    const validStyles = (parsed.styles ?? []).filter(
      (s): s is SpeakingStyleTag => s in SPEAKING_STYLE_META,
    );
    const validCorrections = (parsed.corrections ?? [])
      .filter(
        (c): c is VoiceCorrection =>
          typeof c?.heard === "string" &&
          typeof c?.intended === "string" &&
          c.heard.trim().length > 0 &&
          c.intended.trim().length > 0,
      )
      .slice(0, MAX_CORRECTIONS);
    return {
      styles: validStyles,
      customNote:
        typeof parsed.customNote === "string"
          ? parsed.customNote.slice(0, MAX_NOTE_CHARS)
          : "",
      corrections: validCorrections,
    };
  } catch {
    return defaultVoiceProfile();
  }
}

export function saveVoiceProfile(profile: VoiceProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      VOICE_PROFILE_STORAGE_KEY,
      JSON.stringify({
        styles: profile.styles,
        customNote: profile.customNote.slice(0, MAX_NOTE_CHARS),
        corrections: profile.corrections.slice(0, MAX_CORRECTIONS),
      }),
    );
  } catch {
    // Storage unavailable; profile stays in-memory.
  }
}

/**
 * Add or update a learned `heard -> intended` pronunciation correction.
 */
export function upsertVoiceCorrection(
  profile: VoiceProfile,
  heard: string,
  intended: string,
): VoiceProfile {
  const h = heard.trim();
  const i = intended.trim();
  if (!h || !i || h.toLowerCase() === i.toLowerCase()) return profile;

  const filtered = profile.corrections.filter(
    (c) => c.heard.toLowerCase() !== h.toLowerCase(),
  );
  return {
    ...profile,
    corrections: [{ heard: h, intended: i }, ...filtered].slice(
      0,
      MAX_CORRECTIONS,
    ),
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Deterministically apply the user's learned pronunciation corrections to a
 * fresh transcript (longest phrases first so multi-word fixes win).
 */
export function applyVoiceCorrections(
  text: string,
  corrections: readonly VoiceCorrection[],
): string {
  if (!text || corrections.length === 0) return text;

  const sorted = [...corrections]
    .filter((c) => c.heard.trim() && c.intended.trim())
    .sort((a, b) => b.heard.trim().length - a.heard.trim().length);

  let result = text;
  for (const { heard, intended } of sorted) {
    const h = heard.trim();
    const isLatin = /^[a-z0-9\s'-]+$/i.test(h);
    if (isLatin) {
      result = result.replace(
        new RegExp(`\\b${escapeRegExp(h)}\\b`, "gi"),
        intended.trim(),
      );
    } else {
      result = result.split(h).join(intended.trim());
    }
  }
  return result.replace(/\s+/g, " ").trim();
}

/**
 * Format the user's speaking style and custom vocabulary into a compact prompt
 * hint sent to `/api/transcribe` (for Gemini & Whisper conditioning).
 */
export function formatVoiceProfileHint(profile: VoiceProfile): string {
  const parts: string[] = [];
  for (const style of profile.styles) {
    const meta = SPEAKING_STYLE_META[style];
    if (meta) parts.push(meta.promptHint);
  }
  const note = profile.customNote.trim();
  if (note) {
    parts.push(`Speaker note: ${note}`);
  }
  if (profile.corrections.length > 0) {
    const vocab = profile.corrections
      .slice(0, 12)
      .map((c) => `"${c.heard}" -> "${c.intended}"`)
      .join(", ");
    parts.push(`User pronunciation habits: ${vocab}.`);
  }
  return parts.join(" ");
}
