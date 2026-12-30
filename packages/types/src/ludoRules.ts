// ============================================================
// LifeOS Ludo — pure rules engine, shared by the NestJS server
// (authoritative game logic + AI) and the mobile client (board
// layout + local legal-move highlighting).
//
// Board model: an N-cornered ring (N = 2/4/6/8, one per active
// seat), each corner contributing 13 shared ring squares (the
// classic Ludo per-arm spacing), so the shared ring length scales
// with player count: trackLength = corners * 13.
//
// Per-token "local steps" encoding (relative to that token's own
// seat):
//   -1                                 in home base, not entered
//   0 .. trackLength-1                 on the shared ring
//   trackLength .. FINISH_STEPS-1      in the seat's private home column
//   FINISH_STEPS                       finished (reached center)
// ============================================================

export type LudoMode = '1v1' | 'ffa4' | '2v2' | '2v2v2' | '4v4' | '1v5';

/** How a match is played, on top of the mode (who sits where). */
export type LudoVariant = 'classic' | 'quick' | 'master' | 'arrow';

export const LUDO_VARIANTS: Record<LudoVariant, { label: string; blurb: string }> = {
  classic: { label: 'Classic', blurb: 'Bring all four home. The full game.' },
  quick: { label: 'Quick', blurb: 'One token starts outside. First one home wins.' },
  master: { label: 'Master', blurb: 'Capture at least once before you can go home.' },
  arrow: { label: 'Arrow', blurb: 'Land on an arrow and shoot 4 squares ahead.' },
};

export const LUDO_TURN_SECONDS = 15;
/** Timed-out actions in a row before a player is treated as gone. */
export const LUDO_MAX_MISSED = 5;
export const LUDO_ENTRY_FEES = [0, 100, 500, 1000];
export const LUDO_QUICK_CHAT = ['Good luck!', 'Nice move!', 'Oh no!', 'Hurry up!', 'So close!', 'Well played'];
export const LUDO_EMOJIS = ['😂', '😎', '😮', '😭', '😡', '🔥', '👏', '🤝'];

/** Dice looks bought with Ludo coins. Coins are play money: earned in game, never bought or cashed out. */
export const LUDO_DICE_SKINS: { id: string; name: string; price: number; face: string; edge: string; pip: string }[] = [
  { id: 'ivory', name: 'Ivory', price: 0, face: '#FFFDF5', edge: '#D8CFB4', pip: '#2B2150' },
  { id: 'ruby', name: 'Ruby', price: 500, face: '#FF5A6E', edge: '#B3142E', pip: '#FFFFFF' },
  { id: 'lagoon', name: 'Lagoon', price: 750, face: '#35E0D0', edge: '#0B8C92', pip: '#04353C' },
  { id: 'gold', name: 'Solid Gold', price: 1500, face: '#FFD84A', edge: '#C78A00', pip: '#5A3300' },
  { id: 'neon', name: 'Neon', price: 2000, face: '#1B1140', edge: '#8B5CF6', pip: '#7CFFB2' },
  { id: 'galaxy', name: 'Galaxy', price: 3000, face: '#3B1C8C', edge: '#FF5FD2', pip: '#FFF3A0' },
];

export function ludoLevelForXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 60)) + 1;
}
export function ludoXpForLevel(level: number): number {
  return 60 * (level - 1) * (level - 1);
}

export interface LudoModeConfig {
  corners: number;
  teams: number[][];
  label: string;
}

export const STEPS_PER_ARM = 13;
export const HOME_STRETCH_LEN = 6;
export const TOKENS_PER_SEAT = 4;

export const LUDO_MODES: Record<LudoMode, LudoModeConfig> = {
  // 1v1 plays on the standard 4-quadrant board using opposite
  // corners (red vs yellow) — the other two seats stay empty,
  // exactly like the real game's 2-player mode.
  '1v1': { corners: 4, teams: [[0], [2]], label: '1 vs 1' },
  ffa4: { corners: 4, teams: [[0], [1], [2], [3]], label: '4 Players' },
  '2v2': { corners: 4, teams: [[0, 2], [1, 3]], label: 'Team Up' },
  '2v2v2': { corners: 6, teams: [[0, 3], [1, 4], [2, 5]], label: '2 vs 2 vs 2' },
  '4v4': { corners: 8, teams: [[0, 2, 4, 6], [1, 3, 5, 7]], label: '4 vs 4' },
  '1v5': { corners: 6, teams: [[0], [1, 2, 3, 4, 5]], label: '1 vs 5' },
};

