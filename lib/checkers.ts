/**
 * American/English draughts rules for the 3D checkers minigame.
 *
 * Dark squares only, men move one diagonal step forward, kings move one step
 * in every diagonal, captures are mandatory, and a man that reaches the far
 * row is crowned. In American/English draughts, crowning by a jump ends the
 * turn immediately (no continuation as a king in the same move).
 */

export type CheckersColor = "w" | "b";

export type CheckersPiece = {
  color: CheckersColor;
  king: boolean;
};

export type CheckersCell = CheckersPiece | null;
export type CheckersBoard = CheckersCell[][];

export type CheckersSquare = { r: number; c: number };

export type CheckersMove = {
  from: CheckersSquare;
  /** Final landing square; `path` contains every landing in the sequence. */
  to: CheckersSquare;
  path: CheckersSquare[];
  captures: CheckersSquare[];
  promotion: boolean;
};

export type CheckersState = {
  board: CheckersBoard;
  turn: CheckersColor;
  /** Plies since the last capture or promotion; 80 is a draw. */
  halfmoveClock: number;
  winner: CheckersColor | "draw" | null;
};

export const CHECKERS_SIZE = 8;
export const CHECKERS_DRAW_PLIES = 80;

export function isDarkSquare(r: number, c: number): boolean {
  return (r + c) % 2 === 1;
}

function inside(r: number, c: number): boolean {
  return r >= 0 && r < CHECKERS_SIZE && c >= 0 && c < CHECKERS_SIZE;
}

export function cloneBoard(board: CheckersBoard): CheckersBoard {
  return board.map((row) =>
    row.map((cell) => (cell ? { color: cell.color, king: cell.king } : null)),
  );
}

export function initialCheckersBoard(): CheckersBoard {
  const board: CheckersBoard = Array.from({ length: CHECKERS_SIZE }, () =>
    Array.from({ length: CHECKERS_SIZE }, () => null),
  );
  for (let r = 0; r < CHECKERS_SIZE; r += 1) {
    for (let c = 0; c < CHECKERS_SIZE; c += 1) {
      if (!isDarkSquare(r, c)) continue;
      if (r < 3) board[r][c] = { color: "b", king: false };
      else if (r > 4) board[r][c] = { color: "w", king: false };
    }
  }
  return board;
}

export function initialCheckersState(): CheckersState {
  return {
    board: initialCheckersBoard(),
    turn: "w",
    halfmoveClock: 0,
    winner: null,
  };
}

function promotionRow(color: CheckersColor): number {
  return color === "w" ? 0 : CHECKERS_SIZE - 1;
}

function forwardStep(color: CheckersColor): -1 | 1 {
  return color === "w" ? -1 : 1;
}

function directionsFor(piece: CheckersPiece): number[] {
  return piece.king ? [-1, 1] : [forwardStep(piece.color)];
}

function squareKey(square: CheckersSquare): string {
  return `${square.r},${square.c}`;
}

function moveKey(move: CheckersMove): string {
  return `${move.from.r},${move.from.c}:${move.path
    .map(squareKey)
    .join("|")}`;
}

function collectCaptureSequences(
  board: CheckersBoard,
  from: CheckersSquare,
  at: CheckersSquare,
  piece: CheckersPiece,
  path: CheckersSquare[],
  captures: CheckersSquare[],
  originalKing = piece.king,
  promoted = false,
): CheckersMove[] {
  const rows = directionsFor(piece);
  const results: CheckersMove[] = [];

  for (const dr of rows) {
    for (const dc of [-1, 1]) {
      const overR = at.r + dr;
      const overC = at.c + dc;
      const landR = at.r + dr * 2;
      const landC = at.c + dc * 2;
      if (!inside(overR, overC) || !inside(landR, landC)) continue;
      const over = board[overR][overC];
      if (!over || over.color === piece.color) continue;
      if (board[landR][landC]) continue;

      const landing: CheckersSquare = { r: landR, c: landC };
      if (captures.some((capture) => squareKey(capture) === squareKey({ r: overR, c: overC }))) {
        continue;
      }

      const next = cloneBoard(board);
      next[at.r][at.c] = null;
      next[overR][overC] = null;
      const landedKing =
        piece.king || landR === promotionRow(piece.color);
      const nextPiece: CheckersPiece = {
        color: piece.color,
        king: landedKing,
      };
      next[landR][landC] = nextPiece;

      const nextPath = [...path, landing];
      const nextCaptures = [...captures, { r: overR, c: overC }];
      const nextPromoted =
        promoted ||
        (!originalKing && landR === promotionRow(piece.color));
      if (nextPromoted) {
        // American checkers: promotion ends the turn even if another jump
        // would be available from the crowning square.
        results.push({
          from,
          to: landing,
          path: nextPath,
          captures: nextCaptures,
          promotion: true,
        });
        continue;
      }
      const further = collectCaptureSequences(
        next,
        from,
        landing,
        nextPiece,
        nextPath,
        nextCaptures,
        originalKing,
        nextPromoted,
      );

      if (further.length > 0) {
        results.push(...further);
      } else {
        results.push({
          from,
          to: landing,
          path: nextPath,
          captures: nextCaptures,
          promotion: nextPromoted,
        });
      }
    }
  }

  return results;
}

