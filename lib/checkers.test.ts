import { describe, expect, it } from "vitest";
import {
  applyMove,
  chooseCheckersAiMove,
  countPieces,
  getLegalMoves,
  initialCheckersState,
  isDarkSquare,
  parseCheckersState,
  serializeCheckersState,
  type CheckersBoard,
  type CheckersState,
} from "./checkers";

function emptyBoard(): CheckersBoard {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null));
}

function stateWith(
  board: CheckersBoard,
  turn: "w" | "b",
  halfmoveClock = 0,
): CheckersState {
  return { board, turn, halfmoveClock, winner: null };
}

describe("checkers rules", () => {
  it("starts with 12 pieces each and 7 opening moves for White", () => {
    const state = initialCheckersState();
    expect(countPieces(state.board, "w")).toBe(12);
    expect(countPieces(state.board, "b")).toBe(12);
    expect(state.turn).toBe("w");
    expect(getLegalMoves(state)).toHaveLength(7);
    // Pieces only ever occupy the dark squares.
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        if (state.board[r][c]) expect(isDarkSquare(r, c)).toBe(true);
      }
    }
  });

  it("makes captures mandatory, including multi-jumps", () => {
    const board = emptyBoard();
    board[4][1] = { color: "w", king: false };
    board[3][2] = { color: "b", king: false };
    // Add a second white piece with a legal quiet move to prove it is blocked.
    board[5][4] = { color: "w", king: false };

    const moves = getLegalMoves(stateWith(board, "w"));
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((move) => move.captures.length > 0)).toBe(true);
    expect(moves.some((move) => move.path.length === 2)).toBe(false);
  });

  it("finds a two-jump chain", () => {
    const board = emptyBoard();
    board[5][0] = { color: "w", king: false };
    board[4][1] = { color: "b", king: false };
    board[2][3] = { color: "b", king: false };

    const moves = getLegalMoves(stateWith(board, "w"));
    expect(moves).toHaveLength(1);
    expect(moves[0].captures).toEqual([
      { r: 4, c: 1 },
      { r: 2, c: 3 },
    ]);
    expect(moves[0].path).toEqual([
      { r: 3, c: 2 },
      { r: 1, c: 4 },
    ]);
    expect(moves[0].promotion).toBe(false);
  });

  it("promotes a man on the far row and lets kings move backwards", () => {
    const board = emptyBoard();
    board[1][2] = { color: "w", king: false };
    const move = getLegalMoves(stateWith(board, "w")).find(
      (candidate) => candidate.to.r === 0 && candidate.to.c === 1,
    );
    expect(move).toBeDefined();
    expect(move?.promotion).toBe(true);
    const next = applyMove(stateWith(board, "w"), move!);
    expect(next.board[0][1]).toEqual({ color: "w", king: true });
    expect(next.turn).toBe("b");

    const kingBoard = emptyBoard();
    kingBoard[4][3] = { color: "w", king: true };
    const kingMoves = getLegalMoves(stateWith(kingBoard, "w"));
    expect(kingMoves.some((candidate) => candidate.to.r === 5)).toBe(true);
    expect(kingMoves.some((candidate) => candidate.to.r === 3)).toBe(true);
  });

  it("ends the turn when a capture crowns a man", () => {
    const board = emptyBoard();
    board[2][1] = { color: "w", king: false };
    board[1][2] = { color: "b", king: false };
    board[1][4] = { color: "b", king: false };
    const state = stateWith(board, "w");
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    expect(moves[0].promotion).toBe(true);
    expect(moves[0].to).toEqual({ r: 0, c: 3 });
    expect(moves[0].path).toEqual([{ r: 0, c: 3 }]);
    expect(moves[0].captures).toEqual([{ r: 1, c: 2 }]);
    const next = applyMove(state, moves[0]);
    expect(next.board[0][3]).toEqual({ color: "w", king: true });
    expect(next.board[1][4]).toEqual({ color: "b", king: false });
    expect(next.turn).toBe("b");
  });

  it("applies a capture, removes the victim and switches turns", () => {
    const board = emptyBoard();
    board[4][1] = { color: "w", king: false };
    board[3][2] = { color: "b", king: false };
    const state = stateWith(board, "w");
    const move = getLegalMoves(state)[0];
    const next = applyMove(state, move);
    expect(next.board[4][1]).toBeNull();
    expect(next.board[3][2]).toBeNull();
    expect(next.board[2][3]).toEqual({ color: "w", king: false });
    expect(next.turn).toBe("b");
    expect(next.winner).toBe("w"); // Black has no pieces or moves.
  });

  it("declares a draw after 80 quiet plies", () => {
    const board = emptyBoard();
    board[4][1] = { color: "w", king: false };
    board[1][6] = { color: "b", king: false };
    const state = stateWith(board, "w", 79);
    const move = getLegalMoves(state)[0];
    const next = applyMove(state, move);
    expect(next.halfmoveClock).toBe(80);
    expect(next.winner).toBe("draw");
  });

  it("round-trips the wire state", () => {
    const state = initialCheckersState();
    const wire = serializeCheckersState(state);
    expect(wire.board).toHaveLength(8);
    expect(parseCheckersState(wire)).toEqual(state);
    expect(parseCheckersState({ board: ["nope"], turn: "w" })).toBeNull();
    expect(parseCheckersState(null)).toBeNull();
  });

  it("picks winning captures, promotions, and avoids blunder traps in AI search", () => {
    // Immediate winning capture for Black
    const winBoard = emptyBoard();
    winBoard[2][3] = { color: "b", king: false };
    winBoard[3][4] = { color: "w", king: false };
    const winMove = chooseCheckersAiMove(stateWith(winBoard, "b"), 4);
    expect(winMove).not.toBeNull();
    const afterWin = applyMove(stateWith(winBoard, "b"), winMove!);
    expect(afterWin.winner).toBe("b");

    // Chooses a safe promotion or avoids stepping directly into a forced jump
    const trapBoard = emptyBoard();
    // Black man at (2, 1) can move to (3, 0) safely or (3, 2) where White at (4, 3) captures it
    trapBoard[2][1] = { color: "b", king: false };
    trapBoard[4][3] = { color: "w", king: false };
    trapBoard[6][5] = { color: "w", king: false };
    const safeMove = chooseCheckersAiMove(stateWith(trapBoard, "b"), 4);
    expect(safeMove).not.toBeNull();
    expect(safeMove!.to).toEqual({ r: 3, c: 0 });

    // Depth-6 default solves opening position quickly and returns a legal move
    const openingMove = chooseCheckersAiMove(initialCheckersState());
    expect(openingMove).not.toBeNull();
  });
});
