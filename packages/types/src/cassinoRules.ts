// ============================================================
// Cassino (South African house rules) — pure rules engine, shared
// by the NestJS server (authoritative online play) and the mobile
// client (offline/local AI play + board rendering).
//
// Played with a 40-card deck (ace to 10, no picture cards).
// One game is one trip through the deck:
//   2 players          10 cards each, empty table, two deals
//   3 players          13 each, 1 card on the table, one deal
//   4 players / 2 v 2  10 each, empty table, one deal
// The loser of the previous game starts; the first game is decided
// by a toss. On a turn a player captures, builds, extends/takes over
// a build, or trails a card. The top card of an opponent's captured
// pile can be captured along with table cards, and a player with a
// build on the table may not just trail (except in the second deal). When the deck is spent the last
// capturer takes what is left and the 11-point table is applied.
// With a match target set, games are played until a side reaches it.
// ============================================================

import type { Card, Suit } from './fiveCardsRules';

export type { Card, Suit };

export type CassinoMatchMode = 'ONE_V_ONE' | 'TWO_V_TWO' | 'FFA';
export type CassinoDifficulty = 'easy' | 'medium' | 'hard';

export interface CassinoBuild {
  id: string;
  ownerSeat: number;
  cards: Card[];
  value: number;
}

export interface CassinoSeat {
  seatIndex: number;
  userId: string | null;
  isAI: boolean;
  displayName: string;
  difficulty?: CassinoDifficulty;
  team?: 0 | 1;
  hand: Card[];
  capturedPile: Card[];
  roundScore: number;
  matchScore: number;
  sweeps: number;
}

export interface ScoreBreakdown {
  aces: number;
  twoSpades: number;
  fiveSpades: number;
  tenDiamonds: number;
  mostSpades: number;
  mostCards: number;
}

export interface CassinoGroupResult {
  groupId: number;
  seatIndexes: number[];
  points: number;
  cards: number;
  spades: number;
  breakdown: ScoreBreakdown;
}

export type CassinoMoveKind = 'capture' | 'build' | 'extendBuild' | 'takeOverBuild' | 'trail';

/** What the last player did, so every screen can show it. */
export interface CassinoLastMove {
  number: number;
  seat: number;
  kind: CassinoMoveKind;
  card: Card;
  taken: Card[];
  buildValue?: number;
  /** Seats whose captured pile gave up its top card. */
  stolenFrom?: number[];
}

export interface CassinoState {
  deck: Card[];
  table: Card[];
  builds: CassinoBuild[];
  seats: CassinoSeat[];
  currentSeat: number;
  /** Match score to reach; 0 means a single game decides it. */
  targetScore: number;
  handSize: number;
  lastCapturerSeat: number | null;
  /** Games dealt in this match. */
  round: number;
  mode: CassinoMatchMode;
  winnerSeat: number | null;
  winnerTeam: number | null;
  status: 'active' | 'finished';
  // Optional: games saved before these existed do not have them.
  /** Which deal of this game is being played, and how many there are. */
  deal?: number;
  deals?: number;
  starterSeat?: number;
  starterReason?: 'toss' | 'lost';
  /** Tournament games cannot end level; another game is dealt instead. */
  mustHaveWinner?: boolean;
  moveNumber?: number;
  lastMove?: CassinoLastMove | null;
  /** Scores of the most recently completed game. */
  lastResult?: CassinoGroupResult[] | null;
}

function shuffled<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];

export const DECK_SIZE = 40;

export function createShoe(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 10; rank++) deck.push({ suit, rank });
  }
  return shuffled(deck);
}

/** Numeric value for sums/builds; null for J/Q/K, which only old saved games hold. */
export function cardValue(card: Card): number | null {
  return card.rank >= 1 && card.rank <= 10 ? card.rank : null;
}

function cardKey(c: Card): string {
  return `${c.suit}${c.rank}`;
}

export interface CassinoSeatInput {
  userId: string | null;
  isAI: boolean;
  displayName: string;
  difficulty?: CassinoDifficulty;
  team?: 0 | 1;
}

export function handSizeFor(players: number): number {
  return players === 3 ? 13 : 10;
}

export function tableCardsFor(players: number): number {
  return players === 3 ? 1 : 0;
}

