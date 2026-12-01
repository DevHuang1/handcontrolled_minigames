/**
 * Lightweight per-move review classification for the 2D game reviewer.
 *
 * A depth-3 minimax reference scores the position before the move and after
 * the opponent's best reply. The centipawn loss plus the move's reward tier
 * (capture/promotion/checkmate) produces chess.com-style buckets.
 *
 * The caller drives this one ply at a time so a long review never blocks the
 * browser. This module is pure and synchronous aside from mutating the Chess
 * instance passed to analyzeReviewMove.
 */

import { Chess } from "chess.js";
import { buildMinimaxTrace } from "./minimax";
import { judgeMoveReward } from "./moveRewards";

export type ReviewQuality =
  | "book"
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";

export type ReviewAnalysis = {
  quality: ReviewQuality;
  /** Centipawn loss versus the reference best line (clamped at zero). */
  loss: number;
  /** Reference engine move in SAN, when available. */
  bestSan: string | null;
  bestUci: string | null;
};

export type ReviewMoveInput = {
  from: string;
  to: string;
  promotion?: string;
  /** True when this move is still inside a known opening-book line. */
  book?: boolean;
};

export type EnginePositionAnalysis = {
  /** Evaluation in centipawns from White's point of view. */
  scoreWhite: number;
  /** Positive when White mates, negative when Black mates. */
  mateIn: number | null;
  /** Stockfish's best move in the position, as UCI. */
  bestUci: string | null;
  /** Same move in SAN, for display. */
  bestSan: string | null;
};

export type EngineReviewMove = ReviewMoveInput & {
  san: string;
  color: "w" | "b";
};

const PIECE_WORTH: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function uciParts(uci: string | null): {
  from: string;
  to: string;
  promotion?: string;
} | null {
  if (!uci || uci.length < 4) return null;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

/**
 * A sound sacrifice: the opponent's best reply wins the piece that just
 * moved, but the position remains playable. The played move's own capture
 * counts against the sacrifice — a bishop-for-knight trade is not brilliant
 * just because a pawn recaptures the knight.
 */
function isSoundSacrifice(input: {
  fenAfter: string;
  opponentBestUci: string | null;
  scoreAfterWhite: number;
  mover: "w" | "b";
  /** Piece captured by the move being reviewed, if any. */
  playedCapture?: string | null;
}): boolean {
  const replyParts = uciParts(input.opponentBestUci);
  if (!replyParts) return false;

  let reply;
  try {
    const chess = new Chess(input.fenAfter);
    reply = chess.move(replyParts);
  } catch {
    return false;
  }
  if (!reply?.captured) return false;

  const lost = PIECE_WORTH[reply.captured] ?? 0;
  const gained = PIECE_WORTH[reply.piece] ?? 0;
  // The opponent's capture must be materially favourable for them...
  if (lost - gained < 2) return false;
  // ...and the mover must actually be giving up material. Nxb5 winning a
  // bishop and then losing the knight is an equal trade, not a sacrifice.
  const capturedByMove = PIECE_WORTH[input.playedCapture ?? ""] ?? 0;
  if (lost - capturedByMove < 2) return false;

  const moverScore =
    input.mover === "w" ? input.scoreAfterWhite : -input.scoreAfterWhite;
  return moverScore >= -80;
}

/**
 * Turn Stockfish position evaluations into per-move annotations. `positions`
 * must contain the position before every move, plus the final position.
 */
export function analyzeReviewFromEngine(input: {
  startFen: string;
  moves: EngineReviewMove[];
  positions: EnginePositionAnalysis[];
  /** Plies that are still inside a known opening-book line. */
  bookPlies?: ReadonlySet<number>;
}): Record<number, ReviewAnalysis> {
  const annotations: Record<number, ReviewAnalysis> = {};
  const chess = new Chess(input.startFen);

  for (let index = 0; index < input.moves.length; index += 1) {
    const move = input.moves[index];
    const before = input.positions[index];
    let applied;
    try {
      applied = chess.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
      });
    } catch {
      break;
    }
    if (!applied) break;

    if (input.bookPlies?.has(index)) {
      annotations[index] = {
        quality: "book",
        loss: 0,
        bestSan: null,
        bestUci: null,
      };
      continue;
    }
    if (!before) continue;

    const after = input.positions[index + 1];
    const playedUci = `${applied.from}${applied.to}${applied.promotion ?? ""}`;
    const isBest = Boolean(before.bestUci && playedUci === before.bestUci);
    const deliveredMate = chess.isCheckmate();
    const afterScore = after?.scoreWhite ?? before.scoreWhite;

    let loss = isBest
      ? 0
      : Math.max(
          0,
          move.color === "w"
            ? before.scoreWhite - afterScore
            : afterScore - before.scoreWhite,
        );

    // A delivered mate is always the best possible outcome.
    if (deliveredMate) loss = 0;

    const reward = judgeMoveReward(applied, chess);
    let quality = classifyReviewQuality({
      isBest: isBest || deliveredMate,
      loss,
      rewardTier:
        isBest && reward?.tier === "great" ? "great" : null,
    });

    if (
      quality === "best" &&
      isBest &&
      !deliveredMate &&
      isSoundSacrifice({
        fenAfter: chess.fen(),
        opponentBestUci: after?.bestUci ?? null,
        scoreAfterWhite: afterScore,
        mover: move.color,
        playedCapture: applied.captured ?? null,
      })
    ) {
      quality = "brilliant";
    }

    annotations[index] = {
      quality,
      loss: Math.round(loss),
      bestSan: before.bestSan,
      bestUci: before.bestUci,
    };
  }

  return annotations;
}