// Seats that actually hold a player in this mode (ascending).
// Seats outside this list exist on the board but never take turns.
export function getActiveSeats(config: LudoModeConfig): number[] {
  return config.teams.flat().sort((a, b) => a - b);
}

export const SEAT_COLORS = [
  '#D8453C', // red      (top-right on the classic board)
  '#2AA952', // green    (bottom-right)
  '#F0C000', // yellow   (bottom-left)
  '#2D7FD9', // blue     (top-left)
  '#A855F7', // purple
  '#F97316', // orange
  '#14B8A6', // teal
  '#EC4899', // pink
];

export function trackLength(corners: number): number {
  return corners * STEPS_PER_ARM;
}

export function finishSteps(corners: number): number {
  return trackLength(corners) + HOME_STRETCH_LEN - 1;
}

export function seatEntryGlobal(seat: number): number {
  return seat * STEPS_PER_ARM;
}

// The global ring-square index a token occupies, or null if it's
// in base or already off the ring (home column / finished).
export function globalSquareOf(seat: number, localSteps: number, corners: number): number | null {
  const len = trackLength(corners);
  if (localSteps < 0 || localSteps >= len) return null;
  return (seatEntryGlobal(seat) + localSteps) % len;
}

export function isSafeSquare(globalSquare: number, corners: number): boolean {
  for (let s = 0; s < corners; s++) {
    const entry = seatEntryGlobal(s) % trackLength(corners);
    const star = (entry + 8) % trackLength(corners);
    if (globalSquare === entry || globalSquare === star) return true;
  }
  return false;
}

export function isTokenFinished(localSteps: number, corners: number): boolean {
  return localSteps === finishSteps(corners);
}

export function isPlayerFinished(
  seatTokens: number[],
  corners: number,
  variant: LudoVariant = 'classic',
): boolean {
  // Quick: one token home is enough for that player.
  return variant === 'quick'
    ? seatTokens.some(t => isTokenFinished(t, corners))
    : seatTokens.every(t => isTokenFinished(t, corners));
}

export function getTeamOf(seatIndex: number, teams: number[][]): number {
  return teams.findIndex(team => team.includes(seatIndex));
}

export function isTeamFinished(
  tokens: number[][],
  team: number[],
  corners: number,
  variant: LudoVariant = 'classic',
): boolean {
  return team.every(seat => isPlayerFinished(tokens[seat], corners, variant));
}

/**
 * Adds newly finished teams to the finishing order. When only one team is still
 * playing it takes the last place and the match is over.
 */
export function updateRanking(
  ranking: number[],
  tokens: number[][],
  teams: number[][],
  corners: number,
  variant: LudoVariant = 'classic',
): { ranking: number[]; over: boolean } {
  const next = [...ranking];
  teams.forEach((team, index) => {
    if (!next.includes(index) && isTeamFinished(tokens, team, corners, variant)) next.push(index);
  });
  const left = teams.map((_, i) => i).filter(i => !next.includes(i));
  if (next.length > 0 && left.length <= 1) return { ranking: [...next, ...left], over: true };
  return { ranking: next, over: false };
}

export function createInitialTokens(
  corners: number,
  variant: LudoVariant = 'classic',
  activeSeats?: number[],
): number[][] {
  return Array.from({ length: corners }, (_, seat) => {
    const tokens = Array(TOKENS_PER_SEAT).fill(-1);
    if (variant === 'quick' && (!activeSeats || activeSeats.includes(seat))) tokens[0] = 0;
    return tokens;
  });
}

/** Arrow variant: a token landing on one of these slides ARROW_JUMP squares further. */
export const ARROW_OFFSET = 3;
export const ARROW_JUMP = 4;

export function arrowSquares(corners: number): number[] {
  return Array.from({ length: corners }, (_, s) => (seatEntryGlobal(s) + ARROW_OFFSET) % trackLength(corners));
}

