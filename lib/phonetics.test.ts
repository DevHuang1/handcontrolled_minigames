import { describe, expect, it } from "vitest";
import {
  chessPhoneticKey,
  expandGluedChessTokens,
  matchPhoneticPieceToken,
  normalizeUnicodeScripts,
  recoverMyanmarTokens,
  weightedPhoneticDistance,
} from "./phonetics";

describe("chessPhoneticKey & matchPhoneticPieceToken", () => {
  it("maps knight phonetic variants to the same skeleton", () => {
    expect(chessPhoneticKey("knight")).toBe(chessPhoneticKey("night"));
    expect(chessPhoneticKey("knight")).toBe(chessPhoneticKey("nite"));
    expect(chessPhoneticKey("knight")).toBe(chessPhoneticKey("knyt"));
    expect(matchPhoneticPieceToken("knyt")?.letter).toBe("N");
    expect(matchPhoneticPieceToken("nait")?.letter).toBe("N");
  });

  it("matches articulatory variants of bishop, queen, and Burmese pieces", () => {
    expect(matchPhoneticPieceToken("pishop")?.letter).toBe("B");
    expect(matchPhoneticPieceToken("vishop")?.letter).toBe("B");
    expect(matchPhoneticPieceToken("kween")?.letter).toBe("Q");
    expect(matchPhoneticPieceToken("miphuya")?.letter).toBe("Q");
    expect(matchPhoneticPieceToken("payin")?.letter).toBe("K");
    expect(weightedPhoneticDistance("BSP", "PSP")).toBeLessThan(0.5);
  });

  it("never coerces common conversational or non-piece chess words into pieces", () => {
    for (const word of ["mate", "check", "move", "line", "best", "good", "play", "from"]) {
      expect(matchPhoneticPieceToken(word)).toBeNull();
    }
  });
});

describe("expandGluedChessTokens", () => {
  it("splits glued piece+square and phonetic file+rank tokens", () => {
    expect(expandGluedChessTokens("myinf3go")).toBe("myin f3 go");
    expect(expandGluedChessTokens("knightf3")).toBe("knight f3");
    expect(expandGluedChessTokens("effthree")).toBe("f3");
    expect(expandGluedChessTokens("deefive")).toBe("d5");
    expect(expandGluedChessTokens("c4go")).toBe("c4 go");
  });

  it("does not split real English words ending in -one or -eight", () => {
    expect(expandGluedChessTokens("gone")).toBe("gone");
    expect(expandGluedChessTokens("done")).toBe("done");
    expect(expandGluedChessTokens("bone")).toBe("bone");
    expect(expandGluedChessTokens("height")).toBe("height");
  });
});

describe("recoverMyanmarTokens & normalizeUnicodeScripts", () => {
  it("normalizes Myanmar, fullwidth, and Arabic-Indic digits", () => {
    expect(normalizeUnicodeScripts("မြင်း f၃ Ｎｆ３ ٤")).toBe("မြင်း f3 nf3 4".replace("nf3", "Nf3"));
  });

  it("resolves 'အိတ်' contextually as 'h' before a rank and '8' after a file", () => {
    expect(recoverMyanmarTokens("စီ အိတ်")).toBe("c 8");
    expect(recoverMyanmarTokens("အိတ် လေး")).toBe("h 4");
    expect(recoverMyanmarTokens("အိတ် အိတ်")).toBe("h 8");
  });

  it("extracts glued Burmese square sounds without breaking ordinary compound words", () => {
    expect(recoverMyanmarTokens("မိဖုရားဒီငါးဖမ်း")).toBe("မိဖုရား d 5 ဖမ်း");
    expect(recoverMyanmarTokens("တစ်ခုခု")).toBe("တစ်ခုခု");
  });
});
