import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  analyzeReviewFromEngine,
  analyzeReviewMove,
  classifyReviewQuality,
  reviewMoveAccuracy,
} from "./reviewAnalysis";

describe("review move quality", () => {
  it("labels engine-best moves as best unless a reward tier upgrades them", () => {
    expect(
      classifyReviewQuality({ isBest: true, loss: 0, rewardTier: null }),
    ).toBe("best");
    expect(
      classifyReviewQuality({ isBest: true, loss: 0, rewardTier: "great" }),
    ).toBe("great");
    expect(
      classifyReviewQuality({ isBest: true, loss: 0, rewardTier: "brilliant" }),
    ).toBe("brilliant");
  });

  it("labels known opening-book moves without running a search", () => {
    expect(
      classifyReviewQuality({ isBest: false, loss: 999, isBook: true }),
    ).toBe("book");
    const chess = new Chess();
    const result = analyzeReviewMove(chess, {
      from: "e2",
      to: "e4",
      book: true,
    });
    expect(result?.quality).toBe("book");
    expect(result?.loss).toBe(0);
  });

  it("maps centipawn loss to the weaker buckets", () => {
    expect(
      classifyReviewQuality({ isBest: false, loss: 10 }),
    ).toBe("excellent");
    expect(classifyReviewQuality({ isBest: false, loss: 30 })).toBe("good");
    expect(
      classifyReviewQuality({ isBest: false, loss: 70 }),
    ).toBe("inaccuracy");
    expect(classifyReviewQuality({ isBest: false, loss: 150 })).toBe("mistake");
    expect(classifyReviewQuality({ isBest: false, loss: 300 })).toBe("blunder");
  });

  it("averages accuracy per move instead of collapsing on one big loss", () => {
    expect(reviewMoveAccuracy(0)).toBe(100);
    expect(reviewMoveAccuracy(100)).toBeGreaterThan(80);
    expect(reviewMoveAccuracy(1000)).toBeLessThan(1);
    const gameAverage =
      (38 * reviewMoveAccuracy(0) + 6 * reviewMoveAccuracy(500)) / 44;
    expect(gameAverage).toBeGreaterThan(80);
  });

  it("labels checkmate as Best, not Brilliant", () => {
    const chess = new Chess();
    for (const san of ["f3", "e5", "g4"]) chess.move(san);
    const result = analyzeReviewMove(chess, { from: "d8", to: "h4" });
    expect(result?.quality).toBe("best");
    expect(result?.quality).not.toBe("brilliant");
  });

  it("annotates a legal move and advances the Chess instance", () => {
    const chess = new Chess();
    const before = chess.fen();
    const result = analyzeReviewMove(chess, { from: "e2", to: "e4" });
    expect(result).not.toBeNull();
    expect(chess.fen()).not.toBe(before);
    expect(result?.loss).toBeGreaterThanOrEqual(0);
    expect(result?.quality).toBeTruthy();
  });

  it("returns null for an illegal move", () => {
    const chess = new Chess();
    const before = chess.fen();
    expect(analyzeReviewMove(chess, { from: "e2", to: "e5" })).toBeNull();
    expect(chess.fen()).toBe(before);
  });

  it("classifies moves from Stockfish position evaluations", () => {
    const startFen =
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

    const annotations = analyzeReviewFromEngine({
      startFen,
      moves: [
        { from: "f2", to: "f3", san: "f3", color: "w" },
        { from: "e7", to: "e5", san: "e5", color: "b" },
        { from: "g2", to: "g4", san: "g4", color: "w" },
        { from: "d8", to: "h4", san: "Qh4#", color: "b" },
      ],
      positions: [
        { scoreWhite: 20, mateIn: null, bestUci: "e2e4", bestSan: "e4" },
        { scoreWhite: -60, mateIn: null, bestUci: "e7e5", bestSan: "e5" },
        { scoreWhite: -40, mateIn: null, bestUci: "d2d4", bestSan: "d4" },
        { scoreWhite: -400, mateIn: null, bestUci: "d8h4", bestSan: "Qh4#" },
        { scoreWhite: -100_000, mateIn: 1, bestUci: null, bestSan: null },
      ],
    });

    // 80 cp loss for f3 (20 -> -60) is an inaccuracy.
    expect(annotations[0].quality).toBe("inaccuracy");
    expect(annotations[0].bestSan).toBe("e4");
    // e5 is the engine's exact choice, so it is Best with zero loss.
    expect(annotations[1].quality).toBe("best");
    expect(annotations[1].loss).toBe(0);
    // g4 loses 360 cp.
    expect(annotations[2].quality).toBe("blunder");
    // Checkmate is Best, never Brilliant, with zero loss.
    expect(annotations[3].quality).toBe("best");
    expect(annotations[3].loss).toBe(0);
  });

  it("does not call an equal capture-and-recapture brilliant", () => {
    // Nxb5 wins a bishop, but cxb5 recaptures the knight for a pawn. Material
    // is equal overall, so this is a best move, not a sacrifice.
    const annotations = analyzeReviewFromEngine({
      startFen: "4k3/8/2p5/1b6/8/2N5/8/4K3 w - - 0 1",
      moves: [
        { from: "c3", to: "b5", san: "Nxb5", color: "w" },
        { from: "c6", to: "b5", san: "cxb5", color: "b" },
      ],
      positions: [
        { scoreWhite: 0, mateIn: null, bestUci: "c3b5", bestSan: "Nxb5" },
        { scoreWhite: 0, mateIn: null, bestUci: "c6b5", bestSan: "cxb5" },
        { scoreWhite: 0, mateIn: null, bestUci: null, bestSan: null },
      ],
    });

    expect(annotations[0].quality).toBe("best");
  });

  it("still rewards a genuine sacrifice when the position stays playable", () => {
    const annotations = analyzeReviewFromEngine({
      startFen: "6k1/7p/8/7Q/8/8/8/4K3 w - - 0 1",
      moves: [
        { from: "h5", to: "h7", san: "Qxh7+", color: "w" },
        { from: "g8", to: "h7", san: "Kxh7", color: "b" },
      ],
      positions: [
        { scoreWhite: 0, mateIn: null, bestUci: "h5h7", bestSan: "Qxh7+" },
        { scoreWhite: 0, mateIn: null, bestUci: "g8h7", bestSan: "Kxh7" },
        { scoreWhite: 0, mateIn: null, bestUci: null, bestSan: null },
      ],
    });

    expect(annotations[0].quality).toBe("brilliant");
  });
});
