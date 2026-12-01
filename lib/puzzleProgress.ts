/**
 * Unified profile XP / leveling economy for the Training Arena.
 *
 * XP sources: puzzle solves (scaled by rating band × streak × no-hint
 * bonus), lesson completions, analyzed games, completed games (win/draw/loss),
 * and great/brilliant moves played on the board. Levels follow chess.com-
 * style tiers; each level raises the max puzzle rating served. Persisted to
 * localStorage under "sentio-puzzle-progress-v1".
 */

import type { ThemeStats } from "./puzzles";

export type PuzzleProgress = {
  xp: number;
  /** Curve release used when this progress was last migrated/saved. */
  curveVersion?: number;
  /**
   * Backward-compatibility floor: a player who levelled under the old
   * (cheaper) curve is never displayed below this level, even though the
   * rebalanced curve needs more XP per level. Set once at migration time.
   */
  levelFloor?: number;
  currentStreak: number;
  bestStreak: number;
  solvedIds: string[];
  themeStats: ThemeStats;
  bestScores: { rush: number; survival: number };
  lessonsCompleted: string[];
  lessonMastery: Record<string, LessonMastery>;
  reviewLessonIds: string[];
  quizTotals: QuizTotals;
  gamesAnalyzed: number;
  /** Rewarded in-game moves (great + brilliant). */
  greatMoves: number;
  /** Subset of greatMoves that earned the top tier. */
  brilliantMoves: number;
  gamesPlayed: number;
  gamesWon: number;
  gamesDrawn: number;
  gamesLost: number;
  gamesResigned: number;
};

export type LessonMastery = {
  attempts: number;
  solved: number;
  firstTrySolved: number;
  hintsUsed: number;
  lastAttemptAt: string;
};

export type QuizTotals = {
  attempted: number;
  solved: number;
  firstTrySolved: number;
  hintsUsed: number;
};

export const PROGRESS_STORAGE_KEY = "sentio-puzzle-progress-v1";

/**
 * Current leveling-curve release. v2 is the rebalanced curve; it needs more
 * XP per level than v1 at high levels so progression slows down meaningfully.
 * We never delete stored XP, and a legacy floor keeps old players from being
 * demoted.
 */
export const CURVE_VERSION = 2;

/** Leveling-curve parameters used before the rebalance (kept for migration). */
const LEGACY_LEVEL_STEP = 120;
const LEGACY_LEVEL_GROWTH = 12;

/** Rebalanced curve: rewards feel quick early, then slow down. */
const LEVEL_BASE_XP = 100;
const LEVEL_GROWTH = 25;

export const TIERS = [
  { name: "Bronze", minLevel: 1, color: "#cd7f32" },
  { name: "Silver", minLevel: 5, color: "#c0c0c0" },
  { name: "Gold", minLevel: 10, color: "#ffd700" },
  { name: "Platinum", minLevel: 16, color: "#7de3e0" },
  { name: "Diamond", minLevel: 23, color: "#60a5fa" },
  { name: "Legend", minLevel: 31, color: "#f472b6" },
] as const;

/** Cumulative XP required to have reached `level` under the current curve. */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  const k = level - 1;
  return LEVEL_BASE_XP * k + (LEVEL_GROWTH * k * (k - 1)) / 2;
}

/** Highest level a given (non-migrated) XP reaches under the current curve. */
export function levelFromXp(xp: number): number {
  let level = 1;
  while (xp >= xpForLevel(level + 1) && level < 99) level++;
  return level;
}

/** Cumulative XP required for `level` under the pre-rebalance curve. */
function legacyXpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) {
    total += LEGACY_LEVEL_STEP + (l - 1) * LEGACY_LEVEL_GROWTH;
  }
  return total;
}

/** Level a given XP reached under the old curve (used for the migration floor). */
function legacyLevelFromXp(xp: number): number {
  let level = 1;
  while (xp >= legacyXpForLevel(level + 1) && level < 99) level++;
  return level;
}

