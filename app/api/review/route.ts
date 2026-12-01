import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_POSITIONS = 400;
const MIN_DEPTH = 6;
const MAX_DEPTH = 18;
const DEFAULT_DEPTH = 12;
const ENGINE_TIMEOUT_MS = 60_000;

type ReviewRequest = {
  fens?: unknown;
  depth?: unknown;
};

export type EnginePositionResult = {
  /** Evaluation in centipawns from White's point of view. */
  scoreWhite: number;
  /** Positive when White mates, negative when Black mates. */
  mateIn: number | null;
  /** Stockfish's best move in the position, as UCI. */
  bestUci: string | null;
  /** Same move in SAN, for display. */
  bestSan: string | null;
};

const MATE_SCORE = 100_000;

/**
 * Resolve a local Stockfish binary. The Docker image and the Python backend
 * both ship one; the environment variable wins when set.
 */
function resolveStockfishPath(): string | null {
  const candidates = [
    // The repo ships the matching-architecture binary. Prefer it over an
    // inherited STOCKFISH_PATH, which may point at an incompatible build.
    path.join(process.cwd(), "backend", "stockfish"),
    process.env.STOCKFISH_PATH,
    "/opt/homebrew/bin/stockfish",
    "/usr/local/bin/stockfish",
    "/usr/games/stockfish",
    "/usr/bin/stockfish",
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      // Keep looking.
    }
  }
  return null;
}

function uciToSan(fen: string, uci: string | null): string | null {
  if (!uci || uci === "(none)" || uci.length < 4) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
    return move?.san ?? null;
  } catch {
    return null;
  }
}

/**
 * Terminal positions need no search. Stockfish reports no score for them, so
 * convert checkmate/stalemate into the same centipawn scale used elsewhere.
 */
function terminalResult(fen: string): EnginePositionResult | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  if (!chess.isGameOver()) return null;

  if (chess.isCheckmate()) {
    // The side to move is checkmated, so the other side won.
    const whiteWins = chess.turn() === "b";
    return {
      scoreWhite: whiteWins ? MATE_SCORE : -MATE_SCORE,
      mateIn: whiteWins ? 1 : -1,
      bestUci: null,
      bestSan: null,
    };
  }

  return { scoreWhite: 0, mateIn: null, bestUci: null, bestSan: null };
}

function normalizeScore(
  fen: string,
  cp: number | null,
  mate: number | null,
): { scoreWhite: number; mateIn: number | null } {
  const turn = fen.split(" ")[1] === "b" ? "b" : "w";
  const sign = turn === "w" ? 1 : -1;

  if (mate !== null) {
    const magnitude = MATE_SCORE - Math.min(Math.abs(mate), 50) * 100;
    return {
      scoreWhite: sign * (mate > 0 ? magnitude : -magnitude),
      mateIn: sign * mate,
    };
  }

  return { scoreWhite: sign * (cp ?? 0), mateIn: null };
}

