import { Chess } from 'chess.js';
import * as E from './engine';
import { OPENING_LINES } from './bots';

export type MoveClass = 'book' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface AnalysedMove {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: 'w' | 'b';
  /** Evaluation after the move, in centipawns from White's point of view (mates clamp to ±1000). */
  cp: number;
  /** Moves to mate after this move (positive = White mates), or null. */
  mate: number | null;
  /** The engine's preferred move in the position before this one (UCI) and in SAN. */
  best: string | null;
  bestSan: string | null;
  cls: MoveClass;
  /** Win-probability points lost versus the best move, 0–100. */
  loss: number;
}

export interface Analysis {
  v: 1;
  /** Evaluation of the starting position (White's view). */
  startCp: number;
  moves: AnalysedMove[];
  accuracy: { w: number; b: number };
  counts: { w: Record<MoveClass, number>; b: Record<MoveClass, number> };
  /** Rough search time per position, for display. */
  msPerPosition: number;
}

export const CLASS_META: Record<MoveClass, { label: string; color: string; mark: string }> = {
  book: { label: 'Book', color: '#A88865', mark: '' },
  best: { label: 'Best', color: '#81B64C', mark: '' },
  good: { label: 'Good', color: '#96AF8B', mark: '' },
  inaccuracy: { label: 'Inaccuracy', color: '#F7C631', mark: '?!' },
  mistake: { label: 'Mistake', color: '#E58F2A', mark: '?' },
  blunder: { label: 'Blunder', color: '#CA3431', mark: '??' },
};

const CLAMP = 1000;
const clampCp = (cp: number) => Math.max(-CLAMP, Math.min(CLAMP, cp));

/** Probability-style score in [0,100] for the side the centipawns favour (Lichess' curve). */
export function winPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clampCp(cp))) - 1);
}

export function moveAccuracy(loss: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

export function classify(loss: number, playedBest: boolean): MoveClass {
  if (playedBest) return 'best';
  if (loss >= 30) return 'blunder';
  if (loss >= 20) return 'mistake';
  if (loss >= 10) return 'inaccuracy';
  return 'good';
}

export function formatEval(cp: number, mate: number | null): string {
  if (mate != null) return mate === 0 ? '#' : `M${Math.abs(mate)}`;
  const v = cp / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

const emptyCounts = (): Record<MoveClass, number> => ({ book: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 });

function isBookMove(ucis: string[], index: number): boolean {
  if (index >= 14) return false;
  for (const line of OPENING_LINES) {
    const parts = line.split(' ');
    if (parts.length <= index) continue;
    let ok = true;
    for (let i = 0; i <= index; i++) if (parts[i] !== ucis[i]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export interface AnalyseOptions {
  /** Search time per position. */
  timeMs?: number;
  maxDepth?: number;
  onProgress?: (done: number, total: number) => void;
  shouldCancel?: () => boolean;
}

/**
 * Analyse a finished game given as SAN moves from the starting position.
 * One search per position; yields to the UI between positions. Returns null if cancelled
 * or if the moves do not replay legally.
 */
export async function analyseGame(sans: string[], opts: AnalyseOptions = {}): Promise<Analysis | null> {
  const timeMs = opts.timeMs ?? 220;
  const maxDepth = opts.maxDepth ?? 12;

  const chess = new Chess();
  const fens = [chess.fen()];
  const rec: { san: string; uci: string; from: string; to: string; color: 'w' | 'b' }[] = [];
  for (const san of sans) {
    let mv;
    try { mv = chess.move(san); } catch { return null; }
    rec.push({ san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), from: mv.from, to: mv.to, color: mv.color });
    fens.push(chess.fen());
  }
  const n = rec.length;
  if (n === 0) return null;

  // one search per position: score from the side-to-move's view + its best move
  const sc: number[] = [];
  const bestUci: (string | null)[] = [];
  E.newGame();
  for (let i = 0; i <= n; i++) {
    if (opts.shouldCancel?.()) return null;
    E.setPosition([], fens[i]);
    const r = E.search({ maxDepth, timeMs, analyse: true });
    sc.push(r.score);
    bestUci.push(r.move);
    opts.onProgress?.(i + 1, n + 1);
    await tick();
  }

  const turnAt = (i: number): 'w' | 'b' => fens[i].split(' ')[1] as 'w' | 'b';
  const mateIn = (s: number) => Math.ceil((E.MATE - Math.abs(s)) / 2);
  const whiteCp = (i: number) => {
    const s = turnAt(i) === 'w' ? sc[i] : -sc[i];
    return clampCp(s);
  };
  const whiteMate = (i: number): number | null => {
    if (Math.abs(sc[i]) <= E.MATE - 1000) return null;
    const whiteWins = (turnAt(i) === 'w') === sc[i] > 0;
    return (whiteWins ? 1 : -1) * Math.max(0, mateIn(sc[i]));
  };

  const ucis = rec.map((m) => m.uci);
  const moves: AnalysedMove[] = [];
  const accSum = { w: 0, b: 0 };
  const accN = { w: 0, b: 0 };
  const counts = { w: emptyCounts(), b: emptyCounts() };

  for (let i = 1; i <= n; i++) {
    const m = rec[i - 1];
    // mover's view before (best available) and after (what they actually got)
    const before = clampCp(sc[i - 1]);
    const after = clampCp(-sc[i]);
    const playedBest = bestUci[i - 1] === m.uci;
    const loss = playedBest ? 0 : Math.max(0, winPct(before) - winPct(after));
    let cls = classify(loss, playedBest);
    if (isBookMove(ucis, i - 1)) cls = 'book';

    let bestSan: string | null = null;
    const b = bestUci[i - 1];
    if (b) {
      try { bestSan = new Chess(fens[i - 1]).move({ from: b.slice(0, 2), to: b.slice(2, 4), promotion: b[4] }).san; } catch { bestSan = null; }
    }
    moves.push({
      san: m.san, uci: m.uci, from: m.from, to: m.to, color: m.color,
      cp: whiteCp(i), mate: whiteMate(i), best: b, bestSan, cls, loss: Math.round(loss * 10) / 10,
    });
    accSum[m.color] += moveAccuracy(loss);
    accN[m.color] += 1;
    counts[m.color][cls] += 1;
  }

  return {
    v: 1,
    startCp: whiteCp(0),
    moves,
    accuracy: {
      w: accN.w ? Math.round((accSum.w / accN.w) * 10) / 10 : 0,
      b: accN.b ? Math.round((accSum.b / accN.b) * 10) / 10 : 0,
    },
    counts,
    msPerPosition: timeMs,
  };
}