/**
 * Effective level for a stored profile: the rebalanced-curve result, never
 * lower than a legacy migration floor so an established player is not demoted.
 */
export function progressLevel(
  progress: Pick<PuzzleProgress, "xp" | "levelFloor">,
): number {
  const current = levelFromXp(progress.xp);
  const floor = progress.levelFloor ?? 1;
  return Math.max(current, Math.min(99, floor));
}

/**
 * Rewrite legacy (v1) storage in place: stamp the current curve version and,
 * when needed, capture a level floor derived from the old curve so the
 * rebalance never demotes an established player. Idempotent for current data.
 */
export function migrateProgress(progress: PuzzleProgress): PuzzleProgress {
  if (progress.curveVersion === CURVE_VERSION) return progress;
  const floor =
    progress.levelFloor != null
      ? progress.levelFloor
      : legacyLevelFromXp(progress.xp);
  return { ...progress, curveVersion: CURVE_VERSION, levelFloor: floor };
}

export function tierForLevel(level: number): { name: string; color: string } {
  let current: { name: string; color: string } = TIERS[0];
  for (const tier of TIERS) {
    if (level >= tier.minLevel) current = tier;
  }
  return { name: current.name, color: current.color };
}

/** Highest puzzle rating this progress may be served. */
export function maxRatingForLevel(level: number): number {
  return Math.min(2200, 800 + level * 90);
}

/** Total puzzles solved across every tactical theme. */
export function puzzleSolveCount(
  progress: Pick<PuzzleProgress, "themeStats">,
): number {
  return Object.values(progress.themeStats).reduce(
    (total, stats) => total + stats.solved,
    0,
  );
}

export type Achievement = {
  id: string;
  title: string;
  description: string;
  icon: string;
  progress: number;
  target: number;
  unlocked: boolean;
};

type AchievementDef = Omit<Achievement, "progress" | "unlocked"> & {
  measure: (progress: PuzzleProgress) => number;
};

/**
 * Derived trophy cabinet. Achievements are computed from stored stats rather
 * than persisted separately, so they migrate for free and can never drift out
 * of sync with the actual progress numbers.
 */
const ACHIEVEMENT_DEFS: readonly AchievementDef[] = [
  {
    id: "first_steps",
    title: "First Steps",
    description: "Solve a puzzle or complete a quiz.",
    icon: "🌱",
    target: 1,
    measure: (progress) =>
      puzzleSolveCount(progress) + progress.quizTotals.solved,
  },
  {
    id: "hot_streak",
    title: "Hot Streak",
    description: "Reach a 5-solve streak.",
    icon: "🔥",
    target: 5,
    measure: (progress) => progress.bestStreak,
  },
  {
    id: "tactician",
    title: "Tactician",
    description: "Solve 25 puzzles.",
    icon: "🧩",
    target: 25,
    measure: (progress) => puzzleSolveCount(progress),
  },
  {
    id: "great_moves",
    title: "Great Moves",
    description: "Play 10 rewarded great moves.",
    icon: "⚡",
    target: 10,
    measure: (progress) => progress.greatMoves,
  },
  {
    id: "brilliant_mind",
    title: "Brilliant Mind",
    description: "Play 3 brilliant moves.",
    icon: "💎",
    target: 3,
    measure: (progress) => progress.brilliantMoves,
  },
  {
    id: "winner",
    title: "Winner",
    description: "Win a game against Sentio.",
    icon: "🏆",
    target: 1,
    measure: (progress) => progress.gamesWon,
  },
  {
    id: "peacemaker",
    title: "Peacemaker",
    description: "Draw a game against Sentio.",
    icon: "🤝",
    target: 1,
    measure: (progress) => progress.gamesDrawn,
  },
  {
    id: "scholar",
    title: "Scholar",
    description: "Master 5 training positions.",
    icon: "📚",
    target: 5,
    measure: (progress) => progress.lessonsCompleted.length,
  },
  {
    id: "quiz_ace",
    title: "Quiz Ace",
    description: "Solve 10 quizzes on the first try.",
    icon: "🎯",
    target: 10,
    measure: (progress) => progress.quizTotals.firstTrySolved,
  },
  {
    id: "marathoner",
    title: "Marathoner",
    description: "Score 10+ in Puzzle Rush.",
    icon: "⏱️",
    target: 10,
    measure: (progress) => progress.bestScores.rush,
  },
];