/** Why this table cannot be played, or null when it can. */
export function tableError(players: number, mode: CassinoMatchMode): string | null {
  if (players < 2 || players > 4) return 'Cassino is for 2 to 4 players';
  if (mode === 'TWO_V_TWO' && players !== 4) return '2 vs 2 needs exactly 4 players';
  if (mode === 'ONE_V_ONE' && players !== 2) return '1 vs 1 needs exactly 2 players';
  return null;
}

export function newMatch(
  seatInputs: CassinoSeatInput[],
  mode: CassinoMatchMode,
  targetScore = 0,
  options: { starterSeat?: number; mustHaveWinner?: boolean } = {},
): CassinoState {
  const players = seatInputs.length;
  const problem = tableError(players, mode);
  if (problem) throw new Error(problem);

  const seats: CassinoSeat[] = seatInputs.map((s, seatIndex) => ({
    seatIndex,
    userId: s.userId,
    isAI: s.isAI,
    displayName: s.displayName,
    difficulty: s.difficulty,
    // Partners sit opposite each other.
    team: mode === 'TWO_V_TWO' ? (s.team ?? ((seatIndex % 2) as 0 | 1)) : undefined,
    hand: [],
    capturedPile: [],
    roundScore: 0,
    matchScore: 0,
    sweeps: 0,
  }));
  const state: CassinoState = {
    deck: [],
    table: [],
    builds: [],
    seats,
    currentSeat: 0,
    targetScore,
    handSize: handSizeFor(players),
    lastCapturerSeat: null,
    round: 0,
    mode,
    winnerSeat: null,
    winnerTeam: null,
    status: 'active',
    mustHaveWinner: options.mustHaveWinner,
    moveNumber: 0,
    lastMove: null,
    lastResult: null,
  };
  const given = options.starterSeat;
  return given !== undefined && given >= 0 && given < players
    ? dealRound(state, given, 'lost')
    : dealRound(state, Math.floor(Math.random() * players), 'toss');
}

function cloneState(state: CassinoState): CassinoState {
  return {
    ...state,
    deck: [...state.deck],
    table: [...state.table],
    builds: state.builds.map((b) => ({ ...b, cards: [...b.cards] })),
    seats: state.seats.map((s) => ({
      ...s,
      hand: [...s.hand],
      capturedPile: [...s.capturedPile],
    })),
  };
}

/** Fresh shuffle and first deal of a new game. */
export function dealRound(state: CassinoState, starterSeat = 0, reason: 'toss' | 'lost' = 'toss'): CassinoState {
  const next = cloneState(state);
  const players = next.seats.length;
  next.handSize = handSizeFor(players);
  next.deck = createShoe();
  next.table = next.deck.splice(0, tableCardsFor(players));
  next.deals = Math.ceil(next.deck.length / (players * next.handSize));
  next.deal = 1;
  next.builds = [];
  next.lastCapturerSeat = null;
  next.round += 1;
  for (const seat of next.seats) {
    seat.hand = next.deck.splice(0, next.handSize);
    seat.capturedPile = [];
    seat.roundScore = 0;
  }
  next.starterSeat = starterSeat;
  next.starterReason = reason;
  next.currentSeat = starterSeat;
  return next;
}

/** Redeal handSize cards to every seat once all hands are simultaneously empty. */
function redealIfAllHandsEmpty(state: CassinoState): CassinoState {
  const allEmpty = state.seats.every((s) => s.hand.length === 0);
  if (!allEmpty) return state;
  if (state.deck.length === 0) return endRound(state);

  const next = cloneState(state);
  const perSeat = Math.min(next.handSize, Math.floor(next.deck.length / next.seats.length) || 1);
  for (const seat of next.seats) {
    seat.hand = next.deck.splice(0, Math.min(perSeat, next.deck.length));
  }
  if (next.deck.length === 0 && next.seats.every((s) => s.hand.length === 0)) {
    return endRound(next);
  }
  next.deal = (next.deal ?? 1) + 1;
  return next;
}

// ---- Legal move enumeration ----

export interface CassinoMove {
  kind: CassinoMoveKind;
  card: Card;
  targetIds: string[]; // table-card keys and/or build ids consumed
  buildId?: string;
  buildValue?: number;
}

