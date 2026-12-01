import { describe, expect, it } from "vitest";
import {
  buildTranslationPrompt,
  cleanTranslationOutput,
  resolveTranslationLanguages,
} from "./translate";

describe("resolveTranslationLanguages", () => {
  it("auto-detects Burmese input and defaults target to English", () => {
    expect(resolveTranslationLanguages("မြင်း f3 ကို ရွှေ့ပါ")).toEqual({
      sourceLang: "my",
      targetLang: "en",
    });
  });

  it("auto-detects English input and defaults target to Burmese", () => {
    expect(resolveTranslationLanguages("Develop your knight to f3.")).toEqual({
      sourceLang: "en",
      targetLang: "my",
    });
  });

  it("respects an explicit target language override", () => {
    expect(resolveTranslationLanguages("Play Nf3.", "my")).toEqual({
      sourceLang: "en",
      targetLang: "my",
    });
    expect(resolveTranslationLanguages("မြင်း f3 ကို", "en")).toEqual({
      sourceLang: "my",
      targetLang: "en",
    });
  });
});

describe("buildTranslationPrompt", () => {
  it("includes chess notation preservation and Burmese piece terminology for EN -> MY", () => {
    const prompt = buildTranslationPrompt({
      text: "Play Nf3 and castle kingside (O-O).",
      targetLang: "my",
      domain: "chess",
    });
    expect(prompt.systemContent).toContain("Burmese Unicode");
    expect(prompt.systemContent).toContain("Nf3");
    expect(prompt.systemContent).toContain("မြင်း");
    expect(prompt.userContent).toBe("Play Nf3 and castle kingside (O-O).");
  });

  it("maps Burmese piece terms back to English for MY -> EN", () => {
    const prompt = buildTranslationPrompt({
      text: "မိဖုရား d5 ဖမ်း",
      targetLang: "en",
      domain: "chess",
    });
    expect(prompt.systemContent).toContain("Burmese-to-English");
    expect(prompt.systemContent).toContain("မိဖုရား");
    expect(prompt.userContent).toBe("မိဖုရား d5 ဖမ်း");
  });
});

describe("cleanTranslationOutput", () => {
  it("strips reasoning tags, code fences, and label prefixes", () => {
    expect(
      cleanTranslationOutput("<think>hmm</think>\nTranslation: မြင်းကို f3 သို့ ရွှေ့ပါ။"),
    ).toBe("မြင်းကို f3 သို့ ရွှေ့ပါ။");
    expect(cleanTranslationOutput("```text\nMove knight to f3.\n```")).toBe(
      "Move knight to f3.",
    );
  });
});
