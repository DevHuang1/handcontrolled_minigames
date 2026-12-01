/**
 * Pure translation prompt & cleanup helpers shared by `/api/translate` and
 * unit tests.
 *
 * Designed for bidirectional English <-> Burmese (Myanmar Unicode) translation
 * with chess-domain awareness: algebraic notation (e4, Nf3, Qxd5, O-O), FEN
 * strings, and numeric evaluations stay intact while prose uses natural
 * Burmese Unicode and authentic Burmese chess piece terminology.
 */

import { detectScriptLanguage } from "./burmese";

export type TranslationLanguage = "en" | "my";
export type TranslationDomain = "chess" | "general";

export const MAX_TRANSLATE_CHARS = 4000;

/**
 * Pick the target language automatically when the caller does not specify one:
 * Burmese input -> English, English/other input -> Burmese.
 */
export function resolveTranslationLanguages(
  text: string,
  requestedTarget?: string,
): { sourceLang: TranslationLanguage; targetLang: TranslationLanguage } {
  const sourceLang = detectScriptLanguage(text);
  const normalizedTarget = requestedTarget?.trim().toLowerCase();
  if (normalizedTarget === "my" || normalizedTarget === "en") {
    return { sourceLang, targetLang: normalizedTarget };
  }
  return {
    sourceLang,
    targetLang: sourceLang === "my" ? "en" : "my",
  };
}

/**
 * Build the system + user prompts for translating between English and Burmese.
 */
export function buildTranslationPrompt(params: {
  text: string;
  targetLang: TranslationLanguage;
  domain?: TranslationDomain;
}): { systemContent: string; userContent: string } {
  const { text, targetLang, domain = "chess" } = params;

  const chessRules =
    domain === "chess"
      ? [
          "Preserve all chess algebraic notation, square names, move sequences, FEN strings, and numeric evaluations exactly as written (e.g. e4, Nf3, Qxd5, O-O, O-O-O, +1.5).",
          targetLang === "my"
            ? "Use natural Burmese chess piece terminology: King = ဘုရင်, Queen = မိဖုရား, Rook = ကျီ or လှေ, Bishop = ဆင်, Knight = မြင်း, Pawn = နိုင် or စစ်သား."
            : "Map Burmese chess piece terms accurately to standard English chess terms: ဘုရင် = King, မိဖုရား/ဘုရင်မ = Queen, ကျီ/လှေ = Rook, ဆင် = Bishop, မြင်း = Knight, နိုင်/စစ်သား = Pawn.",
        ].join(" ")
      : "";

  const systemContent =
    targetLang === "my"
      ? [
          "You are an expert English-to-Burmese translator.",
          "Translate the user's text into natural, clear, idiomatic Burmese Unicode (never Zawgyi).",
          chessRules,
          "Preserve paragraph breaks and bullet formatting.",
          "Return ONLY the Burmese translation — no preamble, no explanations, no quotes, and no hidden reasoning.",
        ]
          .filter(Boolean)
          .join(" ")
      : [
          "You are an expert Burmese-to-English translator.",
          "Translate the user's Burmese text into clear, natural English.",
          chessRules,
          "Preserve paragraph breaks and bullet formatting.",
          "Return ONLY the English translation — no preamble, no explanations, no quotes, and no hidden reasoning.",
        ]
          .filter(Boolean)
          .join(" ");

  return {
    systemContent,
    userContent: text.trim(),
  };
}

/**
 * Strip stray reasoning tags, markdown fences, or meta-prefixes that some LLMs
 * occasionally wrap around a translation.
 */
export function cleanTranslationOutput(raw: string): string {
  let text = (raw ?? "").trim();
  // Strip <think>...</think> blocks from reasoning models.
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Strip wrapping code fences if the model emitted them.
  const fenceMatch = text.match(/^```(?:\w+)?\n([\s\S]*?)\n```$/);
  if (fenceMatch) text = fenceMatch[1].trim();
  // Strip common prefix labels like "Translation:" or "Burmese:".
  text = text.replace(/^(?:translation|burmese|english)\s*:\s*/i, "").trim();
  return text.normalize("NFC");
}