/**
 * Non-empty subsets of the loose cards whose values add up to at most `limit`.
 * Branches that overshoot are cut, so a crowded table stays cheap.
 */
function subsetsUpTo(items: Takeable[], limit: number): { ids: string[]; sum: number }[] {
  const result: { ids: string[]; sum: number }[] = [];
  const walk = (from: number, chosen: string[], sum: number) => {
    for (let i = from; i < items.length; i++) {
      const next = sum + (cardValue(items[i].card) ?? 0);
      if (next > limit) continue;
      const picked = [...chosen, items[i].id];
      result.push({ ids: picked, sum: next });
      walk(i + 1, picked, next);
    }
  };
  walk(0, [], 0);
  return result;
}

/** A loose card a move can use: on the table, or on top of an opponent's pile. */
interface Takeable {
  id: string;
  card: Card;
}

const PILE = 'pile:';

function opponentTops(state: CassinoState, seatIndex: number): Takeable[] {
  return state.seats
    .filter((s) => teamOf(state, s.seatIndex) !== teamOf(state, seatIndex) && s.capturedPile.length > 0)
    .map((s) => ({ id: `${PILE}${s.seatIndex}`, card: s.capturedPile[s.capturedPile.length - 1] }));
}

/** A build of your own ties you to it, except in the second deal of two-player games. */
function tiedToBuild(state: CassinoState, seatIndex: number): boolean {
  const lastOfTwo = (state.deals ?? 1) > 1 && state.deal === state.deals;
  return !lastOfTwo && state.builds.some((b) => b.ownerSeat === seatIndex);
}

export function legalMoves(state: CassinoState, seatIndex: number): CassinoMove[] {
  const seat = state.seats[seatIndex];
  const moves: CassinoMove[] = [];
  if (state.status !== 'active' || state.currentSeat !== seatIndex) return moves;

  const loose: Takeable[] = state.table.map((card) => ({ id: cardKey(card), card }));
  const takeable = [...loose, ...opponentTops(state, seatIndex)];

  for (const played of seat.hand) {
    const value = cardValue(played);

    // Rank-match captures (loose cards sharing the played card's rank).
    const rankMatches = takeable.filter((t) => t.card.rank === played.rank);
    if (rankMatches.length > 0) {
      moves.push({ kind: 'capture', card: played, targetIds: rankMatches.map((t) => t.id) });
    }

    // Sum-match captures over loose numeric cards.
    if (value !== null) {
      const numeric = (items: Takeable[]) => items.filter((t) => cardValue(t.card) !== null);
      const matched = rankMatches.map((t) => t.id).sort().join();
      for (const subset of subsetsUpTo(numeric(takeable), value)) {
        if (subset.sum === value && [...subset.ids].sort().join() !== matched) {
          moves.push({ kind: 'capture', card: played, targetIds: subset.ids });
        }
      }
      // Captures of existing builds whose value matches.
      for (const build of state.builds) {
        if (build.value === value) {
          moves.push({ kind: 'capture', card: played, targetIds: [build.id] });
        }
      }

      // Builds: combine the played card with a numeric table subset to reach
      // a value the player holds another card to capture later.
      const restOfHand = seat.hand.filter((c) => c !== played);
      for (const subset of subsetsUpTo(numeric(loose), 10 - value)) {
        const buildValue = value + subset.sum;
        const canCapture = restOfHand.some((c) => cardValue(c) === buildValue || c.rank === buildValue);
        if (canCapture) {
          moves.push({
            kind: 'build',
            card: played,
            targetIds: subset.ids,
            buildValue,
          });
        }
      }

      // Extend / take over an existing build.
      for (const build of state.builds) {
        const newValue = build.value + value;
        if (newValue > 10) continue;
        const restOfHand = seat.hand.filter((c) => c !== played);
        const canCapture = restOfHand.some((c) => cardValue(c) === newValue || c.rank === newValue);
        if (canCapture) {
          moves.push({
            kind: build.ownerSeat === seatIndex ? 'extendBuild' : 'takeOverBuild',
            card: played,
            targetIds: [build.id],
            buildId: build.id,
            buildValue: newValue,
          });
        }
      }
    }

    moves.push({ kind: 'trail', card: played, targetIds: [] });
  }
  // Tied to a build you may only trail when there is nothing else to do.
  if (tiedToBuild(state, seatIndex) && moves.some((m) => m.kind !== 'trail')) {
    return moves.filter((m) => m.kind !== 'trail');
  }
  return moves;
}

