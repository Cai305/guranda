import AsyncStorage from '@react-native-async-storage/async-storage';
import raw from '../../data/chessPuzzles.json';

/**
 * Puzzles are generated from engine self-play (see scripts/generate-chess-puzzles.mjs).
 * `fen` is the position BEFORE the opponent's last move; `moves[0]` is that move and the
 * rest alternate player, opponent, player…, ending on the player's winning move.
 * Ratings are estimates from how deep a search has to look to find the first move.
 */
export type PuzzleTheme = 'mate1' | 'mate2' | 'mate3' | 'material';
export interface Puzzle {
  id: string;
  fen: string;
  moves: string[];
  rating: number;
  theme: PuzzleTheme;
}

export const PUZZLES: Puzzle[] = raw as Puzzle[];

export const THEME_LABEL: Record<PuzzleTheme | 'all', string> = {
  all: 'All puzzles',
  mate1: 'Mate in 1',
  mate2: 'Mate in 2',
  mate3: 'Mate in 3',
  material: 'Win material',
};

export const THEME_ICON: Record<PuzzleTheme | 'all', string> = {
  all: 'extension-puzzle',
  mate1: 'skull',
  mate2: 'skull',
  mate3: 'skull',
  material: 'trending-up',
};

/** Themes that actually have puzzles, with counts. */
export function availableThemes(): { id: PuzzleTheme | 'all'; count: number }[] {
  const counts: Partial<Record<PuzzleTheme, number>> = {};
  for (const p of PUZZLES) counts[p.theme] = (counts[p.theme] ?? 0) + 1;
  const out: { id: PuzzleTheme | 'all'; count: number }[] = [{ id: 'all', count: PUZZLES.length }];
  for (const t of ['mate1', 'mate2', 'mate3', 'material'] as PuzzleTheme[]) if ((counts[t] ?? 0) >= 5) out.push({ id: t, count: counts[t]! });
  return out;
}

// ── player stats (kept on the device) ──────────────────────────────────────
export interface PuzzleStats {
  rating: number;
  attempts: number;
  solved: number;
  streak: number;
  bestStreak: number;
  /** Puzzle ids already finished, most recent last. */
  done: string[];
  /** Local date (YYYY-MM-DD) the daily puzzle was last completed. */
  dailyDone: string | null;
}

export const START_PUZZLE_RATING = 900;
const KEY = 'chess.puzzle.stats';

export const DEFAULT_STATS: PuzzleStats = {
  rating: START_PUZZLE_RATING, attempts: 0, solved: 0, streak: 0, bestStreak: 0, done: [], dailyDone: null,
};

export async function loadPuzzleStats(): Promise<PuzzleStats> {
  try {
    const r = await AsyncStorage.getItem(KEY);
    return r ? { ...DEFAULT_STATS, ...(JSON.parse(r) as Partial<PuzzleStats>) } : DEFAULT_STATS;
  } catch { return DEFAULT_STATS; }
}
export async function savePuzzleStats(s: PuzzleStats) {
  try { await AsyncStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

/** Standard Elo against the puzzle's rating; bigger steps while the rating is still settling. */
export function ratingDelta(stats: PuzzleStats, puzzle: Puzzle, solvedClean: boolean): number {
  const k = stats.attempts < 15 ? 40 : 24;
  const expected = 1 / (1 + Math.pow(10, (puzzle.rating - stats.rating) / 400));
  return Math.round(k * ((solvedClean ? 1 : 0) - expected));
}

/** Record the outcome of one puzzle attempt. `clean` = solved without mistakes, hints or peeking. */
export function applyAttempt(stats: PuzzleStats, puzzle: Puzzle, clean: boolean): { stats: PuzzleStats; delta: number } {
  const delta = ratingDelta(stats, puzzle, clean);
  const streak = clean ? stats.streak + 1 : 0;
  const done = stats.done.includes(puzzle.id) ? stats.done : [...stats.done, puzzle.id].slice(-2000);
  return {
    delta,
    stats: {
      ...stats,
      rating: Math.max(100, stats.rating + delta),
      attempts: stats.attempts + 1,
      solved: stats.solved + (clean ? 1 : 0),
      streak,
      bestStreak: Math.max(stats.bestStreak, streak),
      done,
    },
  };
}

/** Next puzzle: unseen ones first, close to the player's rating, with a little randomness. */
export function pickPuzzle(stats: PuzzleStats, theme: PuzzleTheme | 'all', avoidId?: string): Puzzle | null {
  let pool = PUZZLES.filter((p) => (theme === 'all' || p.theme === theme) && p.id !== avoidId);
  if (!pool.length) return null;
  const doneSet = new Set(stats.done);
  const fresh = pool.filter((p) => !doneSet.has(p.id));
  if (fresh.length) pool = fresh;
  const target = stats.rating + (Math.random() * 160 - 80);
  pool = pool.slice().sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
  const top = pool.slice(0, Math.min(6, pool.length));
  return top[Math.floor(Math.random() * top.length)];
}

export function todayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** The same puzzle for everyone on a given day. */
export function dailyPuzzle(d = new Date()): Puzzle | null {
  if (!PUZZLES.length) return null;
  const dayNumber = Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  return PUZZLES[((dayNumber * 7919) % PUZZLES.length + PUZZLES.length) % PUZZLES.length];
}

export function puzzleById(id: string): Puzzle | undefined { return PUZZLES.find((p) => p.id === id); }