/**
 * Every step a token passes through going from `from` to `to`, for animating and
 * for blockade checks. `to` below `from` means it went round the board again.
 */
export function pathBetween(from: number, to: number, corners: number): number[] {
  if (to === from || to < 0) return [];
  if (from < 0) return [0];
  const steps: number[] = [];
  if (to > from) {
    for (let s = from + 1; s <= to; s++) steps.push(s);
    return steps;
  }
  for (let s = from + 1; s < trackLength(corners); s++) steps.push(s);
  for (let s = 0; s <= to; s++) steps.push(s);
  return steps;
}

export interface LudoRuleOptions {
  variant?: LudoVariant;
  /** Captures each seat has made so far (Master needs one before going home). */
  captures?: number[];
}

export interface LegalMove {
  tokenIndex: number;
  newLocalSteps: number;
  capturedTargets: { seat: number; token: number }[];
  entersHome: boolean;
  bringsOutOfBase: boolean;
  /** Set when an arrow carried the token on: the square it first landed on. */
  arrowFrom?: number;
}

// Returns a map from global ring square → seat that owns the blockade there.
// A blockade is 2+ tokens of the SAME seat on the same ring square.
function buildBlockadeMap(tokens: number[][], corners: number): Map<number, number> {
  const seatCounts = new Map<number, Map<number, number>>(); // globalSq → (seat → count)
  for (let s = 0; s < tokens.length; s++) {
    for (const local of tokens[s]) {
      const g = globalSquareOf(s, local, corners);
      if (g === null) continue;
      if (!seatCounts.has(g)) seatCounts.set(g, new Map());
      const m = seatCounts.get(g)!;
      m.set(s, (m.get(s) ?? 0) + 1);
    }
  }
  const blockades = new Map<number, number>();
  seatCounts.forEach((seatMap, g) => {
    seatMap.forEach((count, s) => {
      if (count >= 2) blockades.set(g, s);
    });
  });
  return blockades;
}

export function getLegalMoves(
  tokens: number[][],
  seatIndex: number,
  corners: number,
  diceValue: number,
  teams: number[][],
  options: LudoRuleOptions = {},
): LegalMove[] {
  const moves: LegalMove[] = [];
  const myTeam = getTeamOf(seatIndex, teams);
  const seatTokens = tokens[seatIndex];
  const finish = finishSteps(corners);
  const len = trackLength(corners);
  const variant = options.variant ?? 'classic';
  // Master: no home column until this player has captured someone.
  const mustLoop = variant === 'master' && !(options.captures?.[seatIndex] ?? 0);

  // Squares with 2+ tokens of the same seat = blockade that blocks opponents
  // from landing on OR passing through that square.
  const blockades = buildBlockadeMap(tokens, corners);

  const isBlockedForMe = (globalSq: number): boolean => {
    const blocker = blockades.get(globalSq);
    return blocker !== undefined && getTeamOf(blocker, teams) !== myTeam;
  };

  // Check if the ring portion of the path is obstructed by an opponent blockade.
  const pathBlocked = (fromLocal: number, toLocal: number): boolean =>
    pathBetween(fromLocal, toLocal, corners).some(step => {
      const g = globalSquareOf(seatIndex, step, corners); // null in the home column, which is private
      return g !== null && isBlockedForMe(g);
    });

  for (let tokenIndex = 0; tokenIndex < seatTokens.length; tokenIndex++) {
    const current = seatTokens[tokenIndex];
    let newLocalSteps: number;
    let bringsOutOfBase = false;

    if (current === -1) {
      if (diceValue !== 6) continue;
      newLocalSteps = 0;
      bringsOutOfBase = true;
    } else {
      newLocalSteps = current + diceValue;
      if (mustLoop && current < len && newLocalSteps >= len) newLocalSteps %= len;
      else if (newLocalSteps > finish) continue;
    }

    let arrowFrom: number | undefined;
    if (
      variant === 'arrow' && !bringsOutOfBase &&
      newLocalSteps % STEPS_PER_ARM === ARROW_OFFSET &&
      newLocalSteps + ARROW_JUMP < len
    ) {
      arrowFrom = newLocalSteps;
      newLocalSteps += ARROW_JUMP;
    }

    // Block move if the path passes through or lands on an opponent blockade.
    if (pathBlocked(current, newLocalSteps)) continue;

    const capturedTargets: { seat: number; token: number }[] = [];
    const globalSquare = globalSquareOf(seatIndex, newLocalSteps, corners);
    if (globalSquare !== null && !isSafeSquare(globalSquare, corners)) {
      for (let s = 0; s < corners; s++) {
        if (getTeamOf(s, teams) === myTeam) continue;
        tokens[s].forEach((otherSteps, otherTokenIdx) => {
          if (globalSquareOf(s, otherSteps, corners) === globalSquare) {
            capturedTargets.push({ seat: s, token: otherTokenIdx });
          }
        });
      }
    }

    moves.push({
      tokenIndex,
      newLocalSteps,
      capturedTargets,
      entersHome: newLocalSteps === finish,
      bringsOutOfBase,
      ...(arrowFrom !== undefined ? { arrowFrom } : {}),
    });
  }

  return moves;
}