/** Achievement definitions with the player's current progress filled in. */
export function achievementsFor(progress: PuzzleProgress): Achievement[] {
  return ACHIEVEMENT_DEFS.map((definition) => {
    const current = Math.max(
      0,
      Math.min(definition.target, definition.measure(progress)),
    );
    return {
      id: definition.id,
      title: definition.title,
      description: definition.description,
      icon: definition.icon,
      progress: current,
      target: definition.target,
      unlocked: current >= definition.target,
    };
  });
}

export function emptyProgress(): PuzzleProgress {
  return {
    xp: 0,
    curveVersion: CURVE_VERSION,
    levelFloor: 1,
    currentStreak: 0,
    bestStreak: 0,
    solvedIds: [],
    themeStats: {},
    bestScores: { rush: 0, survival: 0 },
    lessonsCompleted: [],
    lessonMastery: {},
    reviewLessonIds: [],
    quizTotals: { attempted: 0, solved: 0, firstTrySolved: 0, hintsUsed: 0 },
    gamesAnalyzed: 0,
    greatMoves: 0,
    brilliantMoves: 0,
    gamesPlayed: 0,
    gamesWon: 0,
    gamesDrawn: 0,
    gamesLost: 0,
    gamesResigned: 0,
  };
}

export function loadProgress(): PuzzleProgress {
  if (typeof window === "undefined") return emptyProgress();
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<PuzzleProgress>;
    const empty = emptyProgress();
    const merged: PuzzleProgress = {
      ...empty,
      ...parsed,
      bestScores: { ...empty.bestScores, ...parsed.bestScores },
      lessonMastery: parsed.lessonMastery ?? empty.lessonMastery,
      reviewLessonIds: parsed.reviewLessonIds ?? empty.reviewLessonIds,
      quizTotals: { ...empty.quizTotals, ...parsed.quizTotals },
      // Pass stored curve fields through explicitly (not the empty defaults) so
      // legacy data without them is recognised and gets a migration floor.
      curveVersion: parsed.curveVersion,
      levelFloor: parsed.levelFloor,
    };
    return migrateProgress(merged);
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(progress: PuzzleProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify(progress),
    );
  } catch {
    // Storage unavailable — progress stays in memory for the session.
  }
}

/** Base XP for a puzzle of a given rating. */
function baseXp(rating: number): number {
  return 8 + Math.round(rating / 100);
}

export type SolveInput = {
  rating: number;
  solved: boolean;
  usedHint: boolean;
  theme: string;
};

export type SolveOutcome = {
  progress: PuzzleProgress;
  xpGained: number;
  leveledUp: boolean;
};

function cloneStats(stats: ThemeStats): ThemeStats {
  return Object.fromEntries(
    Object.entries(stats).map(([k, v]) => [k, { ...v }]),
  );
}

/**
 * Apply one puzzle attempt: updates streak, per-theme stats and XP.
 * Failing breaks the streak and grants nothing. Puzzle-id bookkeeping is
 * the caller's job (markPuzzleSolved).
 */
