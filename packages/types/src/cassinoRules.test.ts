import {
  Card,
  CassinoState,
  newMatch,
  legalMoves,
  capture,
  build,
  extendOrTakeOverBuild,
  trail,
  detectSweep,
  scoreRound,
  cardValue,
  sanitizeCassinoStateForSeat,
  sanitizeCassinoStateForSpectator,
  loserSeat,
} from './cassinoRules';

function c(suit: Card['suit'], rank: number): Card {
  return { suit, rank };
}

function baseState(overrides: Partial<CassinoState> = {}): CassinoState {
  const state = newMatch(
    [
      { userId: 'a', isAI: false, displayName: 'A' },
      { userId: 'b', isAI: false, displayName: 'B' },
    ],
    'ONE_V_ONE',
    11,
  );
  return { ...state, currentSeat: 0, deck: [], builds: [], table: [], ...overrides };
}

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ userId: `p${i}`, isAI: false, displayName: `P${i}` }));

/** Plays every turn by throwing the first card, until the game ends or `stop` says so. */
function trailOut(state: CassinoState, stop: (s: CassinoState) => boolean = () => false): CassinoState {
  let next = state;
  while (next.status === 'active' && !stop(next)) {
    next = trail(next, next.currentSeat, next.seats[next.currentSeat].hand[0]).state;
  }
  return next;
}

describe('dealing', () => {
  it.each([
    [2, 'ONE_V_ONE', 10, 0, 20, 2],
    [3, 'FFA', 13, 1, 0, 1],
    [4, 'FFA', 10, 0, 0, 1],
    [4, 'TWO_V_TWO', 10, 0, 0, 1],
  ] as const)('%i players (%s)', (n, mode, hand, table, left, deals) => {
    const state = newMatch(players(n), mode);
    for (const seat of state.seats) expect(seat.hand).toHaveLength(hand);
    expect(state.table).toHaveLength(table);
    expect(state.deck).toHaveLength(left);
    expect(state.deals).toBe(deals);
  });

  it('uses 40 different cards, ace to 10', () => {
    const state = newMatch(players(3), 'FFA');
    const all = [...state.table, ...state.seats.flatMap((s) => s.hand)];
    expect(new Set(all.map((x) => x.suit + x.rank)).size).toBe(40);
    expect(Math.max(...all.map((x) => x.rank))).toBe(10);
  });

  it('refuses tables that cannot be played', () => {
    expect(() => newMatch(players(5), 'FFA')).toThrow('2 to 4');
    expect(() => newMatch(players(3), 'TWO_V_TWO')).toThrow('exactly 4');
    expect(() => newMatch(players(3), 'ONE_V_ONE')).toThrow('exactly 2');
  });

  it('sits partners opposite each other', () => {
    const state = newMatch(players(4), 'TWO_V_TWO');
    expect(state.seats.map((s) => s.team)).toEqual([0, 1, 0, 1]);
  });
});

describe('who starts', () => {
  it('tosses for the first game', () => {
    const starters = new Set(Array.from({ length: 60 }, () => newMatch(players(3), 'FFA').currentSeat));
    expect([...starters].sort()).toEqual([0, 1, 2]);
    expect(newMatch(players(2), 'ONE_V_ONE').starterReason).toBe('toss');
  });

  it('lets the previous loser start', () => {
    const state = newMatch(players(3), 'FFA', 0, { starterSeat: 2 });
    expect(state.currentSeat).toBe(2);
    expect(state.starterReason).toBe('lost');
  });

  it('names the lowest scorer as the loser', () => {
    const state = newMatch(players(3), 'FFA');
    state.status = 'finished';
    state.seats.forEach((s, i) => (s.matchScore = [6, 1, 4][i]));
    expect(loserSeat(state)).toBe(1);
  });

  it('picks a player from the losing team, and nobody after a draw', () => {
    const state = newMatch(players(4), 'TWO_V_TWO', 0, { starterSeat: 0 });
    state.status = 'finished';
    state.seats.forEach((s) => (s.matchScore = s.team === 0 ? 8 : 3));
    expect(loserSeat(state)).toBe(1);
    state.seats.forEach((s) => (s.matchScore = 5.5));
    expect(loserSeat(state)).toBeUndefined();
  });
});

