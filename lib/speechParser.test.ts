import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { parseChessMove, parseChessMoveAlternatives } from "./speechParser";

function parse(text: string, lang = "en", chess = new Chess()) {
  return parseChessMove(text, lang, chess);
}

describe("parseChessMove", () => {
  it("parses a standard English piece move against the live board", () => {
    expect(parse("knight f3")).toBe("Nf3");
  });

  it("parses a pawn destination and compact coordinate notation", () => {
    expect(parse("pawn to e4")).toBe("e4");
    expect(parse("e2e4")).toBe("e2e4");
  });

  it("recognizes explicit and bare castling commands", () => {
    expect(parse("castle kingside")).toBe("O-O");
    expect(parse("queen side castle")).toBe("O-O-O");
  });

  it("parses Burmese piece names and Burmese filler words", () => {
    expect(parse("မြင်း f3 ကို", "my")).toBe("Nf3");
    expect(parse("နိုင် e4 ကို", "my")).toBe("e4");
  });

  it("parses Burmese phonetic file and rank sounds", () => {
    expect(parse("မြင်း အာ့ သူတွေး ကို", "my")).toBe("Nf3");
  });

  it("normalizes Myanmar numerals in spoken squares", () => {
    expect(parse("မြင်း f၃ ကို", "my")).toBe("Nf3");
  });

  it("resolves a Burmese queen capture using the live legal move list", () => {
    const chess = new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1");
    expect(parse("မိဖုရား d5 ဖမ်း", "my", chess)).toBe("Qxd5");
  });

  it("prefers the longest Burmese piece alias", () => {
    const chess = new Chess("4k3/8/8/8/8/8/8/4QK2 w - - 0 1");
    expect(parse("ဘုရင်မ e2", "my", chess)).toBe("Qe2+");
  });

  it("does not confuse a spoken file with a rank when the square is explicit", () => {
    const chess = new Chess("4k2r/8/8/8/8/8/8/4K2R w - - 0 1");
    expect(parse("rook h8", "en", chess)).toBe("Rxh8+");
  });

  it("parses romanized Burmese ASR output from sample audio", () => {
    expect(parse("Mie F three ko", "my")).toBe("Nf3");
    expect(parse("Mie F3 Go", "my")).toBe("Nf3");
    expect(parse("Night to F3.", "en")).toBe("Nf3");
    expect(parse("Nai y le gu", "my")).toBe("e4");
    expect(parse("O o", "my")).toBe("O-O");
  });

  it("parses the documented English pronunciations for Burmese commands", () => {
    expect(parse("myin eff three go", "my")).toBe("Nf3");
    expect(parse("nai ee four go", "my")).toBe("e4");
    expect(
      parse(
        "ba-yin ee one ga-nay ee two",
        "my",
        new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1"),
      ),
    ).toBe("Ke2");
    expect(
      parse(
        "mi-ba-ya dee five phan",
        "my",
        new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1"),
      ),
    ).toBe("Qxd5");
    expect(parse("castle kingside", "en")).toBe("O-O");
  });

  it("parses the same pronunciations when the voice language is English", () => {
    expect(parse("myin eff three go", "en")).toBe("Nf3");
    expect(parse("nai ee four go", "en")).toBe("e4");
    expect(parse("kyi h8", "en", new Chess("4k2r/8/8/8/8/8/8/4K2R w - - 0 1"))).toBe(
      "Rxh8+",
    );
    expect(
      parse(
        "sin c4",
        "en",
        new Chess("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1"),
      ),
    ).toBe("Bc4");
  });

  it("parses the actual ASR variants from the pronunciation clips", () => {
    expect(parse("Mayan F3 go.", "my")).toBe("Nf3");
    expect(parse("Mayan F3 Go!", "en")).toBe("Nf3");
    expect(parse("my in eff three go", "en")).toBe("Nf3");
    expect(parse("nye4go", "my")).toBe("e4");
    expect(
      parse(
        "Bayun AE-1 gone AE-2.",
        "my",
        new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1"),
      ),
    ).toBe("Ke2");
    expect(
      parse(
        "Bayun AE-1 gone AE-2.",
        "en",
        new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1"),
      ),
    ).toBe("Ke2");
    expect(
      parse(
        "ဗဟုနီ e1 ကနီ e2",
        "my",
        new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1"),
      ),
    ).toBe("Ke2");
    expect(
      parse(
        "Me Ba Ya D5 Fan",
        "my",
        new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1"),
      ),
    ).toBe("Qxd5");
    expect(
      parse(
        "Me ba ya d5 fan.",
        "en",
        new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1"),
      ),
    ).toBe("Qxd5");
    expect(parse("Castle Kingside", "my")).toBe("O-O");
  });

  it("parses Burmese castling phrases and expanded filler verbs", () => {
    expect(parse("ကာဆယ်", "my")).toBe("O-O");
    expect(parse("အိုအိုအို", "my")).toBe("O-O-O");
    expect(parse("မြင်း f3 ကို ရွှေ့ပါ", "my")).toBe("Nf3");
    expect(parse("မြင်း အက်ဖ် သရီး ကို", "my")).toBe("Nf3");
    // Common Burmese ASR mishearings: မင်း (for မြင်း) and ဆင်း (for ဆင်)
    expect(parse("မင်း f3 ကို", "my")).toBe("Nf3");
    expect(
      parse("ဆင်း c4", "my", new Chess("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1")),
    ).toBe("Bc4");
  });

  it("handles diverse accents across all 5 canonical Burmese commands and 6 pieces", () => {
    const kingBoard = new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    const queenBoard = new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1");
    const bishopBoard = new Chess("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1");
    const rookBoard = new Chess("4k3/8/8/8/8/8/8/R3K3 w - - 0 1");

    // Knight (myin / မြင်း) accents
    expect(parse("myee eff tree go", "my")).toBe("Nf3");
    expect(parse("mean ap three ko", "en")).toBe("Nf3");
    expect(parse("ming f3 gu", "my")).toBe("Nf3");
    // Pawn (nai / နိုင်) accents
    expect(parse("nain ee fo go", "my")).toBe("e4");
    expect(parse("naing e4 ko", "en")).toBe("e4");
    // King (ba-yin / ဘုရင်) accents
    expect(parse("brian e1 gonna e2", "en", kingBoard)).toBe("Ke2");
    expect(parse("pa yin ee one ka nay ee two", "my", kingBoard)).toBe("Ke2");
    expect(parse("buy in e1 e2", "en", kingBoard)).toBe("Ke2");
    // Queen (mi-ba-ya / မိဖုရား) accents
    expect(parse("me bar ya d5 fun", "en", queenBoard)).toBe("Qxd5");
    expect(parse("mi bya dee five fahn", "my", queenBoard)).toBe("Qxd5");
    expect(parse("မိဘယား d5 ဖန်", "my", queenBoard)).toBe("Qxd5");
    // Bishop (sin / ဆင်) accents
    expect(parse("scene c4 go", "en", bishopBoard)).toBe("Bc4");
    expect(parse("hsin see four ko", "my", bishopBoard)).toBe("Bc4");
    expect(parse("ရှင် c4", "my", bishopBoard)).toBe("Bc4");
    // Rook (kyi / ကျီ) accents — including context-aware "gee d1" vs "gee 4"
    expect(parse("chi a4 go", "en", rookBoard)).toBe("Ra4");
    expect(parse("gee a4", "my", rookBoard)).toBe("Ra4");
    expect(parse("key a4 ko", "en", rookBoard)).toBe("Ra4");
    expect(parse("ချီ a4", "my", rookBoard)).toBe("Ra4");
    expect(parse("gee four", "en")).toBe("g4");
    // Castling accents
    expect(parse("ကာဆဲ", "my")).toBe("O-O");
  });

  it("returns null when no destination square can be extracted", () => {
    expect(parse("move the knight", "en")).toBeNull();
  });

  it("disambiguates Burmese 'အိတ်' between file h and rank 8", () => {
    expect(parse("စီ အိတ်", "my")).toBe("c8");
    expect(parse("အိတ် လေး", "my")).toBe("h4");
    expect(parse("အိတ် အိတ်", "my")).toBe("h8");
  });

  it("parses glued Burmese script moves while rejecting compound-word false positives", () => {
    const queenBoard = new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1");
    expect(parse("မိဖုရားဒီငါးဖမ်း", "my", queenBoard)).toBe("Qxd5");
    expect(parse("မြင်းfသုံးကို", "my")).toBe("Nf3");
    expect(parse("ဒီ တစ်ခုခု ဘယ်လိုလဲ", "my")).toBeNull();
    expect(parse("ဒီ နှစ်ခု ထဲက ဘာလဲ", "my")).toBeNull();
  });

  it("understands Burmese /f/ substitutions and phonetic piece variants in English ASR", () => {
    expect(parse("myin app three go", "en")).toBe("Nf3");
    expect(parse("myin half three go", "en")).toBe("Nf3");
    expect(parse("my end f3", "en")).toBe("Nf3");
    expect(parse("be sharp c4", "en", new Chess("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1"))).toBe("Bc4");
    expect(parse("pishop c4", "en", new Chess("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1"))).toBe("Bc4");
    expect(parse("knyt f3", "en")).toBe("Nf3");
    expect(parse("kween d5", "en", new Chess("4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1"))).toBe("Qxd5");
  });

  it("recovers contextual English phonetics and glued tokens", () => {
    expect(parse("pawn before", "en")).toBe("b4");
    expect(parse("knight to the 4", "en", new Chess("4k3/8/8/8/8/5N2/8/4K3 w - - 0 1"))).toBe("Nd4");
    expect(parse("rook eight four", "en", new Chess("4k3/8/8/8/8/8/8/4K2R w - - 0 1"))).toBe("Rh4");
    expect(parse("queen to fate", "en", new Chess("4k3/8/8/8/8/8/8/4KQ2 w - - 0 1"))).toBe("Qf8+");
    expect(parse("effthree", "en", new Chess())).toBe("f3");
    expect(parse("knight effthree", "en", new Chess())).toBe("Nf3");
    expect(parse("myinf3go", "my")).toBe("Nf3");
  });

  it("resolves from->to moves, disambiguated moves, and promotions", () => {
    expect(parse("g1 to f3", "en")).toBe("Nf3");
    expect(parse("e1 to g1", "en", new Chess("4k3/8/8/8/8/8/8/4K2R w K - 0 1"))).toBe("O-O");
    expect(parse("rook a to d1", "en", new Chess("4k3/8/8/8/8/8/4K3/R6R w - - 0 1"))).toBe("Rad1");
    expect(parse("d takes e5", "en", new Chess("4k3/8/8/4p3/3P1P2/8/8/4K3 w - - 0 1"))).toBe("dxe5");
    expect(parse("a takes b5", "en", new Chess("4k3/8/8/1p6/P7/8/8/4K3 w - - 0 1"))).toBe("axb5");
    expect(parse("e8 queen", "en", new Chess("8/4P3/8/8/8/8/k7/4K3 w - - 0 1"))).toBe("e8=Q");
    expect(parse("e7 to e8 knight", "en", new Chess("8/4P3/8/8/8/8/k7/4K3 w - - 0 1"))).toBe("e8=N");
  });

  it("keeps explicit illegal coordinates honest instead of mutating them", () => {
    expect(parse("knight e4", "en")).toBe("Ne4");
  });

  it("parses castling phonetic forms and Korean/Japanese/Arabic/Chinese commands", () => {
    expect(parse("0-0", "en")).toBe("O-O");
    expect(parse("oh oh", "en")).toBe("O-O");
    expect(parse("triple oh", "en")).toBe("O-O-O");
    expect(parse("나이트 f3", "ko")).toBe("Nf3");
    expect(parse("캐슬링", "ko")).toBe("O-O");
    expect(parse("ナイト f3", "ja")).toBe("Nf3");
    expect(parse("キャスリング", "ja")).toBe("O-O");
    expect(parse("حصان f3", "ar")).toBe("Nf3");
    expect(parse("قلعة", "ar")).toBe("O-O");
    expect(parse("قلعة a4", "ar", new Chess("4k3/8/8/8/8/8/8/R3K3 w - - 0 1"))).toBe("Ra4");
    expect(parse("马 f3", "zh")).toBe("Nf3");
    expect(parse("王车易位", "zh")).toBe("O-O");
  });

  it("selects the first legal alternative from N-best browser speech hypotheses", () => {
    const result = parseChessMoveAlternatives(
      ["night e4", "knight f3", "night d3"],
      "en",
      new Chess(),
    );
    expect(result).toEqual({
      move: "Nf3",
      transcript: "knight f3",
      isLegal: true,
    });
  });
});