// ---- Move application ----

function removeFromHand(seat: CassinoSeat, card: Card) {
  const idx = seat.hand.findIndex((c) => cardKey(c) === cardKey(card));
  if (idx === -1) return false;
  seat.hand.splice(idx, 1);
  return true;
}

function record(state: CassinoState, move: Omit<CassinoLastMove, 'number'>) {
  state.moveNumber = (state.moveNumber ?? 0) + 1;
  state.lastMove = { number: state.moveNumber, ...move };
}

function advanceTurn(state: CassinoState): CassinoState {
  let next = { ...state, currentSeat: (state.currentSeat + 1) % state.seats.length };
  next = redealIfAllHandsEmpty(next);
  return next;
}

export function capture(
  state: CassinoState,
  seatIndex: number,
  playedCard: Card,
  targetIds: string[],
): { state: CassinoState; error?: string } {
  if (state.status !== 'active') return { state, error: 'Round is finished' };
  if (state.currentSeat !== seatIndex) return { state, error: 'Not your turn' };

  const valid = legalMoves(state, seatIndex).find(
    (m) =>
      m.kind === 'capture' &&
      cardKey(m.card) === cardKey(playedCard) &&
      m.targetIds.length === targetIds.length &&
      m.targetIds.every((t) => targetIds.includes(t)),
  );
  if (!valid) return { state, error: 'Illegal capture' };

  const next = cloneState(state);
  const seat = next.seats[seatIndex];
  removeFromHand(seat, playedCard);

  const capturedCards: Card[] = [playedCard];
  const stolenFrom: number[] = [];
  for (const targetId of targetIds) {
    if (targetId.startsWith(PILE)) {
      const owner = Number(targetId.slice(PILE.length));
      const top = next.seats[owner].capturedPile.pop();
      if (top) {
        capturedCards.push(top);
        stolenFrom.push(owner);
      }
      continue;
    }
    const buildIdx = next.builds.findIndex((b) => b.id === targetId);
    if (buildIdx !== -1) {
      capturedCards.push(...next.builds[buildIdx].cards);
      next.builds.splice(buildIdx, 1);
      continue;
    }
    const tableIdx = next.table.findIndex((c) => cardKey(c) === targetId);
    if (tableIdx !== -1) {
      capturedCards.push(next.table[tableIdx]);
      next.table.splice(tableIdx, 1);
    }
  }
  // Stacked in order, lowest on top: that is the card an opponent can take back.
  seat.capturedPile.push(...[...capturedCards].sort((a, b) => b.rank - a.rank));
  next.lastCapturerSeat = seatIndex;
  record(next, {
    seat: seatIndex,
    kind: 'capture',
    card: playedCard,
    taken: capturedCards.slice(1),
    stolenFrom: stolenFrom.length ? stolenFrom : undefined,
  });

  const clearedTable = targetIds.some((id) => !id.startsWith(PILE));
  if (clearedTable && next.table.length === 0 && next.builds.length === 0) {
    seat.sweeps += 1;
  }

  return { state: advanceTurn(next) };
}

export function build(
  state: CassinoState,
  seatIndex: number,
  playedCard: Card,
  tableCardIds: string[],
  buildValue: number,
): { state: CassinoState; error?: string } {
  if (state.status !== 'active') return { state, error: 'Round is finished' };
  if (state.currentSeat !== seatIndex) return { state, error: 'Not your turn' };

  const valid = legalMoves(state, seatIndex).find(
    (m) =>
      m.kind === 'build' &&
      cardKey(m.card) === cardKey(playedCard) &&
      m.buildValue === buildValue &&
      m.targetIds.length === tableCardIds.length &&
      m.targetIds.every((t) => tableCardIds.includes(t)),
  );
  if (!valid) return { state, error: 'Illegal build' };

  const next = cloneState(state);
  const seat = next.seats[seatIndex];
  removeFromHand(seat, playedCard);

  const buildCards: Card[] = [playedCard];
  for (const id of tableCardIds) {
    const idx = next.table.findIndex((c) => cardKey(c) === id);
    if (idx !== -1) {
      buildCards.push(next.table[idx]);
      next.table.splice(idx, 1);
    }
  }
  next.builds.push({
    id: `b${next.round}-${next.builds.length}-${Date.now()}`,
    ownerSeat: seatIndex,
    cards: buildCards,
    value: buildValue,
  });
  record(next, { seat: seatIndex, kind: 'build', card: playedCard, taken: buildCards.slice(1), buildValue });

  return { state: advanceTurn(next) };
}