describe('a whole game', () => {
  it('1 vs 1 plays two deals and then finishes', () => {
    const second = trailOut(newMatch(players(2), 'ONE_V_ONE'), (s) => s.deal === 2);
    expect(second.status).toBe('active');
    expect(second.seats[0].hand).toHaveLength(10);
    expect(second.currentSeat).toBe(second.starterSeat);
    expect(trailOut(second).status).toBe('finished');
  });

  it.each([3, 4])('%i players finish after one deal', (n) => {
    const done = trailOut(newMatch(players(n), 'FFA'));
    expect(done.status).toBe('finished');
    expect(done.moveNumber).toBe(n === 3 ? 39 : 40);
  });

  // Nobody captures in these two, so every side scores nothing.
  it('records a level game as a draw', () => {
    const done = trailOut(newMatch(players(2), 'ONE_V_ONE'));
    expect(done.winnerSeat).toBeNull();
    expect(done.lastResult).toHaveLength(2);
  });

  it('deals again when a winner is required', () => {
    const state = newMatch(players(2), 'ONE_V_ONE', 0, { mustHaveWinner: true });
    const next = trailOut(state, (s) => s.round === 2);
    expect(next.status).toBe('active');
    expect(next.seats[0].hand).toHaveLength(10);
  });

  it('keeps dealing games until a match target is reached', () => {
    const next = trailOut(newMatch(players(2), 'ONE_V_ONE', 21), (s) => s.round === 2);
    expect(next.status).toBe('active');
  });

  it('remembers the last move', () => {
    const state = baseState({ table: [c('H', 7)] });
    state.seats[0].hand = [c('S', 7), c('D', 2)];
    const after = capture(state, 0, c('S', 7), ['H7']).state;
    expect(after.lastMove).toMatchObject({ seat: 0, kind: 'capture', card: c('S', 7), taken: [c('H', 7)] });
  });

  it('lists a capture once', () => {
    const state = baseState({ table: [c('H', 7)] });
    state.seats[0].hand = [c('S', 7)];
    expect(legalMoves(state, 0).filter((m) => m.kind === 'capture')).toHaveLength(1);
  });
});

describe('cardValue', () => {
  it('returns face value for ace-through-10', () => {
    expect(cardValue(c('S', 1))).toBe(1);
    expect(cardValue(c('S', 10))).toBe(10);
  });
  it('returns null for face cards (no numeric value)', () => {
    expect(cardValue(c('S', 11))).toBeNull();
    expect(cardValue(c('S', 12))).toBeNull();
    expect(cardValue(c('S', 13))).toBeNull();
  });
});

describe('legalMoves + capture', () => {
  it('finds a rank-match capture', () => {
    const state = baseState({
      table: [c('H', 7), c('D', 3)],
    });
    state.seats[0].hand = [c('S', 7)];
    const moves = legalMoves(state, 0);
    expect(moves.some((m) => m.kind === 'capture' && m.targetIds.includes('H7'))).toBe(true);
  });

  it('finds a sum-match capture over two loose numeric cards', () => {
    const state = baseState({ table: [c('H', 4), c('D', 3)] });
    state.seats[0].hand = [c('S', 7)];
    const moves = legalMoves(state, 0);
    const sumCapture = moves.find(
      (m) => m.kind === 'capture' && m.targetIds.length === 2 && m.targetIds.includes('H4') && m.targetIds.includes('D3'),
    );
    expect(sumCapture).toBeDefined();
  });

  it('applies a capture: removes cards from table, adds to capturedPile, advances turn', () => {
    const state = baseState({ table: [c('H', 7)] });
    state.seats[0].hand = [c('S', 7)];
    const result = capture(state, 0, c('S', 7), ['H7']);
    expect(result.error).toBeUndefined();
    expect(result.state.table).toHaveLength(0);
    expect(result.state.seats[0].capturedPile).toEqual(expect.arrayContaining([c('S', 7), c('H', 7)]));
    expect(result.state.currentSeat).toBe(1);
  });

  it('rejects an illegal capture', () => {
    const state = baseState({ table: [c('H', 9)] });
    state.seats[0].hand = [c('S', 7)];
    const result = capture(state, 0, c('S', 7), ['H9']);
    expect(result.error).toBe('Illegal capture');
  });

  it('rejects acting out of turn', () => {
    const state = baseState({ table: [c('H', 7)], currentSeat: 1 });
    state.seats[0].hand = [c('S', 7)];
    const result = capture(state, 0, c('S', 7), ['H7']);
    expect(result.error).toBe('Not your turn');
  });
});

