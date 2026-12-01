import type { EnginePositionAnalysis } from "./reviewAnalysis";

type ReviewResponse = {
  engine?: string;
  depth?: number;
  positions?: EnginePositionAnalysis[];
  detail?: string;
};

/**
 * Ask the server-side Stockfish route to evaluate a game's positions.
 * `fens` should contain the position before every move plus the final one.
 */
export async function requestEngineReview(
  fens: string[],
  depth = 12,
): Promise<EnginePositionAnalysis[]> {
  const response = await fetch("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fens, depth }),
    cache: "no-store",
  });

  let body: ReviewResponse | null = null;
  try {
    body = (await response.json()) as ReviewResponse;
  } catch {
    body = null;
  }

  if (!response.ok || !Array.isArray(body?.positions)) {
    throw new Error(body?.detail ?? "Stockfish review request failed.");
  }

  return body.positions;
}
