import {
  ARROW_JUMP, createInitialTokens, finishSteps, getLegalMoves, isPlayerFinished, pathBetween,
  selectAIMove, updateRanking, LUDO_MODES, ludoLevelForXp, ludoXpForLevel,
} from './ludoRules';

const duel = LUDO_MODES['1v1'];
const ffa = LUDO_MODES.ffa4;
const home = finishSteps(4);
const moves = (tokens: number[][], seat: number, dice: number, opts = {}) =>
  getLegalMoves(tokens, seat, 4, dice, duel.teams, opts);
/** Where seat 2 has to stand (its own step count) to sit on this global square. */
const seat2At = (global: number) => (global - 26 + 52) % 52;

describe('classic', () => {
  it('needs a six to leave the yard', () => {
    const tokens = createInitialTokens(4);
    expect(moves(tokens, 0, 5)).toEqual([]);
    expect(moves(tokens, 0, 6)).toHaveLength(4);
  });

  it('captures on a plain square but not on a safe one', () => {
    const tokens = createInitialTokens(4);
    tokens[0] = [10, -1, -1, -1];
    tokens[2] = [seat2At(14), -1, -1, -1];
    expect(moves(tokens, 0, 4)[0].capturedTargets).toEqual([{ seat: 2, token: 0 }]);
    tokens[2] = [seat2At(13), -1, -1, -1]; // an entry square, which is safe
    expect(moves(tokens, 0, 3)[0].capturedTargets).toEqual([]);
  });

  it('will not pass an opponent blockade', () => {
    const tokens = createInitialTokens(4);
    tokens[0] = [10, -1, -1, -1];
    tokens[2] = [seat2At(12), seat2At(12), -1, -1];
    expect(moves(tokens, 0, 4)).toEqual([]);
  });
});

describe('variants', () => {
  it('quick starts one token out for seated players only, and one home finishes', () => {
    const tokens = createInitialTokens(4, 'quick', [0, 2]);
    expect(tokens.map(t => t[0])).toEqual([0, -1, 0, -1]);
    expect(isPlayerFinished([home, -1, -1, -1], 4, 'quick')).toBe(true);
    expect(isPlayerFinished([home, -1, -1, -1], 4, 'classic')).toBe(false);
  });

  it('master goes round again until the player has captured', () => {
    const tokens = createInitialTokens(4);
    tokens[0] = [50, -1, -1, -1];
    expect(moves(tokens, 0, 4, { variant: 'master', captures: [0, 0, 0, 0] })[0].newLocalSteps).toBe(2);
    expect(moves(tokens, 0, 4, { variant: 'master', captures: [1, 0, 0, 0] })[0].newLocalSteps).toBe(54);
    expect(pathBetween(50, 2, 4)).toEqual([51, 0, 1, 2]);
  });

  it('arrow squares carry a token further', () => {
    const tokens = createInitialTokens(4);
    tokens[0] = [1, -1, -1, -1];
    const [move] = moves(tokens, 0, 2, { variant: 'arrow' });
    expect(move.arrowFrom).toBe(3);
    expect(move.newLocalSteps).toBe(3 + ARROW_JUMP);
    expect(moves(tokens, 0, 2)[0].newLocalSteps).toBe(3);
  });
});

describe('finishing order', () => {
  it('ends a duel as soon as one side is home', () => {
    const tokens = createInitialTokens(4);
    tokens[2] = [home, home, home, home];
    expect(updateRanking([], tokens, duel.teams, 4)).toEqual({ ranking: [1, 0], over: true });
  });

  it('keeps a four player game going until three have finished', () => {
    const tokens = createInitialTokens(4);
    tokens[1] = [home, home, home, home];
    expect(updateRanking([], tokens, ffa.teams, 4)).toEqual({ ranking: [1], over: false });
    tokens[3] = [...tokens[1]];
    tokens[0] = [...tokens[1]];
    expect(updateRanking([1], tokens, ffa.teams, 4)).toEqual({ ranking: [1, 0, 3, 2], over: true });
  });
});

describe('computer player', () => {
  it('takes a capture over moving further', () => {
    const tokens = createInitialTokens(4);
    tokens[0] = [10, 30, -1, -1];
    tokens[2] = [seat2At(14), -1, -1, -1];
    const pick = selectAIMove(moves(tokens, 0, 4), tokens[0], {
      tokens, seatIndex: 0, corners: 4, teams: duel.teams,
    });
    expect(pick?.tokenIndex).toBe(0);
  });
});

it('levels and xp thresholds agree', () => {
  for (const level of [1, 2, 5, 12]) expect(ludoLevelForXp(ludoXpForLevel(level))).toBe(level);
});
