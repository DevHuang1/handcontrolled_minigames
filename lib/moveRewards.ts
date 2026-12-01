/**
 * Lightweight in-game reward classifier.
 *
 * The main board uses the shallow material search rather than a full engine
 * review, so "great move" feedback is based on immediately verifiable
 * achievements: winning a valuable piece, winning an exchange, promoting, or
 * delivering checkmate. That keeps the reward instant and avoids blocking the
 * player while a deeper review runs elsewhere.
 */

import type { Chess, Move, PieceSymbol } from "chess.js";
import type { GreatMoveTier } from "./puzzleProgress";

export type MoveReward = {
  tier: GreatMoveTier;
  xp: number;
  label: string;
  detail: string;
  san: string;
};

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

function captureDetail(
  move: Move,
  capturedValue: number,
  gaveCheck: boolean,
): string {
  const piece = move.captured ? PIECE_NAME[move.captured] : "piece";
  const moved = PIECE_NAME[move.piece];
  const material =
    capturedValue > PIECE_VALUE[move.piece]
      ? `Your ${moved} won a ${piece} outright`
      : `You won a ${piece} in the trade`;
  return `${material}${gaveCheck ? " and gave check" : ""}.`;
}

/**
 * Decide whether a player move deserves a small celebration. Returns null for
 * ordinary developing moves so the toast stays special.
 */
export function judgeMoveReward(
  move: Move,
  chessAfter: Chess,
): MoveReward | null {
  const capturedValue = move.captured ? PIECE_VALUE[move.captured] : 0;
  const movedValue = PIECE_VALUE[move.piece];
  const gaveCheck = chessAfter.inCheck();
  const checkmate = chessAfter.isCheckmate();

  if (checkmate) {
    return {
      tier: "brilliant",
      xp: 20,
      label: "Brilliant — checkmate!",
      detail: "The cleanest way to finish a game.",
      san: move.san,
    };
  }

  if (capturedValue >= 5) {
    const brilliant = capturedValue > movedValue;
    return {
      tier: brilliant ? "brilliant" : "great",
      xp: brilliant ? 15 : 8,
      label: brilliant ? "Brilliant capture!" : "Great capture!",
      detail: captureDetail(move, capturedValue, gaveCheck),
      san: move.san,
    };
  }

  if (move.promotion) {
    return {
      tier: gaveCheck ? "brilliant" : "great",
      xp: gaveCheck ? 15 : 8,
      label: gaveCheck ? "Brilliant promotion!" : "Promotion!",
      detail: `A pawn became a ${PIECE_NAME[move.promotion]}${
        gaveCheck ? " and gave check" : ""
      }.`,
      san: move.san,
    };
  }

  if (capturedValue >= 3 && capturedValue > movedValue) {
    return {
      tier: "great",
      xp: 8,
      label: "Great exchange!",
      detail: captureDetail(move, capturedValue, gaveCheck),
      san: move.san,
    };
  }

  if (gaveCheck && capturedValue >= 3) {
    return {
      tier: "great",
      xp: 8,
      label: "Great check-capture!",
      detail: captureDetail(move, capturedValue, true),
      san: move.san,
    };
  }

  return null;
}