export function applySolveResult(
  previous: PuzzleProgress,
  input: SolveInput,
): SolveOutcome {
  const progress: PuzzleProgress = {
    ...previous,
    themeStats: cloneStats(previous.themeStats),
    solvedIds: [...previous.solvedIds],
    lessonsCompleted: [...previous.lessonsCompleted],
    bestScores: { ...previous.bestScores },
  };
  const stats = progress.themeStats[input.theme] ?? {
    solved: 0,
    failed: 0,
  };
  progress.themeStats[input.theme] = stats;

  if (!input.solved) {
    stats.failed += 1;
    progress.currentStreak = 0;
    return { progress, xpGained: 0, leveledUp: false };
  }

  stats.solved += 1;
  progress.currentStreak += 1;
  progress.bestStreak = Math.max(progress.bestStreak, progress.currentStreak);

  const streakMult = 1 + Math.min(progress.currentStreak - 1, 5) * 0.1;
  let gained = Math.round(baseXp(input.rating) * streakMult);
  if (input.usedHint) gained = Math.round(gained / 2);

  const beforeLevel = levelFromXp(progress.xp);
  progress.xp += gained;

  return {
    progress,
    xpGained: gained,
    leveledUp: levelFromXp(progress.xp) > beforeLevel,
  };
}

/**
 * Mark a puzzle solved once (idempotent). The tracked-id list is capped so
 * localStorage can't grow without bound; oldest ids fall off first (they may
 * resurface much later, which doubles as light spaced repetition).
 */
export const MAX_TRACKED_SOLVED_IDS = 1000;

export function markPuzzleSolved(
  progress: PuzzleProgress,
  puzzleId: string,
): PuzzleProgress {
  if (progress.solvedIds.includes(puzzleId)) return progress;
  return {
    ...progress,
    solvedIds: [...progress.solvedIds, puzzleId].slice(
      -MAX_TRACKED_SOLVED_IDS,
    ),
  };
}

export const LESSON_XP = 40;
export const ANALYSIS_XP = 15;
export const GAME_WIN_XP = 30;
export const GAME_DRAW_XP = 15;
export const GAME_LOSS_XP = 5;
export const GAME_RESIGN_XP = 0;

export type GameResult = "win" | "draw" | "loss" | "resign";

/** XP for in-game tactical highlights, detected by lib/moveRewards.ts. */
export const GREAT_MOVE_XP = {
  great: 8,
  brilliant: 15,
} as const;
export type GreatMoveTier = keyof typeof GREAT_MOVE_XP;

/** First completion of a lesson grants bonus XP; repeats are free. */
export function completeLesson(
  previous: PuzzleProgress,
  lessonId: string,
): SolveOutcome {
  if (previous.lessonsCompleted.includes(lessonId)) {
    return { progress: previous, xpGained: 0, leveledUp: false };
  }
  const progress: PuzzleProgress = {
    ...previous,
    lessonsCompleted: [...previous.lessonsCompleted, lessonId],
  };
  const beforeLevel = levelFromXp(progress.xp);
  progress.xp += LESSON_XP;
  return {
    progress,
    xpGained: LESSON_XP,
    leveledUp: levelFromXp(progress.xp) > beforeLevel,
  };
}

export type LessonAttemptInput = {
  lessonId: string;
  solved: boolean;
  firstTry: boolean;
  hintsUsed: number;
};

/** Record an interactive lesson attempt and maintain the spaced-review queue. */
export function recordLessonAttempt(
  previous: PuzzleProgress,
  input: LessonAttemptInput,
): SolveOutcome {
  const existing = previous.lessonMastery[input.lessonId] ?? {
    attempts: 0,
    solved: 0,
    firstTrySolved: 0,
    hintsUsed: 0,
    lastAttemptAt: "",
  };
  const lessonMastery = {
    ...previous.lessonMastery,
    [input.lessonId]: {
      attempts: existing.attempts + 1,
      solved: existing.solved + (input.solved ? 1 : 0),
      firstTrySolved:
        existing.firstTrySolved + (input.solved && input.firstTry ? 1 : 0),
      hintsUsed: existing.hintsUsed + Math.max(0, input.hintsUsed),
      lastAttemptAt: new Date().toISOString(),
    },
  };
  const review = new Set(previous.reviewLessonIds);
  if (input.solved && input.firstTry && input.hintsUsed === 0) {
    review.delete(input.lessonId);
  } else {
    review.add(input.lessonId);
  }
  const quizTotals: QuizTotals = {
    attempted: previous.quizTotals.attempted + 1,
    solved: previous.quizTotals.solved + (input.solved ? 1 : 0),
    firstTrySolved:
      previous.quizTotals.firstTrySolved +
      (input.solved && input.firstTry ? 1 : 0),
    hintsUsed: previous.quizTotals.hintsUsed + Math.max(0, input.hintsUsed),
  };
  const tracked: PuzzleProgress = {
    ...previous,
    lessonMastery,
    reviewLessonIds: [...review],
    quizTotals,
  };
  if (!input.solved) {
    return { progress: tracked, xpGained: 0, leveledUp: false };
  }
  return completeLesson(tracked, input.lessonId);
}