function analyzeFens(
  binary: string,
  fens: string[],
  depth: number,
): Promise<EnginePositionResult[]> {
  return new Promise((resolve, reject) => {
    const engine = spawn(binary, [], { stdio: ["pipe", "pipe", "pipe"] });
    const results: Array<EnginePositionResult | undefined> = new Array(
      fens.length,
    );
    let stdoutBuffer = "";
    let currentIndex = -1;
    let currentCp: number | null = null;
    let currentMate: number | null = null;
    let index = 0;
    let started = false;
    let finished = false;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      try {
        engine.kill();
      } catch {
        // Process already exited.
      }
    };

    const fail = (error: Error) => {
      cleanup();
      reject(error);
    };

    const timeout = setTimeout(() => {
      fail(new Error("Stockfish review timed out."));
    }, ENGINE_TIMEOUT_MS);

    const send = (command: string) => {
      if (finished) return;
      engine.stdin.write(`${command}\n`);
    };

    const finish = () => {
      cleanup();
      resolve(results as EnginePositionResult[]);
    };

    const nextPosition = () => {
      while (index < fens.length) {
        const positionIndex = index++;
        const terminal = terminalResult(fens[positionIndex]);
        if (terminal) {
          results[positionIndex] = terminal;
          continue;
        }
        currentIndex = positionIndex;
        currentCp = null;
        currentMate = null;
        send(`position fen ${fens[positionIndex]}`);
        send(`go depth ${depth}`);
        return;
      }
      send("quit");
      finish();
    };

    const handleInfo = (line: string) => {
      // Keep the last complete score line; it is the deepest result.
      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      if (cpMatch) {
        currentCp = Number.parseInt(cpMatch[1], 10);
        currentMate = null;
      } else if (mateMatch) {
        currentMate = Number.parseInt(mateMatch[1], 10);
        currentCp = null;
      }
    };

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      if (line === "uciok") {
        send("setoption name Threads value 1");
        send("setoption name Hash value 16");
        send("isready");
        return;
      }

      if (line === "readyok" && !started) {
        started = true;
        nextPosition();
        return;
      }

      if (line.startsWith("info ")) {
        handleInfo(line);
        return;
      }

      if (line.startsWith("bestmove ")) {
        const fen = fens[currentIndex];
        if (!fen) return;
        const uci = line.split(/\s+/)[1] ?? null;
        const normalized = normalizeScore(fen, currentCp, currentMate);
        results[currentIndex] = {
          ...normalized,
          bestUci: uci === "(none)" ? null : uci,
          bestSan: uciToSan(fen, uci),
        };
        nextPosition();
      }
    };

    engine.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      let newline = stdoutBuffer.indexOf("\n");
      while (newline >= 0) {
        const line = stdoutBuffer.slice(0, newline);
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        try {
          handleLine(line);
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        newline = stdoutBuffer.indexOf("\n");
      }
    });

    engine.on("error", (error) => fail(error));
    engine.on("exit", (code) => {
      if (finished) return;
      if (results.every((result) => result !== undefined)) {
        cleanup();
        resolve(results as EnginePositionResult[]);
      } else {
        fail(new Error(`Stockfish exited early (code ${code ?? "unknown"}).`));
      }
    });

    engine.stdin.on("error", () => {
      // Exit handling reports the useful error.
    });

    send("uci");
  });
}

export async function POST(request: Request) {
  let payload: ReviewRequest;
  try {
    payload = (await request.json()) as ReviewRequest;
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(payload.fens) || payload.fens.length === 0) {
    return NextResponse.json(
      { detail: "Request body must include a non-empty fens array." },
      { status: 400 },
    );
  }

  if (payload.fens.length > MAX_POSITIONS) {
    return NextResponse.json(
      { detail: `At most ${MAX_POSITIONS} positions per request.` },
      { status: 400 },
    );
  }

  const fens: string[] = [];
  for (const candidate of payload.fens) {
    if (typeof candidate !== "string") {
      return NextResponse.json(
        { detail: "Every FEN must be a string." },
        { status: 400 },
      );
    }
    try {
      new Chess(candidate);
    } catch {
      return NextResponse.json(
        { detail: `Invalid FEN: ${candidate}` },
        { status: 400 },
      );
    }
    fens.push(candidate);
  }

  const requestedDepth =
    typeof payload.depth === "number" && Number.isFinite(payload.depth)
      ? Math.round(payload.depth)
      : DEFAULT_DEPTH;
  const depth = Math.max(MIN_DEPTH, Math.min(MAX_DEPTH, requestedDepth));

  const binary = resolveStockfishPath();
  if (!binary) {
    return NextResponse.json(
      {
        detail:
          "Stockfish binary not found. Set STOCKFISH_PATH or place it at backend/stockfish.",
      },
      { status: 503 },
    );
  }

  try {
    const positions = await analyzeFens(binary, fens, depth);
    return NextResponse.json({ engine: "stockfish", depth, positions });
  } catch (error) {
    return NextResponse.json(
      {
        detail: `${
          error instanceof Error ? error.message : "Stockfish analysis failed."
        } (binary: ${binary})`,
      },
      { status: 502 },
    );
  }
}
