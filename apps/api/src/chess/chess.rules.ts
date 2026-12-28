import { Chess, Color } from 'chess.js';

export type ChessCategory = 'bullet' | 'blitz' | 'rapid' | 'untimed';
export const RATED_CATEGORIES: ChessCategory[] = ['bullet', 'blitz', 'rapid'];
export const START_RATING = 1200;

// chess.com style speed buckets, using the usual "base + 40 × increment"
// estimate so 3|2 is Blitz and 10|0 is Rapid.
export function categoryFor(baseSeconds: number, incrementSeconds: number): ChessCategory {
  if (baseSeconds <= 0) return 'untimed';
  const estimated = baseSeconds + 40 * incrementSeconds;
  if (estimated < 180) return 'bullet';
  if (estimated < 600) return 'blitz';
  return 'rapid';
}

export function kFactor(games: number, rating: number): number {
  if (games < 20) return 40; // provisional: ratings move quickly
  if (rating >= 2400) return 10;
  return 20;
}

export function expectedScore(own: number, opponent: number): number {
  return 1 / (1 + Math.pow(10, (opponent - own) / 400));
}

/** New rating after a game. score: 1 win, 0.5 draw, 0 loss. */
export function nextRating(
  own: number,
  opponent: number,
  score: 0 | 0.5 | 1,
  games: number,
): number {
  const delta = Math.round(kFactor(games, own) * (score - expectedScore(own, opponent)));
  return Math.max(100, own + delta);
}

/**
 * FIDE: if a player runs out of time but the opponent could never checkmate
 * with the material they have left, the game is a draw, not a loss.
 */
export function hasMatingMaterial(chess: Chess, color: Color): boolean {
  let minors = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== color) continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return true;
      if (sq.type === 'b' || sq.type === 'n') minors += 1;
    }
  }
  return minors >= 2;
}

/** How wide the rating window is for matchmaking after waiting this long. */
export function matchWindow(waitedMs: number): number {
  return 100 + Math.floor(waitedMs / 1000) * 30;
}

export const FIRST_MOVE_GRACE_MS = 30_000;
