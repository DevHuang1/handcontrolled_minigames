import { describe, expect, it } from "vitest";
import {
  detectScriptLanguage,
  hasChessNotationOnly,
  hasRepetitionLoop,
  isGarbledMyanmarScript,
  isNoSpeechTranscript,
  looksLikeBurmese,
  normalizeBurmeseTranscript,
} from "./burmese";

describe("looksLikeBurmese", () => {
  it("accepts clean Myanmar script output", () => {
    expect(looksLikeBurmese("မြင်း f3 ကို")).toBe(true);
    expect(looksLikeBurmese("ဒီအခြေအနေမှာ ဘယ်လိုရွှေ့သင့်လဲ")).toBe(true);
  });

  it("accepts short chess tokens with no Myanmar script", () => {
    expect(looksLikeBurmese("O-O")).toBe(true);
    expect(looksLikeBurmese("e4")).toBe(true);
    expect(looksLikeBurmese("Nf3")).toBe(true);
  });

  it("rejects wrong-script hallucination from Burmese misdetection", () => {
    expect(looksLikeBurmese("ทีชีนี่มาบลูชวิติลี")).toBe(false); // Thai
    expect(looksLikeBurmese("तिची निमा बलुश्वे ते ले")).toBe(false); // Devanagari
    expect(looksLikeBurmese("澳三素及")).toBe(false); // Han
    expect(looksLikeBurmese("He left three.")).toBe(false); // English
    expect(looksLikeBurmese("")).toBe(false);
  });

  it("rejects replacement-character soup", () => {
    expect(looksLikeBurmese("\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD")).toBe(
      false,
    );
    expect(looksLikeBurmese("မင်းး်က်က််််က")).toBe(false);
  });

  it("rejects Myanmar combining-mark diacritic soup and repetition loops", () => {
    expect(looksLikeBurmese(" းေှယ််က််း််််် ")).toBe(false);
    expect(isGarbledMyanmarScript(" းေှယ််က််း််််် ")).toBe(true);
    expect(looksLikeBurmese("ကို ကို ကို ကို ကို")).toBe(false);
    expect(hasRepetitionLoop("ကို ကို ကို ကို ကို")).toBe(true);
  });

  it("rejects mixed foreign-script hallucination with stray Myanmar chars", () => {
    expect(looksLikeBurmese("ทีชีนี่มาบลูชวิติลี က")).toBe(false);
  });

  it("rejects English chess words on a Burmese-labeled flow", () => {
    expect(looksLikeBurmese("knight f3")).toBe(false);
  });
});

describe("normalizeBurmeseTranscript", () => {
  it("strips audio-event tags, zero-width chars, and fixes punctuation spacing", () => {
    expect(
      normalizeBurmeseTranscript("[pause] မြင်း\u200B f3 ကို ။ (background noise)"),
    ).toBe("မြင်း f3 ကို။");
  });

  it("canonicalizes out-of-order Myanmar combining marks", () => {
    // Dot-below + asat in either input order normalizes to the same NFC string.
    expect(normalizeBurmeseTranscript("ဆင\u103A\u1037")).toBe(
      normalizeBurmeseTranscript("ဆင\u1037\u103A"),
    );
    expect(normalizeBurmeseTranscript("ရ\u103E\u103D\u1031\u1037")).toBe(
      normalizeBurmeseTranscript("ရ\u103D\u103E\u1031\u1037"),
    );
  });

  it("returns empty string when only audio-event tags are present", () => {
    expect(normalizeBurmeseTranscript("[pause] (music)")).toBe("");
  });
});

describe("detectScriptLanguage", () => {
  it("detects Burmese vs English script", () => {
    expect(detectScriptLanguage("မြင်း f3 ကို")).toBe("my");
    expect(detectScriptLanguage("Play Nf3 to develop your knight.")).toBe("en");
  });
});

describe("isNoSpeechTranscript", () => {
  it("recognizes silence markers from every provider", () => {
    expect(isNoSpeechTranscript("[pause]")).toBe(true);
    expect(isNoSpeechTranscript("Okay.")).toBe(true);
    expect(isNoSpeechTranscript("Thank you.")).toBe(true);
    expect(isNoSpeechTranscript("...")).toBe(true);
    expect(isNoSpeechTranscript("")).toBe(true);
  });

  it("does not mistake chess moves or Burmese speech for silence", () => {
    expect(isNoSpeechTranscript("e4")).toBe(false);
    expect(isNoSpeechTranscript("Nf3")).toBe(false);
    expect(isNoSpeechTranscript("O-O")).toBe(false);
    expect(isNoSpeechTranscript("မြင်း f3 ကို")).toBe(false);
  });

  it("does not classify arbitrary prose as silence", () => {
    expect(isNoSpeechTranscript("He left three.")).toBe(false);
  });
});

describe("hasChessNotationOnly", () => {
  it("matches castling and algebraic moves", () => {
    expect(hasChessNotationOnly("O-O")).toBe(true);
    expect(hasChessNotationOnly("O-O-O")).toBe(true);
    expect(hasChessNotationOnly("0-0")).toBe(true);
    expect(hasChessNotationOnly("O O")).toBe(true);
    expect(hasChessNotationOnly("e4")).toBe(true);
    expect(hasChessNotationOnly("Nf3")).toBe(true);
    expect(hasChessNotationOnly("Qxd5")).toBe(true);
    expect(hasChessNotationOnly("exd5")).toBe(true);
  });

  it("rejects prose", () => {
    expect(hasChessNotationOnly("knight to f3")).toBe(false);
    expect(hasChessNotationOnly("what should I play")).toBe(false);
  });
});