function simpleMovesFor(
  board: CheckersBoard,
  from: CheckersSquare,
  piece: CheckersPiece,
): CheckersMove[] {
  const results: CheckersMove[] = [];
  const dirs = directionsFor(piece);
  for (const dr of dirs) {
    for (const dc of [-1, 1]) {
      const r = from.r + dr;
      const c = from.c + dc;
      if (!inside(r, c) || !isDarkSquare(r, c)) continue;
      if (board[r][c]) continue;
      const promote = !piece.king && r === promotionRow(piece.color);
      results.push({
        from,
        to: { r, c },
        path: [{ r, c }],
        captures: [],
        promotion: promote,
      });
    }
  }
  return results;
}

export function getLegalMoves(
  state: CheckersState,
  onlyFrom?: CheckersSquare,
): CheckersMove[] {
  if (state.winner) return [];
  const captures: CheckersMove[] = [];
  const simple: CheckersMove[] = [];

  for (let r = 0; r < CHECKERS_SIZE; r += 1) {
    for (let c = 0; c < CHECKERS_SIZE; c += 1) {
      const piece = state.board[r][c];
      if (!piece || piece.color !== state.turn) continue;
      if (onlyFrom && (onlyFrom.r !== r || onlyFrom.c !== c)) continue;
      const from = { r, c };
      captures.push(
        ...collectCaptureSequences(
          state.board,
          from,
          from,
          piece,
          [],
          [],
        ),
      );
      simple.push(...simpleMovesFor(state.board, from, piece));
    }
  }

  // Captures are mandatory across the whole side, not just the selected piece.
  if (captures.length > 0) return dedupeMoves(captures);
  return dedupeMoves(simple);
}

function dedupeMoves(moves: CheckersMove[]): CheckersMove[] {
  const seen = new Set<string>();
  return moves.filter((move) => {
    const key = moveKey(move);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function findMoveForDrop(
  moves: CheckersMove[],
  to: CheckersSquare,
): CheckersMove | null {
  const candidates = moves.filter(
    (move) => move.to.r === to.r && move.to.c === to.c,
  );
  if (candidates.length === 0) return null;
  // If two chains end on the same square, prefer the one with more captures.
  return candidates.reduce((best, move) =>
    move.captures.length > best.captures.length ? move : best,
  );
}

export function applyMove(
  state: CheckersState,
  move: CheckersMove,
): CheckersState {
  const board = cloneBoard(state.board);
  const piece = board[move.from.r]?.[move.from.c];
  if (!piece) return state;

  board[move.from.r][move.from.c] = null;
  for (const capture of move.captures) {
    board[capture.r][capture.c] = null;
  }
  const promoted = move.promotion;
  board[move.to.r][move.to.c] = {
    color: piece.color,
    king: piece.king || promoted,
  };

  const next: CheckersState = {
    board,
    turn: state.turn === "w" ? "b" : "w",
    halfmoveClock:
      move.captures.length > 0 || promoted ? 0 : state.halfmoveClock + 1,
    winner: null,
  };

  if (next.halfmoveClock >= CHECKERS_DRAW_PLIES) {
    next.winner = "draw";
    return next;
  }
  if (getLegalMoves(next).length === 0) {
    next.winner = state.turn;
  }
  return next;
}

export type CheckersWireState = {
  board: string[];
  turn: CheckersColor;
  halfmoveClock: number;
  winner: CheckersColor | "draw" | null;
};

function encodeRow(row: CheckersCell[]): string {
  return row
    .map((cell) => {
      if (!cell) return ".";
      if (cell.color === "w") return cell.king ? "W" : "w";
      return cell.king ? "B" : "b";
    })
    .join("");
}

export function serializeCheckersState(state: CheckersState): CheckersWireState {
  return {
    board: state.board.map(encodeRow),
    turn: state.turn,
    halfmoveClock: state.halfmoveClock,
    winner: state.winner,
  };
}

export function parseCheckersState(raw: unknown): CheckersState | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.board) || value.board.length !== CHECKERS_SIZE) {
    return null;
  }
  if (value.turn !== "w" && value.turn !== "b") return null;
  const halfmoveClock =
    typeof value.halfmoveClock === "number" &&
    Number.isFinite(value.halfmoveClock)
      ? Math.max(0, Math.floor(value.halfmoveClock))
      : 0;
  const winner =
    value.winner === "w" || value.winner === "b" || value.winner === "draw"
      ? value.winner
      : null;

  const board: CheckersBoard = [];
  for (const rowValue of value.board) {
    if (typeof rowValue !== "string" || rowValue.length !== CHECKERS_SIZE) {
      return null;
    }
    const row: CheckersCell[] = [];
    for (const char of rowValue) {
      if (char === ".") row.push(null);
      else if (char === "w") row.push({ color: "w", king: false });
      else if (char === "W") row.push({ color: "w", king: true });
      else if (char === "b") row.push({ color: "b", king: false });
      else if (char === "B") row.push({ color: "b", king: true });
      else return null;
    }
    board.push(row);
  }
  return { board, turn: value.turn, halfmoveClock, winner };
}

export function countPieces(
  board: CheckersBoard,
  color: CheckersColor,
): number {
  let count = 0;
  for (const row of board) {
    for (const cell of row) {
      if (cell?.color === color) count += 1;
    }
  }
  return count;
}

export function squareAt(r: number, c: number): CheckersSquare {
  return { r, c };
}