export function recordAnalyzedGame(previous: PuzzleProgress): SolveOutcome {
  const progress: PuzzleProgress = { ...previous };
  progress.gamesAnalyzed += 1;
  const beforeLevel = levelFromXp(progress.xp);
  progress.xp += ANALYSIS_XP;
  return {
    progress,
    xpGained: ANALYSIS_XP,
    leveledUp: levelFromXp(progress.xp) > beforeLevel,
  };
}

/**
 * Bank the result of a board game. Draws and losses still grant a small
 * completion reward; resignation is sportsmanlike but earns no XP so the
 * fastest path to levels stays on the board.
 */
export function recordGameResult(
  previous: PuzzleProgress,
  result: GameResult,
): SolveOutcome {
  const xpByResult: Record<GameResult, number> = {
    win: GAME_WIN_XP,
    draw: GAME_DRAW_XP,
    loss: GAME_LOSS_XP,
    resign: GAME_RESIGN_XP,
  };
  const progress: PuzzleProgress = {
    ...previous,
    gamesPlayed: previous.gamesPlayed + 1,
    gamesWon: previous.gamesWon + (result === "win" ? 1 : 0),
    gamesDrawn: previous.gamesDrawn + (result === "draw" ? 1 : 0),
    gamesLost:
      previous.gamesLost + (result === "loss" || result === "resign" ? 1 : 0),
    gamesResigned: previous.gamesResigned + (result === "resign" ? 1 : 0),
  };
  const gained = xpByResult[result];
  const beforeLevel = levelFromXp(progress.xp);
  progress.xp += gained;
  return {
    progress,
    xpGained: gained,
    leveledUp: levelFromXp(progress.xp) > beforeLevel,
  };
}

/** Winning a board game grants XP toward the overall training level. */
export function recordGameWin(previous: PuzzleProgress): SolveOutcome {
  return recordGameResult(previous, "win");
}

/** Reward a great or brilliant move played on the board. */
export function recordGreatMove(
  previous: PuzzleProgress,
  tier: GreatMoveTier,
  amount: number = GREAT_MOVE_XP[tier],
): SolveOutcome {
  const progress: PuzzleProgress = {
    ...previous,
    greatMoves: previous.greatMoves + 1,
    brilliantMoves:
      previous.brilliantMoves + (tier === "brilliant" ? 1 : 0),
  };
  const gained = Math.max(0, Math.round(amount));
  const beforeLevel = levelFromXp(progress.xp);
  progress.xp += gained;
  return {
    progress,
    xpGained: gained,
    leveledUp: levelFromXp(progress.xp) > beforeLevel,
  };
}

export function recordRunScore(
  previous: PuzzleProgress,
  mode: "rush" | "survival",
  score: number,
): { progress: PuzzleProgress; newBest: boolean } {
  const prevBest =
    mode === "rush" ? previous.bestScores.rush : previous.bestScores.survival;
  const newBest = score > prevBest;
  return {
    progress: {
      ...previous,
      bestScores:
        mode === "rush"
          ? { ...previous.bestScores, rush: Math.max(prevBest, score) }
          : { ...previous.bestScores, survival: Math.max(prevBest, score) },
    },
    newBest,
  };
}
