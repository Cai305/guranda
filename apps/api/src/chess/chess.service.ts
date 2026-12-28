import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { EventEmitter } from 'events';
import { Chess } from 'chess.js';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  FIRST_MOVE_GRACE_MS,
  RATED_CATEGORIES,
  START_RATING,
  categoryFor,
  hasMatingMaterial,
  matchWindow,
  nextRating,
} from './chess.rules';

// Never `include: true` a User: that row carries the password hash and phone.
const PLAYER = {
  select: {
    id: true,
    username: true,
    profile: { select: { displayName: true, avatarUrl: true } },
  },
} as const;
const INCLUDE = { whitePlayer: PLAYER, blackPlayer: PLAYER } as const;

type GameRow = NonNullable<Awaited<ReturnType<ChessService['rawGame']>>>;
export type Ending = 'white_won' | 'black_won' | 'draw' | 'aborted';
export interface MoveRec {
  san: string;
  from: string;
  to: string;
  clk: number | null;
}
export interface QueueEntry {
  userId: string;
  socketId: string;
  base: number;
  inc: number;
  rated: boolean;
  rating: number;
  joinedAt: number;
}

@Injectable()
export class ChessService implements OnModuleInit, OnModuleDestroy {
  /** Gateway listens here: 'update' (game view), 'match' ({whiteId, blackId, game}). */
  readonly events = new EventEmitter();

