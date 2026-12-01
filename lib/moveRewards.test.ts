import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { judgeMoveReward } from "./moveRewards";

function play(fen: string, san: string) {
  const chess = new Chess(fen);
  const move = chess.move(san);
  return { chess, move };
}

describe("move rewards", () => {
  it("ignores quiet developing moves", () => {
    const { chess, move } = play(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "e4",
    );
    expect(judgeMoveReward(move, chess)).toBeNull();
  });

  it("rewards a queen capture as great", () => {
    const { chess, move } = play("4k3/8/8/8/8/8/4q3/4KQ2 w - - 0 1", "Qxe2+");
    const reward = judgeMoveReward(move, chess);
    expect(reward?.tier).toBe("great");
    expect(reward?.xp).toBe(8);
  });

  it("rewards a knight winning a queen as brilliant", () => {
    const { chess, move } = play("4k3/8/8/8/8/2N5/4q3/4K3 w - - 0 1", "Nxe2");
    const reward = judgeMoveReward(move, chess);
    expect(reward?.tier).toBe("brilliant");
    expect(reward?.xp).toBe(15);
  });

  it("rewards checkmate at the top tier", () => {
    const { chess, move } = play("7k/5K2/6Q1/8/8/8/8/8 w - - 0 1", "Qg7#");
    const reward = judgeMoveReward(move, chess);
    expect(reward?.tier).toBe("brilliant");
    expect(reward?.xp).toBe(20);
    expect(reward?.label).toMatch(/checkmate/i);
  });

  it("rewards a checking promotion", () => {
    const { chess, move } = play("4k3/P7/8/8/8/8/8/4K3 w - - 0 1", "a8=Q+");
    const reward = judgeMoveReward(move, chess);
    expect(reward?.tier).toBe("brilliant");
    expect(reward?.detail).toMatch(/promotion|pawn became/i);
  });
});