export function applyMove(
  tokens: number[][],
  seatIndex: number,
  move: LegalMove,
): number[][] {
  const next = tokens.map(seatTokens => [...seatTokens]);
  next[seatIndex][move.tokenIndex] = move.newLocalSteps;
  move.capturedTargets.forEach(({ seat, token }) => {
    next[seat][token] = -1;
  });
  return next;
}

/** Whether an opponent is 1 to 6 squares behind this ring square, so could hit it next turn. */
function threatened(
  tokens: number[][],
  globalSquare: number,
  seatIndex: number,
  corners: number,
  teams: number[][],
): boolean {
  if (isSafeSquare(globalSquare, corners)) return false;
  const len = trackLength(corners);
  const myTeam = getTeamOf(seatIndex, teams);
  return tokens.some((seatTokens, seat) => {
    if (getTeamOf(seat, teams) === myTeam) return false;
    return seatTokens.some(local => {
      const g = globalSquareOf(seat, local, corners);
      if (g === null) return false;
      const gap = (globalSquare - g + len) % len;
      return gap >= 1 && gap <= 6;
    });
  });
}

export interface LudoBotContext {
  tokens: number[][];
  seatIndex: number;
  corners: number;
  teams: number[][];
}

/**
 * The computer player (also used when a person runs out of time): capture, get
 * home, get out of danger, stay out of danger, then push the leader forward.
 */
export function selectAIMove(
  moves: LegalMove[],
  seatTokens: number[],
  context?: LudoBotContext,
): LegalMove | null {
  if (moves.length === 0) return null;
  const onBoard = seatTokens.filter(t => t >= 0).length;

  const score = (move: LegalMove): number => {
    let value = move.newLocalSteps;
    if (move.capturedTargets.length) value += 1000 * move.capturedTargets.length;
    if (move.entersHome) value += 800;
    if (move.bringsOutOfBase) value += onBoard < 2 ? 400 : 120;
    if (move.arrowFrom !== undefined) value += 60;
    if (!context) return value;

    const { tokens, seatIndex, corners, teams } = context;
    const before = globalSquareOf(seatIndex, seatTokens[move.tokenIndex], corners);
    const after = globalSquareOf(seatIndex, move.newLocalSteps, corners);
    if (before !== null && threatened(tokens, before, seatIndex, corners, teams)) value += 180;
    if (after === null) value += 150;
    else if (isSafeSquare(after, corners)) value += 120;
    else if (threatened(tokens, after, seatIndex, corners, teams)) value -= 200 + move.newLocalSteps;
    return value;
  };

  return moves.reduce((best, move) => (score(move) > score(best) ? move : best), moves[0]);
}

export function nextActiveSeat(
  currentSeat: number,
  corners: number,
  tokens: number[][],
  activeSeats?: number[],
  variant: LudoVariant = 'classic',
): number {
  for (let i = 1; i <= corners; i++) {
    const candidate = (currentSeat + i) % corners;
    if (activeSeats && !activeSeats.includes(candidate)) continue;
    if (!isPlayerFinished(tokens[candidate], corners, variant)) return candidate;
  }
  return currentSeat;
}