export function extendOrTakeOverBuild(
  state: CassinoState,
  seatIndex: number,
  buildId: string,
  addedCard: Card,
  newValue: number,
): { state: CassinoState; error?: string } {
  if (state.status !== 'active') return { state, error: 'Round is finished' };
  if (state.currentSeat !== seatIndex) return { state, error: 'Not your turn' };

  const valid = legalMoves(state, seatIndex).find(
    (m) =>
      (m.kind === 'extendBuild' || m.kind === 'takeOverBuild') &&
      m.buildId === buildId &&
      cardKey(m.card) === cardKey(addedCard) &&
      m.buildValue === newValue,
  );
  if (!valid) return { state, error: 'Illegal build modification' };

  const next = cloneState(state);
  const seat = next.seats[seatIndex];
  removeFromHand(seat, addedCard);

  const buildIdx = next.builds.findIndex((b) => b.id === buildId);
  record(next, {
    seat: seatIndex,
    kind: next.builds[buildIdx].ownerSeat === seatIndex ? 'extendBuild' : 'takeOverBuild',
    card: addedCard,
    taken: next.builds[buildIdx].cards,
    buildValue: newValue,
  });
  next.builds[buildIdx] = {
    ...next.builds[buildIdx],
    cards: [...next.builds[buildIdx].cards, addedCard],
    value: newValue,
    ownerSeat: seatIndex, // last to touch a build owns it
  };

  return { state: advanceTurn(next) };
}

export function trail(
  state: CassinoState,
  seatIndex: number,
  card: Card,
): { state: CassinoState; error?: string } {
  if (state.status !== 'active') return { state, error: 'Round is finished' };
  if (state.currentSeat !== seatIndex) return { state, error: 'Not your turn' };

  const next = cloneState(state);
  const seat = next.seats[seatIndex];
  if (!removeFromHand(seat, card)) return { state, error: 'That card is not in your hand' };
  if (!legalMoves(state, seatIndex).some((m) => m.kind === 'trail' && cardKey(m.card) === cardKey(card))) {
    return { state, error: 'You have a build on the table: play to it or capture' };
  }
  next.table.push(card);
  record(next, { seat: seatIndex, kind: 'trail', card, taken: [] });

  return { state: advanceTurn(next) };
}

export function detectSweep(beforeTableAndBuildLen: number, afterTableAndBuildLen: number): boolean {
  return beforeTableAndBuildLen > 0 && afterTableAndBuildLen === 0;
}

// ---- Round end + 11-point SA scoring ----

function teamOf(state: CassinoState, seatIndex: number): number {
  return state.mode === 'TWO_V_TWO' ? (state.seats[seatIndex].team ?? seatIndex % 2) : seatIndex;
}