describe('build + extend/take-over', () => {
  it('allows a build when the player holds a capturing card', () => {
    const state = baseState({ table: [c('H', 4)] });
    state.seats[0].hand = [c('S', 3), c('D', 7)]; // 3+4=7, holds a 7 to capture later
    const moves = legalMoves(state, 0);
    const buildMove = moves.find((m) => m.kind === 'build' && m.buildValue === 7);
    expect(buildMove).toBeDefined();
  });

  it('rejects a build when no capturing card is held', () => {
    const state = baseState({ table: [c('H', 4)] });
    state.seats[0].hand = [c('S', 3)]; // 3+4=7, nothing left to capture it with
    const moves = legalMoves(state, 0);
    expect(moves.some((m) => m.kind === 'build')).toBe(false);
  });

  it('creates a build that a later capture can pick up', () => {
    const state = baseState({ table: [c('H', 4)] });
    state.seats[0].hand = [c('S', 3), c('D', 7)];
    const built = build(state, 0, c('S', 3), ['H4'], 7);
    expect(built.error).toBeUndefined();
    expect(built.state.builds).toHaveLength(1);
    expect(built.state.builds[0].ownerSeat).toBe(0);
    expect(built.state.builds[0].value).toBe(7);
  });

  it('extending a build changes its value and owner', () => {
    const state = baseState({
      currentSeat: 1,
      builds: [{ id: 'b1', ownerSeat: 0, cards: [c('S', 3), c('H', 4)], value: 7 }],
    });
    state.seats[1].hand = [c('D', 2), c('C', 9)]; // 7+2=9, holds a 9
    const result = extendOrTakeOverBuild(state, 1, 'b1', c('D', 2), 9);
    expect(result.error).toBeUndefined();
    expect(result.state.builds[0].value).toBe(9);
    expect(result.state.builds[0].ownerSeat).toBe(1);
  });
});

describe('trail', () => {
  it('moves a hand card to the table and advances the turn', () => {
    const state = baseState();
    state.seats[0].hand = [c('S', 2)];
    const result = trail(state, 0, c('S', 2));
    expect(result.error).toBeUndefined();
    expect(result.state.table).toEqual([c('S', 2)]);
    expect(result.state.currentSeat).toBe(1);
  });
});

describe('South African plays', () => {
  it("takes the top card of an opponent's pile together with a table card", () => {
    const state = baseState({ table: [c('H', 4)] });
    state.seats[0].hand = [c('S', 7), c('D', 2)];
    state.seats[1].capturedPile = [c('C', 9), c('C', 3)];
    const result = capture(state, 0, c('S', 7), ['H4', 'pile:1']);
    expect(result.error).toBeUndefined();
    expect(result.state.seats[1].capturedPile).toEqual([c('C', 9)]);
    expect(result.state.seats[0].capturedPile).toHaveLength(3);
    expect(result.state.seats[0].capturedPile.at(-1)).toEqual(c('C', 3)); // lowest on top
    expect(result.state.lastMove?.stolenFrom).toEqual([1]);
  });

  it('only reaches the top card, and never a partner', () => {
    const state = newMatch(players(4), 'TWO_V_TWO');
    Object.assign(state, { currentSeat: 0, table: [], builds: [] });
    state.seats[0].hand = [c('S', 9), c('D', 3)];
    state.seats[1].capturedPile = [c('C', 9), c('C', 3)];
    state.seats[2].capturedPile = [c('H', 9)];
    const captures = legalMoves(state, 0).filter((m) => m.kind === 'capture');
    expect(captures.map((m) => [m.card.rank, m.targetIds])).toEqual([[3, ['pile:1']]]);
  });

  const built = () =>
    baseState({
      table: [c('H', 5)],
      builds: [{ id: 'b1', ownerSeat: 0, cards: [c('S', 3), c('H', 4)], value: 7 }],
    });

  it('will not let a player with a build just throw a card', () => {
    const state = built();
    state.seats[0].hand = [c('D', 7), c('S', 2)];
    expect(legalMoves(state, 0).some((m) => m.kind === 'trail')).toBe(false);
    expect(trail(state, 0, c('S', 2)).error).toMatch('build on the table');
  });

  it('allows it when nothing else can be played', () => {
    const state = built();
    state.seats[0].hand = [c('S', 2)];
    expect(trail(state, 0, c('S', 2)).error).toBeUndefined();
  });

  it('allows it in the second deal of a two-player game', () => {
    const state = built();
    state.deal = 2;
    state.seats[0].hand = [c('D', 7), c('S', 2)];
    expect(trail(state, 0, c('S', 2)).error).toBeUndefined();
  });
});

describe('detectSweep', () => {
  it('is true only when the table+builds went from non-empty to empty', () => {
    expect(detectSweep(3, 0)).toBe(true);
    expect(detectSweep(0, 0)).toBe(false);
    expect(detectSweep(3, 1)).toBe(false);
  });
});

