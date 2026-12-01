import { describe, expect, it } from "vitest";
import {
  BURMESE_STT_PROMPT,
  ENGLISH_CHESS_STT_PROMPT,
  GROQ_MAX_PROMPT_CHARS,
  buildGeminiMoveJsonPrompt,
  buildGeminiTranscribePrompt,
  buildWhisperPrompt,
  fuseDualEngineMoves,
  parseGeminiMoveResponse,
  toElevenLabsLanguageCode,
} from "./transcribeConfig";

describe("transcribeConfig", () => {
  it("keeps Whisper decoder prompts safely within Groq's 896-character limit", () => {
    expect(BURMESE_STT_PROMPT.length).toBeLessThanOrEqual(GROQ_MAX_PROMPT_CHARS);
    expect(ENGLISH_CHESS_STT_PROMPT.length).toBeLessThanOrEqual(GROQ_MAX_PROMPT_CHARS);
    for (const lang of ["my", "en", "ko", "ja", "ar", "zh"]) {
      const prompt = buildWhisperPrompt(lang, "move");
      expect(prompt).toBeTruthy();
      expect((prompt ?? "").length).toBeLessThanOrEqual(GROQ_MAX_PROMPT_CHARS);
    }
  });

  it("builds language-aware Gemini prompts for Burmese and English phonetics", () => {
    const myPrompt = buildGeminiTranscribePrompt("my", "move");
    const enPrompt = buildGeminiTranscribePrompt("en-US", "move");
    expect(myPrompt).toContain("Myanmar Unicode");
    expect(enPrompt).toContain("myin");
    expect(enPrompt).toContain("squares a1-h8");
  });

  it("builds a legal-move-aware JSON prompt with optional voice enrollment reference", () => {
    const legalMoves = ["e4", "d4", "f3", "Nf3", "Nc3", "Bc4", "O-O"];
    const prompt = buildGeminiMoveJsonPrompt("my", legalMoves, {
      voiceHint: "Colloquial Burmese",
      hasReferenceAudio: true,
      referencePhrase: "မြင်း f3၊ ဆင် c4",
    });
    expect(prompt).toContain("Nf3");
    expect(prompt).toContain("မြင်း");
    expect(prompt).toContain("Colloquial Burmese");
    expect(prompt).toContain("FIRST audio clip");
    expect(prompt).toContain("SECOND audio clip");

    expect(
      parseGeminiMoveResponse(
        '{"transcript":"မြင်း f3 ကို","move":"Nf3","confidence":"high","alternatives":["f3","Nc3","Nf5"]}',
        legalMoves,
      ),
    ).toEqual({
      transcript: "မြင်း f3 ကို",
      move: "Nf3",
      confidence: "high",
      alternatives: ["f3", "Nc3"],
    });

    // Rejects hallucinated illegal moves while keeping transcript.
    expect(
      parseGeminiMoveResponse(
        '```json\n{"transcript":"မြင်း f5","move":"Nf5","confidence":"medium","alternatives":[]}\n```',
        legalMoves,
      ),
    ).toEqual({
      transcript: "မြင်း f5",
      move: null,
      confidence: "medium",
      alternatives: [],
    });
  });

  it("fuses parallel Gemini and ElevenLabs results with confidence boosting and pawn-vs-piece gating", () => {
    // Agreement boosts medium -> high
    expect(
      fuseDualEngineMoves({
        gemini: { text: "မြင်း f3", move: "Nf3", confidence: "medium", alternatives: [] },
        elevenlabs: { text: "မြင်း f3 ကို", parsedMove: "Nf3" },
      }),
    ).toEqual({
      text: "မြင်း f3",
      move: "Nf3",
      confidence: "high",
      alternatives: [],
      provider: "gemini+elevenlabs",
    });

    // Disagreement where Gemini picked pawn f3 while ElevenLabs heard piece Nf3
    // gates confidence to medium and surfaces Nf3 as a 1-tap alternative!
    expect(
      fuseDualEngineMoves({
        gemini: { text: "f3", move: "f3", confidence: "high", alternatives: [] },
        elevenlabs: { text: "မြင်း f3", parsedMove: "Nf3" },
      }),
    ).toEqual({
      text: "f3",
      move: "f3",
      confidence: "medium",
      alternatives: ["Nf3"],
      provider: "gemini",
    });
  });

  it("maps BCP-47 language codes to ElevenLabs ISO-639-3 codes", () => {
    expect(toElevenLabsLanguageCode("my-MM")).toBe("mya");
    expect(toElevenLabsLanguageCode("en-US")).toBe("eng");
    expect(toElevenLabsLanguageCode("ko-KR")).toBe("kor");
    expect(toElevenLabsLanguageCode("ja-JP")).toBe("jpn");
    expect(toElevenLabsLanguageCode("ar-SA")).toBe("ara");
    expect(toElevenLabsLanguageCode("zh-CN")).toBe("zho");
  });
});