export function scoreRound(state: CassinoState): CassinoGroupResult[] {
  // Remaining table cards (and any un-captured builds) go to the last capturer.
  const groups = new Map<number, { seatIndexes: number[]; pile: Card[] }>();
  for (const seat of state.seats) {
    const g = teamOf(state, seat.seatIndex);
    if (!groups.has(g)) groups.set(g, { seatIndexes: [], pile: [] });
    const entry = groups.get(g)!;
    entry.seatIndexes.push(seat.seatIndex);
    entry.pile.push(...seat.capturedPile);
  }

  const results: CassinoGroupResult[] = [];
  const breakdowns = new Map<number, ScoreBreakdown>();
  for (const [groupId] of groups) {
    breakdowns.set(groupId, {
      aces: 0,
      twoSpades: 0,
      fiveSpades: 0,
      tenDiamonds: 0,
      mostSpades: 0,
      mostCards: 0,
    });
  }

  // Per-card fixed points: 4 aces (1 each), 2S, 5S, 10D (2pts).
  for (const [groupId, g] of groups) {
    const bd = breakdowns.get(groupId)!;
    bd.aces = g.pile.filter((c) => c.rank === 1).length;
    bd.twoSpades = g.pile.some((c) => c.rank === 2 && c.suit === 'S') ? 1 : 0;
    bd.fiveSpades = g.pile.some((c) => c.rank === 5 && c.suit === 'S') ? 1 : 0;
    bd.tenDiamonds = g.pile.some((c) => c.rank === 10 && c.suit === 'D') ? 2 : 0;
  }

  // Most spades (1pt, split on a tie).
  const spadeCounts = [...groups.entries()].map(([groupId, g]) => ({
    groupId,
    count: g.pile.filter((c) => c.suit === 'S').length,
  }));
  const maxSpades = Math.max(...spadeCounts.map((s) => s.count), 0);
  const spadeWinners = maxSpades > 0 ? spadeCounts.filter((s) => s.count === maxSpades) : [];
  for (const w of spadeWinners) {
    breakdowns.get(w.groupId)!.mostSpades = 1 / spadeWinners.length;
  }

  // Most cards (1pt for exactly 20, 2pts for >20; split on a tie).
  const cardCounts = [...groups.entries()].map(([groupId, g]) => ({ groupId, count: g.pile.length }));
  const maxCards = Math.max(...cardCounts.map((c) => c.count), 0);
  const cardWinners = maxCards > 0 ? cardCounts.filter((c) => c.count === maxCards) : [];
  const mostCardsPoints = maxCards > 20 ? 2 : maxCards === 20 ? 1 : 0;
  for (const w of cardWinners) {
    if (mostCardsPoints > 0) breakdowns.get(w.groupId)!.mostCards = mostCardsPoints / cardWinners.length;
  }

  for (const [groupId, entry] of groups) {
    const bd = breakdowns.get(groupId)!;
    const points = bd.aces + bd.twoSpades + bd.fiveSpades + bd.tenDiamonds + bd.mostSpades + bd.mostCards;
    results.push({
      groupId,
      seatIndexes: entry.seatIndexes,
      points,
      cards: entry.pile.length,
      spades: entry.pile.filter((c) => c.suit === 'S').length,
      breakdown: bd,
    });
  }
  return results;
}

/**
 * Who starts the next game: the side that lost, taking the first of its seats
 * after whoever started last. Undefined when everyone finished level (toss).
 */
export function loserSeat(state: CassinoState): number | undefined {
  const total = (seatIndex: number) =>
    state.status === 'finished' ? state.seats[seatIndex].matchScore : state.seats[seatIndex].roundScore;
  const scores = state.seats.map((s) => total(s.seatIndex));
  const low = Math.min(...scores);
  if (low === Math.max(...scores)) return undefined;

  const losing = [...new Set(state.seats.filter((s) => scores[s.seatIndex] === low).map((s) => teamOf(state, s.seatIndex)))];
  const group = losing[Math.floor(Math.random() * losing.length)];
  const players = state.seats.length;
  for (let step = 1; step <= players; step++) {
    const seatIndex = ((state.starterSeat ?? 0) + step) % players;
    if (teamOf(state, seatIndex) === group) return seatIndex;
  }
  return undefined;
}

export function endRound(state: CassinoState): CassinoState {
  const next = cloneState(state);
  if (next.lastCapturerSeat !== null) {
    const remaining = [...next.table, ...next.builds.flatMap((b) => b.cards)];
    next.seats[next.lastCapturerSeat].capturedPile.push(...remaining);
  }
  next.table = [];
  next.builds = [];

  const results = scoreRound(next);
  next.lastResult = results;
  for (const result of results) {
    for (const seatIndex of result.seatIndexes) {
      // Partners share their side's score; it is not split between them.
      next.seats[seatIndex].roundScore = result.points;
      next.seats[seatIndex].matchScore += result.points;
    }
  }

  const totals = results.map((r) => ({ result: r, total: next.seats[r.seatIndexes[0]].matchScore }));
  const best = Math.max(...totals.map((t) => t.total));
  const leaders = totals.filter((t) => t.total === best);
  const single = !(next.targetScore > 0);
  const over = single
    ? leaders.length === 1 || !next.mustHaveWinner
    : best >= next.targetScore && leaders.length === 1;

  if (over) {
    next.status = 'finished';
    // A level single game is a draw: no winner is recorded.
    if (leaders.length === 1) {
      if (next.mode === 'TWO_V_TWO') next.winnerTeam = leaders[0].result.groupId;
      else next.winnerSeat = leaders[0].result.seatIndexes[0];
    }
    return next;
  }

  const starter = loserSeat(next);
  return starter === undefined
    ? dealRound(next, Math.floor(Math.random() * next.seats.length), 'toss')
    : dealRound(next, starter, 'lost');
}

