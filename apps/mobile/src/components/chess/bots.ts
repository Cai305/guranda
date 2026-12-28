import * as E from './engine';

/**
 * Practice opponents. Strength comes from three dials:
 *  - depth / time: how far the engine looks
 *  - noise: random centipawn error added to each candidate move (human-looking slips)
 *  - blunder: chance of simply playing a random legal move
 * The ratings shown are *estimates* from bot-vs-bot play, not calibrated against humans.
 */
export interface Bot {
  id: string;
  name: string;
  tagline: string;
  tier: 'Beginner' | 'Intermediate' | 'Advanced' | 'Master';
  /** Estimated rating shown to the player. */
  rating: number;
  /** Avatar tile colour and Ionicons glyph. */
  color: string;
  icon: string;
  depth: number;
  timeMs: number;
  noise: number;
  blunder: number;
  /** How many plies of opening book it may follow (0 = none). */
  book: number;
  /** Artificial "thinking" delay range so quick replies don't feel robotic. */
  delay: [number, number];
}

export const BOTS: Bot[] = [
  { id: 'pip', name: 'Pip', tagline: 'Just learned how the pieces move', tier: 'Beginner', rating: 250, color: '#A6D75B', icon: 'happy', depth: 1, timeMs: 80, noise: 260, blunder: 0.3, book: 0, delay: [500, 1100] },
  { id: 'nelson', name: 'Nelson', tagline: 'Grabs anything that is not nailed down', tier: 'Beginner', rating: 450, color: '#F2B84B', icon: 'paw', depth: 1, timeMs: 80, noise: 170, blunder: 0.16, book: 0, delay: [500, 1100] },
  { id: 'maya', name: 'Maya', tagline: 'Plays fast, sees one trick ahead', tier: 'Beginner', rating: 650, color: '#E58B9E', icon: 'flower', depth: 2, timeMs: 120, noise: 130, blunder: 0.09, book: 2, delay: [450, 1000] },
  { id: 'teo', name: 'Teo', tagline: 'Solid basics, still leaves pieces hanging', tier: 'Intermediate', rating: 850, color: '#6DB6E8', icon: 'planet', depth: 2, timeMs: 150, noise: 80, blunder: 0.05, book: 4, delay: [400, 1000] },
  { id: 'isabel', name: 'Isabel', tagline: 'Club player who loves a good fork', tier: 'Intermediate', rating: 1100, color: '#B98AE0', icon: 'sparkles', depth: 3, timeMs: 250, noise: 50, blunder: 0.02, book: 6, delay: [400, 900] },
  { id: 'karim', name: 'Karim', tagline: 'Patient and tactical', tier: 'Intermediate', rating: 1350, color: '#5FC3A0', icon: 'leaf', depth: 3, timeMs: 350, noise: 28, blunder: 0.01, book: 8, delay: [400, 900] },
  { id: 'wally', name: 'Wally', tagline: 'Rarely drops a piece', tier: 'Advanced', rating: 1600, color: '#E0794A', icon: 'flame', depth: 4, timeMs: 500, noise: 14, blunder: 0, book: 10, delay: [350, 800] },
  { id: 'ada', name: 'Ada', tagline: 'Calculates deeply and punishes mistakes', tier: 'Advanced', rating: 1850, color: '#4A8FE0', icon: 'hardware-chip', depth: 6, timeMs: 700, noise: 0, blunder: 0, book: 12, delay: [300, 700] },
  { id: 'viktor', name: 'Viktor', tagline: 'Endgame grinder with a long memory', tier: 'Master', rating: 2000, color: '#8E6BD1', icon: 'skull', depth: 9, timeMs: 1100, noise: 0, blunder: 0, book: 16, delay: [200, 500] },
  { id: 'max', name: 'Max', tagline: 'Full strength. No mercy.', tier: 'Master', rating: 2150, color: '#2F3640', icon: 'flash', depth: 14, timeMs: 1800, noise: 0, blunder: 0, book: 20, delay: [200, 400] },
];

export function botById(id: string): Bot | undefined { return BOTS.find((b) => b.id === id); }

// ── opening book ───────────────────────────────────────────────────────────
const LINES = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7',
  'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6',
  'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6',
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5',
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6',
  'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7',
  'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8',
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5',
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8',
  'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8',
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5',
];

export function bookMove(movesUci: string[], maxPlies: number): string | null {
  const n = movesUci.length;
  if (n >= maxPlies) return null;
  const options: string[] = [];
  for (const line of LINES) {
    const parts = line.split(' ');
    if (parts.length <= n) continue;
    let match = true;
    for (let i = 0; i < n; i++) if (parts[i] !== movesUci[i]) { match = false; break; }
    if (match) options.push(parts[n]);
  }
  return options.length ? options[Math.floor(Math.random() * options.length)] : null;
}

export const OPENING_LINES = LINES;

// ── move choice ────────────────────────────────────────────────────────────
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface BotMove { uci: string; score: number; fromBook: boolean }

export function resetEngine() { E.newGame(); }

/**
 * Pick the bot's move. `movesUci` is the whole game so far from the starting position
 * (so the engine can see repetitions). `timeLeftMs` caps thinking when a clock is running.
 */
export async function chooseBotMove(
  bot: Bot,
  movesUci: string[],
  opts: { timeLeftMs?: number; timeScale?: number } = {},
): Promise<BotMove> {
  const book = bot.book > 0 ? bookMove(movesUci, bot.book) : null;
  if (book) return { uci: book, score: 0, fromBook: true };

  await tick(); // let the UI paint "thinking" before the synchronous search
  if (!E.setPosition(movesUci)) throw new Error('bot could not load the position');
  const scale = opts.timeScale ?? 1;
  const cap = opts.timeLeftMs != null ? Math.max(60, opts.timeLeftMs / 25) : Infinity;
  const budget = Math.max(40, Math.min(bot.timeMs * scale, cap));
  const weak = bot.noise > 0 || bot.blunder > 0;
  const r = E.search({ maxDepth: bot.depth, timeMs: budget, exact: weak });
  if (!r.move) throw new Error('no legal moves');
  if (!weak) return { uci: r.move, score: r.score, fromBook: false };

  if (Math.random() < bot.blunder) {
    const pick = r.all[Math.floor(Math.random() * r.all.length)];
    return { uci: pick.move, score: pick.score, fromBook: false };
  }
  let best = r.all[0], bestVal = -Infinity;
  for (const c of r.all) {
    // a found mate is never "noised away"
    const val = Math.abs(c.score) > E.MATE - 1000 ? c.score : c.score + gauss() * bot.noise;
    if (val > bestVal) { bestVal = val; best = c; }
  }
  return { uci: best.move, score: best.score, fromBook: false };
}

/** The strongest move we can find quickly, for the Hint button. */
export async function hintFor(movesUci: string[]): Promise<string | null> {
  await tick();
  if (!E.setPosition(movesUci)) return null;
  return E.search({ maxDepth: 8, timeMs: 700 }).move;
}

/** Would this bot accept a draw offer right now? */
export async function botWantsDraw(bot: Bot, movesUci: string[]): Promise<boolean> {
  const plies = movesUci.length;
  if (plies < 16) return false;
  if (bot.depth <= 2) return plies >= 24 && Math.random() < 0.5;
  await tick();
  if (!E.setPosition(movesUci)) return false;
  const r = E.search({ maxDepth: 5, timeMs: 300 });
  // r.score is from the bot's point of view (it is the side to move after the player's move)
  if (r.score <= -150) return true;       // losing: take the draw
  return r.score <= 30 && plies >= 30;     // roughly equal late on
}