const REVIEW_DEPTH = 4;
const REVIEW_BRANCH_LIMIT = 5;

export function classifyReviewQuality(input: {
  isBest: boolean;
  loss: number;
  rewardTier?: "great" | "brilliant" | null;
  isBook?: boolean;
}): ReviewQuality {
  if (input.isBook) return "book";
  if (input.isBest) {
    if (input.rewardTier === "brilliant") return "brilliant";
    if (input.rewardTier === "great") return "great";
    return "best";
  }
  if (input.loss <= 15) return "excellent";
  if (input.loss <= 45) return "good";
  if (input.loss <= 90) return "inaccuracy";
  if (input.loss <= 180) return "mistake";
  return "blunder";
}

/**
 * Per-move accuracy from centipawn loss. Averaging this per move avoids a
 * single huge score from dragging a whole game to 0%.
 */
export function reviewMoveAccuracy(loss: number): number {
  const effective = Math.max(0, loss - 20);
  return Math.max(
    0,
    Math.min(100, 100 * Math.exp(-((effective / 220) ** 2))),
  );
}

/**
 * Play one move on `chess` and classify it. The caller should use this in
 * order from the starting position so the Chess instance tracks the game.
 */
export function analyzeReviewMove(
  chess: Chess,
  move: ReviewMoveInput,
): ReviewAnalysis | null {
  const beforeFen = chess.fen();
  let beforeBest: { uci: string; san: string; score: number } | null = null;
  // Opening-book moves do not need a search; the book itself is the review.
  if (!move.book) {
    try {
      const trace = buildMinimaxTrace(beforeFen, {
        depth: REVIEW_DEPTH,
        branchLimit: REVIEW_BRANCH_LIMIT,
        aiColor: chess.turn(),
      });
      beforeBest = trace.selectedMove;
    } catch {
      // The reference search failing should not stop the review; the move can
      // still be played/displayed without an annotation.
    }
  }

  let applied;
  try {
    applied = chess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion as "q" | "r" | "b" | "n" | undefined,
    });
  } catch {
    return null;
  }
  if (!applied) return null;

  if (move.book) {
    return {
      quality: "book",
      loss: 0,
      bestSan: null,
      bestUci: null,
    };
  }

  let afterScore = 0;
  if (chess.isCheckmate()) {
    // Match the evaluator's mate scale so the loss is not inflated.
    afterScore = 100_000;
  } else if (chess.isDraw() || chess.isStalemate()) {
    afterScore = 0;
  } else {
    try {
      const trace = buildMinimaxTrace(chess.fen(), {
        // The pre-move search was depth 4 including this play. Searching the
        // resulting position at depth 4 would see an extra ply and make every
        // move look better/worse than the reference line.
        depth: Math.max(1, REVIEW_DEPTH - 1),
        branchLimit: REVIEW_BRANCH_LIMIT,
        aiColor: chess.turn(),
      });
      // Trace scores are from the side-to-move's perspective; after the move
      // that is the opponent, so negate to get the mover's perspective.
      afterScore = -(trace.selectedMove?.score ?? 0);
    } catch {
      afterScore = 0;
    }
  }

  const playedUci = `${applied.from}${applied.to}${applied.promotion ?? ""}`;
  const reward = judgeMoveReward(applied, chess);
  // "Best" must match the engine's chosen move exactly. A different move that
  // happens to score equally is "Excellent".
  const isEngineBest = Boolean(beforeBest && playedUci === beforeBest.uci);
  // Exact engine moves have zero loss by definition; comparing two separate
  // searches can introduce centipawn noise for the same move.
  const loss = isEngineBest
    ? 0
    : Math.max(0, (beforeBest?.score ?? 0) - afterScore);
  // Checkmate is the best possible outcome, but it is not automatically a
  // Brilliant move. Chess.com normally marks it "Best"; reserve `!!` for a
  // genuine sacrifice, which this lightweight review does not infer.
  const deliveredMate = chess.isCheckmate();
  const quality = classifyReviewQuality({
    isBest: isEngineBest || deliveredMate,
    loss,
    rewardTier:
      isEngineBest && reward?.tier === "great" ? "great" : null,
    isBook: move.book,
  });

  return {
    quality,
    loss: Math.round(loss),
    bestSan: beforeBest?.san ?? null,
    bestUci: beforeBest?.uci ?? null,
  };
}