// ---- Anti-cheat: redact hidden information before broadcasting ----

export function sanitizeCassinoStateForSeat(state: CassinoState, seatIndex: number): CassinoState {
  return {
    ...state,
    deck: [],
    seats: state.seats.map((s) =>
      s.seatIndex === seatIndex
        ? { ...s, hand: [...s.hand] }
        : { ...s, hand: new Array(s.hand.length).fill(null) as unknown as Card[] },
    ),
  };
}

export function sanitizeCassinoStateForSpectator(state: CassinoState): CassinoState {
  return {
    ...state,
    deck: [],
    seats: state.seats.map((s) => ({
      ...s,
      hand: new Array(s.hand.length).fill(null) as unknown as Card[],
    })),
  };
}

// ---- AI ----

function scoreValueOfCards(cards: Card[]): number {
  let score = 0;
  for (const c of cards) {
    if (c.rank === 1) score += 3; // aces are valuable (1pt each + denies opponent)
    if (c.rank === 2 && c.suit === 'S') score += 2;
    if (c.rank === 5 && c.suit === 'S') score += 2;
    if (c.rank === 10 && c.suit === 'D') score += 3;
    if (c.suit === 'S') score += 1;
    score += 0.5; // most-cards bonus pressure
  }
  return score;
}

export function pickAIMove(
  state: CassinoState,
  seatIndex: number,
  difficulty: CassinoDifficulty,
): CassinoMove {
  const moves = legalMoves(state, seatIndex);
  const captures = moves.filter((m) => m.kind === 'capture');
  const builds = moves.filter((m) => m.kind === 'build' || m.kind === 'extendBuild' || m.kind === 'takeOverBuild');
  const trails = moves.filter((m) => m.kind === 'trail');

  if (difficulty === 'easy') {
    if (captures.length > 0) return captures[0];
    return trails[0] ?? moves[0];
  }

  const valueOfCapture = (m: CassinoMove) => {
    const capturedCards: Card[] = [];
    for (const id of m.targetIds) {
      const build = state.builds.find((b) => b.id === id);
      if (build) capturedCards.push(...build.cards);
      const tableCard = state.table.find((c) => `${c.suit}${c.rank}` === id);
      if (tableCard) capturedCards.push(tableCard);
      if (id.startsWith(PILE)) {
        // Taking an opponent's card also takes it away from them.
        const pile = state.seats[Number(id.slice(PILE.length))].capturedPile;
        capturedCards.push(pile[pile.length - 1], pile[pile.length - 1]);
      }
    }
    return scoreValueOfCards(capturedCards);
  };

  if (difficulty === 'medium') {
    if (captures.length > 0) {
      return captures.reduce((best, m) => (valueOfCapture(m) > valueOfCapture(best) ? m : best));
    }
    const safeBuild = builds.find((m) => {
      // only build if no opponent could immediately capture with a stronger play — a
      // cheap heuristic: avoid builds worth exactly 10 (highest-demand capture value)
      return m.buildValue !== 10;
    });
    if (safeBuild) return safeBuild;
    return trails[0] ?? moves[0];
  }

  // hard: prefer highest-value capture; otherwise a build only when the value
  // is unlikely to be stolen (low card-count in play at that value), else trail.
  if (captures.length > 0) {
    return captures.reduce((best, m) => (valueOfCapture(m) > valueOfCapture(best) ? m : best));
  }
  if (builds.length > 0) {
    const rankedBuilds = [...builds].sort((a, b) => (a.buildValue ?? 0) - (b.buildValue ?? 0));
    return rankedBuilds[0];
  }
  return trails[0] ?? moves[0];
}