describe('scoreRound — 11-point SA scoring', () => {
  it('awards 1 point per ace, up to 4', () => {
    const state = baseState();
    state.seats[0].capturedPile = [c('S', 1), c('H', 1), c('D', 1), c('C', 1)];
    const results = scoreRound(state);
    const seat0 = results.find((r) => r.seatIndexes.includes(0))!;
    expect(seat0.breakdown.aces).toBe(4);
  });

  it('awards 1 point for 2 of spades and 1 for 5 of spades', () => {
    const state = baseState();
    state.seats[0].capturedPile = [c('S', 2), c('S', 5)];
    const results = scoreRound(state);
    const seat0 = results.find((r) => r.seatIndexes.includes(0))!;
    expect(seat0.breakdown.twoSpades).toBe(1);
    expect(seat0.breakdown.fiveSpades).toBe(1);
  });

  it('awards 2 points for 10 of diamonds', () => {
    const state = baseState();
    state.seats[0].capturedPile = [c('D', 10)];
    const results = scoreRound(state);
    const seat0 = results.find((r) => r.seatIndexes.includes(0))!;
    expect(seat0.breakdown.tenDiamonds).toBe(2);
  });

  it('awards most-spades and most-cards to the seat with more of each', () => {
    const state = baseState();
    state.seats[0].capturedPile = [c('S', 3), c('S', 4), c('S', 6), c('H', 9)];
    state.seats[1].capturedPile = [c('D', 8)];
    const results = scoreRound(state);
    const seat0 = results.find((r) => r.seatIndexes.includes(0))!;
    const seat1 = results.find((r) => r.seatIndexes.includes(1))!;
    expect(seat0.breakdown.mostSpades).toBe(1);
    expect(seat0.breakdown.mostCards).toBe(0); // only 4 cards, no most-cards bonus below 20
    expect(seat1.breakdown.mostSpades).toBe(0);
  });

  it('splits the most-spades point on a tie', () => {
    const state = baseState();
    state.seats[0].capturedPile = [c('S', 3)];
    state.seats[1].capturedPile = [c('S', 4)];
    const results = scoreRound(state);
    const seat0 = results.find((r) => r.seatIndexes.includes(0))!;
    const seat1 = results.find((r) => r.seatIndexes.includes(1))!;
    expect(seat0.breakdown.mostSpades).toBe(0.5);
    expect(seat1.breakdown.mostSpades).toBe(0.5);
  });

  it('awards 1 point for exactly 20 cards, 2 points for more than 20', () => {
    const twentyCards = Array.from({ length: 20 }, (_, i) => c('H', (i % 10) + 1));
    const state1 = baseState();
    state1.seats[0].capturedPile = twentyCards;
    state1.seats[1].capturedPile = Array.from({ length: 12 }, (_, i) => c('D', (i % 10) + 1));
    const r1 = scoreRound(state1);
    expect(r1.find((r) => r.seatIndexes.includes(0))!.breakdown.mostCards).toBe(1);

    const twentyOneCards = Array.from({ length: 21 }, (_, i) => c('H', (i % 10) + 1));
    const state2 = baseState();
    state2.seats[0].capturedPile = twentyOneCards;
    state2.seats[1].capturedPile = Array.from({ length: 11 }, (_, i) => c('D', (i % 10) + 1));
    const r2 = scoreRound(state2);
    expect(r2.find((r) => r.seatIndexes.includes(0))!.breakdown.mostCards).toBe(2);
  });

  it('total points across all seats sum to 11 when there are no ties', () => {
    const state = baseState();
    state.seats[0].capturedPile = [
      c('S', 1),
      c('H', 1),
      c('D', 1),
      c('S', 2),
      c('S', 5),
      c('D', 10),
      ...Array.from({ length: 15 }, (_, i) => c('C', (i % 9) + 3)),
    ];
    state.seats[1].capturedPile = [c('C', 1), c('D', 3)];
    const results = scoreRound(state);
    const total = results.reduce((acc, r) => acc + r.points, 0);
    expect(total).toBe(11);
  });
});

describe('sanitize — anti-cheat', () => {
  it('hides opponent hands but keeps the requesting seat visible', () => {
    const state = newMatch(
      [
        { userId: 'a', isAI: false, displayName: 'A' },
        { userId: 'b', isAI: false, displayName: 'B' },
      ],
      'ONE_V_ONE',
      11,
    );
    const sanitized = sanitizeCassinoStateForSeat(state, 0);
    expect(sanitized.seats[0].hand).toEqual(state.seats[0].hand);
    expect(sanitized.seats[1].hand.every((card) => card === null)).toBe(true);
  });

  it('spectator view hides every hand', () => {
    const state = newMatch(
      [
        { userId: 'a', isAI: false, displayName: 'A' },
        { userId: 'b', isAI: false, displayName: 'B' },
      ],
      'ONE_V_ONE',
      11,
    );
    const sanitized = sanitizeCassinoStateForSpectator(state);
    for (const seat of sanitized.seats) {
      expect(seat.hand.every((card) => card === null)).toBe(true);
    }
  });
});