  private queue: QueueEntry[] = [];
  private matchTimer?: ReturnType<typeof setInterval>;
  private flagTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private abortTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private autoAbort = new Set<string>();

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    this.matchTimer = setInterval(() => void this.matchTick(), 1500);
    (this.matchTimer as any).unref?.();
    // Clocks live in memory timers, so re-arm them for games in progress.
    try {
      const live = await this.prisma.chessGame.findMany({
        where: { status: 'active', timeControl: { gt: 0 } },
        select: { id: true },
      });
      for (const g of live) void this.armTimers(g.id);
    } catch {
      /* DB not ready yet — nothing to re-arm */
    }
  }

  onModuleDestroy() {
    if (this.matchTimer) clearInterval(this.matchTimer);
    for (const t of this.flagTimers.values()) clearTimeout(t);
    for (const t of this.abortTimers.values()) clearTimeout(t);
  }

  // ── reading ─────────────────────────────────────────────────────────────

  rawGame(id: string) {
    return this.prisma.chessGame.findUnique({ where: { id }, include: INCLUDE });
  }

  async getGame(gameId: string) {
    const game = await this.rawGame(gameId);
    return game ? this.view(game) : null;
  }

  private load(game: { pgn: string; fen: string }): Chess {
    const chess = new Chess();
    if (game.pgn) {
      try {
        chess.loadPgn(game.pgn);
      } catch {
        chess.load(game.fen);
      }
    }
    return chess;
  }

  /** Moves as stored; older games only have a PGN, so rebuild from that. */
  private movesOf(game: GameRow): MoveRec[] {
    const stored = (game.moves as unknown as MoveRec[]) ?? [];
    if (stored.length > 0 || !game.pgn) return stored;
    return this.load(game)
      .history({ verbose: true })
      .map((m) => ({ san: m.san, from: m.from, to: m.to, clk: null }));
  }

  /** Clocks right now (ms), whether they tick, and whose turn it is. */
  private clocks(game: GameRow, plies: number, now = Date.now()) {
    let whiteMs = game.whiteClockMs;
    let blackMs = game.blackClockMs;
    // Games created before millisecond clocks existed only have seconds.
    if (game.timeControl > 0 && whiteMs === 0 && blackMs === 0) {
      whiteMs = game.whiteTime * 1000;
      blackMs = game.blackTime * 1000;
    }
    const turn: 'w' | 'b' = plies % 2 === 0 ? 'w' : 'b';
    const running = game.status === 'active' && game.timeControl > 0 && plies >= 2;
    if (running) {
      const elapsed = Math.max(0, now - game.lastMoveAt.getTime());
      if (turn === 'w') whiteMs -= elapsed;
      else blackMs -= elapsed;
    }
    return { whiteMs: Math.max(0, whiteMs), blackMs: Math.max(0, blackMs), turn, running };
  }

  view(game: GameRow) {
    const moves = this.movesOf(game);
    const now = Date.now();
    const c = this.clocks(game, moves.length, now);
    const player = (p: GameRow['whitePlayer']) => ({
      id: p.id,
      username: p.username,
      displayName: p.profile?.displayName || p.username,
      avatarUrl: p.profile?.avatarUrl ?? null,
    });
    return {
      id: game.id,
      whiteId: game.whiteId,
      blackId: game.blackId,
      whitePlayer: player(game.whitePlayer),
      blackPlayer: player(game.blackPlayer),
      pgn: game.pgn,
      fen: game.fen,
      status: game.status,
      endReason: game.endReason,
      timeControl: game.timeControl,
      increment: game.increment,
      category: game.category,
      rated: game.rated,
      whiteRating: game.whiteRating,
      blackRating: game.blackRating,
      whiteRatingChange: game.whiteRatingChange,
      blackRatingChange: game.blackRatingChange,
      drawOfferBy: game.drawOfferBy,
      moves,
      turn: c.turn,
      clockRunning: c.running,
      // Clocks as of serverNow; clients count down locally from here.
      whiteClockMs: Math.round(c.whiteMs),
      blackClockMs: Math.round(c.blackMs),
      whiteTime: Math.ceil(c.whiteMs / 1000),
      blackTime: Math.ceil(c.blackMs / 1000),
      serverNow: now,
      lastMoveAt: game.lastMoveAt,
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
    };
  }

  private publish(game: GameRow) {
    const v = this.view(game);
    this.events.emit('update', v);
    return v;
  }

  // ── ratings ─────────────────────────────────────────────────────────────

  private async ratingRow(userId: string, category: string) {
    return this.prisma.chessRating.upsert({
      where: { userId_category: { userId, category } },
      update: {},
      create: { userId, category, rating: START_RATING, peak: START_RATING },
    });
  }

  async getRatings(userId: string) {
    const rows = await this.prisma.chessRating.findMany({ where: { userId } });
    const out: Record<string, unknown> = {};
    for (const cat of RATED_CATEGORIES) {
      const r = rows.find((x) => x.category === cat);
      out[cat] = {
        rating: r?.rating ?? START_RATING,
        peak: r?.peak ?? START_RATING,
        games: r?.games ?? 0,
        wins: r?.wins ?? 0,
        losses: r?.losses ?? 0,
        draws: r?.draws ?? 0,
        provisional: (r?.games ?? 0) < 20,
      };
    }
    return out;
  }

  async leaderboard(category: string, take = 50) {
    if (!(RATED_CATEGORIES as string[]).includes(category))
      throw new BadRequestException('Unknown category');
    const rows = await this.prisma.chessRating.findMany({
      where: { category, games: { gt: 0 } },
      orderBy: [{ rating: 'desc' }, { games: 'desc' }],
      take: Math.min(Math.max(take, 1), 100),
      include: { user: PLAYER },
    });
    return rows.map((r, i) => ({
      rank: i + 1,
      userId: r.userId,
      username: r.user.username,
      displayName: r.user.profile?.displayName || r.user.username,
      avatarUrl: r.user.profile?.avatarUrl ?? null,
      rating: r.rating,
      games: r.games,
      wins: r.wins,
      losses: r.losses,
      draws: r.draws,
    }));
  }

  private async applyRatings(game: GameRow, ending: Ending) {
    const [w, b] = await Promise.all([
      this.ratingRow(game.whiteId, game.category),
      this.ratingRow(game.blackId, game.category),
    ]);
    const scoreW = ending === 'white_won' ? 1 : ending === 'black_won' ? 0 : 0.5;
    const newW = nextRating(w.rating, b.rating, scoreW as 0 | 0.5 | 1, w.games);
    const newB = nextRating(b.rating, w.rating, (1 - scoreW) as 0 | 0.5 | 1, b.games);
    const bump = (row: typeof w, rating: number, score: number) => ({
      rating,
      peak: Math.max(row.peak, rating),
      games: { increment: 1 },
      wins: { increment: score === 1 ? 1 : 0 },
      losses: { increment: score === 0 ? 1 : 0 },
      draws: { increment: score === 0.5 ? 1 : 0 },
    });
    await this.prisma.$transaction([
      this.prisma.chessRating.update({ where: { id: w.id }, data: bump(w, newW, scoreW) }),
      this.prisma.chessRating.update({ where: { id: b.id }, data: bump(b, newB, 1 - scoreW) }),
    ]);
    return { whiteRatingChange: newW - w.rating, blackRatingChange: newB - b.rating };
  }

  // ── creating games ──────────────────────────────────────────────────────

  async createGame(
    whiteId: string,
    blackId: string,
    timeControl: number,
    notify = true,
    opts: { increment?: number; rated?: boolean; autoAbort?: boolean } = {},
  ) {
    if (whiteId === blackId) throw new BadRequestException("You can't play yourself");
    const increment = Math.max(0, Math.min(opts.increment ?? 0, 180));
    const base = Math.max(0, Math.min(timeControl, 10800));
    const category = categoryFor(base, increment);
    const rated = !!opts.rated && category !== 'untimed';
    const chess = new Chess();

    let whiteRating: number | null = null;
    let blackRating: number | null = null;
    if (category !== 'untimed') {
      const [w, b] = await Promise.all([
        this.ratingRow(whiteId, category),
        this.ratingRow(blackId, category),
      ]);
      whiteRating = w.rating;
      blackRating = b.rating;
    }

    const created = await this.prisma.chessGame.create({
      data: {
        whiteId,
        blackId,
        pgn: chess.pgn(),
        fen: chess.fen(),
        status: 'active',
        timeControl: base,
        increment,
        category,
        rated,
        whiteTime: base,
        blackTime: base,
        whiteClockMs: base * 1000,
        blackClockMs: base * 1000,
        whiteRating,
        blackRating,
        moves: [],
      },
      include: INCLUDE,
    });

    if (notify) {
      for (const userId of [whiteId, blackId]) {
        await this.notifications.create(
          userId,
          'chess.invite',
          'Chess match found',
          "You've been matched into a chess game",
          { gameId: created.id },
        );
      }
    }
    if (opts.autoAbort) {
      this.autoAbort.add(created.id);
      this.armAbort(created.id);
    }
    return this.view(created);
  }

  /** Invite a specific player to a game. Starts right away; clocks wait for both first moves. */
  async challenge(
    fromId: string,
    opponentId: string,
    base: number,
    increment: number,
    rated: boolean,
    color: 'white' | 'black' | 'random',
  ) {
    const opponent = await this.prisma.user.findUnique({
      where: { id: opponentId },
      select: { id: true },
    });
    if (!opponent) throw new NotFoundException('Player not found');
    const iAmWhite = color === 'random' ? Math.random() < 0.5 : color === 'white';
    const game = await this.createGame(
      iAmWhite ? fromId : opponentId,
      iAmWhite ? opponentId : fromId,
      base,
      false,
      { increment, rated },
    );
    await this.notifications.create(
      opponentId,
      'chess.invite',
      'Chess challenge',
      'You have been challenged to a game of chess',
      { gameId: game.id },
    );
    return game;
  }

  // ── matchmaking ─────────────────────────────────────────────────────────

  async joinQueue(
    userId: string,
    socketId: string,
    base: number,
    inc: number,
    rated: boolean,
  ) {
    const category = categoryFor(base, inc);
    const wantRated = rated && category !== 'untimed';
    const rating =
      category === 'untimed'
        ? START_RATING
        : (await this.ratingRow(userId, category)).rating;
    this.queue = this.queue.filter((q) => q.userId !== userId);
    this.queue.push({
      userId,
      socketId,
      base,
      inc,
      rated: wantRated,
      rating,
      joinedAt: Date.now(),
    });
    void this.matchTick();
  }

  removeFromQueue(socketId: string) {
    this.queue = this.queue.filter((q) => q.socketId !== socketId);
  }

  cancelSearch(userId: string) {
    this.queue = this.queue.filter((q) => q.userId !== userId);
  }

  queueSize() {
    return this.queue.length;
  }

  private ticking = false;
  private async matchTick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      const taken = new Set<string>();
      for (const a of [...this.queue].sort((x, y) => x.joinedAt - y.joinedAt)) {
        if (taken.has(a.userId)) continue;
        let best: QueueEntry | undefined;
        for (const b of this.queue) {
          if (b === a || taken.has(b.userId) || b.userId === a.userId) continue;
          if (b.base !== a.base || b.inc !== a.inc || b.rated !== a.rated) continue;
          const window = matchWindow(Math.max(now - a.joinedAt, now - b.joinedAt));
          const gap = Math.abs(a.rating - b.rating);
          if (gap <= window && (!best || gap < Math.abs(a.rating - best.rating))) best = b;
        }
        if (!best) continue;
        taken.add(a.userId);
        taken.add(best.userId);
        const whiteFirst = Math.random() < 0.5;
        const [w, b] = whiteFirst ? [a, best] : [best, a];
        try {
          const game = await this.createGame(w.userId, b.userId, a.base, false, {
            increment: a.inc,
            rated: a.rated,
            autoAbort: true,
          });
          this.events.emit('match', { whiteId: w.userId, blackId: b.userId, game });
        } catch {
          /* leave them out of the queue; they can search again */
        }
      }
      this.queue = this.queue.filter((q) => !taken.has(q.userId));
    } finally {
      this.ticking = false;
    }
  }

  // ── playing ─────────────────────────────────────────────────────────────

  async makeMove(
    gameId: string,
    userId: string,
    from: string,
    to: string,
    promotion?: string,
  ) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return null;
    if (game.whiteId !== userId && game.blackId !== userId) return null;

    const chess = this.load(game);
    const turn = chess.turn();
    if (turn === 'w' && game.whiteId !== userId) return null;
    if (turn === 'b' && game.blackId !== userId) return null;

    const moves = this.movesOf(game);
    const plies = moves.length;
    const now = Date.now();
    const timed = game.timeControl > 0;
    const clk = this.clocks(game, plies, now);
    let moverMs = turn === 'w' ? clk.whiteMs : clk.blackMs;

    // Out of time before the move landed → the flag falls, the move doesn't count.
    if (timed && clk.running && moverMs <= 0) {
      return this.flag(game, turn);
    }

    let played;
    try {
      played = chess.move({ from, to, promotion });
    } catch {
      return null; // illegal
    }

    if (timed && plies >= 2) moverMs += game.increment * 1000;
    const whiteMs = turn === 'w' ? moverMs : clk.whiteMs;
    const blackMs = turn === 'b' ? moverMs : clk.blackMs;

    const record: MoveRec = {
      san: played.san,
      from: played.from,
      to: played.to,
      clk: timed ? Math.round(moverMs) : null,
    };

    let ending: Ending | null = null;
    let reason: string | null = null;
    if (chess.isCheckmate()) {
      ending = turn === 'w' ? 'white_won' : 'black_won';
      reason = 'checkmate';
    } else if (chess.isStalemate()) {
      ending = 'draw';
      reason = 'stalemate';
    } else if (chess.isInsufficientMaterial()) {
      ending = 'draw';
      reason = 'insufficient';
    } else if (chess.isThreefoldRepetition()) {
      ending = 'draw';
      reason = 'repetition';
    } else if (chess.isDraw()) {
      ending = 'draw';
      reason = 'fifty_move';
    }

    // Optimistic guard: a double-tap or a racing move loses here instead of corrupting the game.
    const saved = await this.prisma.chessGame.updateMany({
      where: { id: gameId, status: 'active', pgn: game.pgn },
      data: {
        pgn: chess.pgn(),
        fen: chess.fen(),
        moves: [...moves, record] as any,
        whiteClockMs: Math.round(whiteMs),
        blackClockMs: Math.round(blackMs),
        whiteTime: Math.ceil(whiteMs / 1000),
        blackTime: Math.ceil(blackMs / 1000),
        lastMoveAt: new Date(now),
        drawOfferBy: null,
      },
    });
    if (saved.count === 0) return null;

    if (ending && reason) return this.finish(gameId, ending, reason);

    const fresh = await this.rawGame(gameId);
    if (!fresh) return null;
    void this.armTimers(gameId);
    return this.publish(fresh);
  }

  async resign(gameId: string, userId: string) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return null;
    if (game.whiteId !== userId && game.blackId !== userId) return null;
    const plies = this.movesOf(game).length;
    // Nothing has been played: walking away is an abort, not a loss.
    if (plies < 2) return this.finish(gameId, 'aborted', 'aborted');
    const opponentId = game.whiteId === userId ? game.blackId : game.whiteId;
    const updated = await this.finish(
      gameId,
      game.whiteId === userId ? 'black_won' : 'white_won',
      'resignation',
    );
    if (updated) {
      await this.notifications.create(
        opponentId,
        'chess.resigned',
        'Opponent resigned',
        'Your opponent resigned — you win!',
        { gameId },
      );
    }
    return updated;
  }

  async abort(gameId: string, userId: string) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return null;
    if (game.whiteId !== userId && game.blackId !== userId) return null;
    if (this.movesOf(game).length >= 2) return null;
    return this.finish(gameId, 'aborted', 'aborted');
  }

  async offerDraw(gameId: string, userId: string) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return null;
    if (game.whiteId !== userId && game.blackId !== userId) return null;
    if (this.movesOf(game).length < 2) return null; // abort instead
    if (game.drawOfferBy && game.drawOfferBy !== userId) {
      return this.finish(gameId, 'draw', 'agreement'); // both want it
    }
    if (game.drawOfferBy === userId) return this.view(game);
    const updated = await this.prisma.chessGame.update({
      where: { id: gameId },
      data: { drawOfferBy: userId },
      include: INCLUDE,
    });
    return this.publish(updated);
  }

  async answerDraw(gameId: string, userId: string, accept: boolean) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return null;
    if (game.whiteId !== userId && game.blackId !== userId) return null;
    if (!game.drawOfferBy) return this.view(game);
    // The offerer can withdraw their own offer; only the other side can accept.
    if (game.drawOfferBy === userId) accept = false;
    if (accept) return this.finish(gameId, 'draw', 'agreement');
    const updated = await this.prisma.chessGame.update({
      where: { id: gameId },
      data: { drawOfferBy: null },
      include: INCLUDE,
    });
    return this.publish(updated);
  }

  // ── ending games & clocks ───────────────────────────────────────────────

  private async finish(gameId: string, ending: Ending, reason: string) {
    this.clearTimers(gameId);
    // Freeze the clocks at the moment the game ends (a flag leaves 0 for the loser).
    const pre = await this.rawGame(gameId);
    const frozen: { whiteClockMs?: number; blackClockMs?: number; whiteTime?: number; blackTime?: number } = {};
    if (pre && pre.status === 'active' && pre.timeControl > 0) {
      const c = this.clocks(pre, this.movesOf(pre).length);
      let w = c.whiteMs;
      let bl = c.blackMs;
      if (reason === 'timeout') {
        if (c.turn === 'w') w = 0;
        else bl = 0;
      }
      frozen.whiteClockMs = Math.round(w);
      frozen.blackClockMs = Math.round(bl);
      frozen.whiteTime = Math.ceil(w / 1000);
      frozen.blackTime = Math.ceil(bl / 1000);
    }
    const guard = await this.prisma.chessGame.updateMany({
      where: { id: gameId, status: 'active' },
      data: { status: ending, endReason: reason, drawOfferBy: null, ...frozen },
    });
    if (guard.count === 0) return null; // someone else ended it first
    const game = await this.rawGame(gameId);
    if (!game) return null;
    let patch = {};
    if (game.rated && ending !== 'aborted') patch = await this.applyRatings(game, ending);
    const done = await this.prisma.chessGame.update({
      where: { id: gameId },
      data: patch,
      include: INCLUDE,
    });
    this.autoAbort.delete(gameId);
    return this.publish(done);
  }

  /** `loser` ran out of time. Draw instead if the other side can't ever mate. */
  private async flag(game: GameRow, loser: 'w' | 'b') {
    const chess = this.load(game);
    const winnerColor = loser === 'w' ? 'b' : 'w';
    if (!hasMatingMaterial(chess, winnerColor)) {
      return this.finish(game.id, 'draw', 'timeout');
    }
    return this.finish(game.id, loser === 'w' ? 'black_won' : 'white_won', 'timeout');
  }

  private clearTimers(gameId: string) {
    const f = this.flagTimers.get(gameId);
    if (f) clearTimeout(f);
    this.flagTimers.delete(gameId);
    const a = this.abortTimers.get(gameId);
    if (a) clearTimeout(a);
    this.abortTimers.delete(gameId);
  }

  private async armTimers(gameId: string) {
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return;
    const old = this.flagTimers.get(gameId);
    if (old) clearTimeout(old);
    this.flagTimers.delete(gameId);

    const plies = this.movesOf(game).length;
    if (plies < 2) {
      this.armAbort(gameId);
      return;
    }
    const a = this.abortTimers.get(gameId);
    if (a) clearTimeout(a);
    this.abortTimers.delete(gameId);

    if (game.timeControl <= 0) return;
    const c = this.clocks(game, plies);
    const remaining = c.turn === 'w' ? c.whiteMs : c.blackMs;
    const t = setTimeout(() => void this.onFlagTimer(gameId), remaining + 40);
    (t as any).unref?.();
    this.flagTimers.set(gameId, t);
  }

  private armAbort(gameId: string) {
    if (!this.autoAbort.has(gameId)) return;
    const old = this.abortTimers.get(gameId);
    if (old) clearTimeout(old);
    const t = setTimeout(async () => {
      this.abortTimers.delete(gameId);
      const game = await this.rawGame(gameId);
      if (game && game.status === 'active' && this.movesOf(game).length < 2) {
        await this.finish(gameId, 'aborted', 'aborted');
      }
    }, FIRST_MOVE_GRACE_MS);
    (t as any).unref?.();
    this.abortTimers.set(gameId, t);
  }

  private async onFlagTimer(gameId: string) {
    this.flagTimers.delete(gameId);
    const game = await this.rawGame(gameId);
    if (!game || game.status !== 'active') return;
    const plies = this.movesOf(game).length;
    const c = this.clocks(game, plies);
    if (c.running && (c.turn === 'w' ? c.whiteMs : c.blackMs) <= 0) {
      await this.flag(game, c.turn);
    } else {
      void this.armTimers(gameId);
    }
  }

  // ── rematch, lists ──────────────────────────────────────────────────────

  async createRematch(originalGameId: string) {
    const original = await this.prisma.chessGame.findUnique({
      where: { id: originalGameId },
    });
    if (!original) return null;
    // Swap colours for the rematch, keep the same time control and rating mode.
    const rematch = await this.createGame(
      original.blackId,
      original.whiteId,
      original.timeControl,
      false,
      { increment: original.increment, rated: original.rated, autoAbort: true },
    );
    for (const userId of [original.whiteId, original.blackId]) {
      await this.notifications.create(
        userId,
        'chess.rematch_offer',
        'Rematch started',
        'A new rematch game has started',
        { gameId: rematch.id, originalGameId },
      );
    }
    return rematch;
  }

  async activeGames(userId: string) {
    const rows = await this.prisma.chessGame.findMany({
      where: { status: 'active', OR: [{ whiteId: userId }, { blackId: userId }] },
      orderBy: { lastMoveAt: 'desc' },
      take: 20,
      include: INCLUDE,
    });
    return rows.map((g) => this.view(g));
  }

  async history(userId: string, take = 30, before?: string) {
    const rows = await this.prisma.chessGame.findMany({
      where: {
        status: { notIn: ['active'] },
        OR: [{ whiteId: userId }, { blackId: userId }],
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 100),
      include: INCLUDE,
    });
    return rows.map((g) => {
      const v = this.view(g);
      // The list doesn't need every move.
      return { ...v, moves: undefined, moveCount: v.moves.length };
    });
  }

  assertPlayer(game: { whiteId: string; blackId: string }, userId: string) {
    if (game.whiteId !== userId && game.blackId !== userId)
      throw new ForbiddenException('Not your game');
  }
}
