import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { LudoGame, LudoProfile, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sendCategorizedPush } from '../common/push';
import {
  LUDO_DICE_SKINS,
  LUDO_ENTRY_FEES,
  LUDO_MAX_MISSED,
  LUDO_MODES,
  LUDO_TURN_SECONDS,
  LUDO_VARIANTS,
  LudoAction,
  LudoLeaderRow,
  LudoMode,
  LudoProfileDto,
  LudoReward,
  LudoSeatDto,
  LudoVariant,
  LegalMove,
  applyMove,
  createInitialTokens,
  getActiveSeats,
  getLegalMoves,
  getTeamOf,
  isPlayerFinished,
  nextActiveSeat,
  pathBetween,
  selectAIMove,
  updateRanking,
} from '@mxit2/types';

export interface LudoPlayer {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface LudoSettings {
  mode: LudoMode;
  variant: LudoVariant;
  entryFee: number;
}

interface QueueEntry extends LudoPlayer {
  socketId: string;
}

/** The parts of a game a turn changes. */
interface State {
  seats: LudoSeatDto[];
  tokens: number[][];
  captures: number[];
  missedTurns: number[];
  ranking: number[];
  currentSeat: number;
  diceValue: number | null;
  consecutiveSixes: number;
  status: 'waiting' | 'active' | 'finished' | 'cancelled';
  winnerTeam: number | null;
  lastAction: LudoAction | null;
  seq: number;
}

const BOT_NAMES = ['Zola', 'Thabo', 'Lerato', 'Sipho', 'Naledi', 'Kagiso', 'Amahle', 'Bongani'];
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Time the screens need to show a roll or a move before the next thing happens. */
const BOT_ROLL_MS = 900;
const BOT_MOVE_MS = 900;
const FORCED_MOVE_MS = 800;
const STEP_MS = 140;

@Injectable()
export class LudoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LudoService.name);
  private queues = new Map<string, QueueEntry[]>();
  private locks = new Map<string, Promise<unknown>>();
  private timers = new Map<string, NodeJS.Timeout>();
  private listeners: ((game: ReturnType<LudoService['view']>) => void)[] = [];
  private invited = new Set<string>();

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    // Matches still in play when the server stopped carry on from where they were.
    const live = await this.prisma.ludoGame.findMany({
      where: {
        status: 'active',
        turnDeadline: { not: null },
        updatedAt: { gt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
      },
    });
    for (const game of live) this.arm(game, LUDO_TURN_SECONDS * 1000);
  }

  onModuleDestroy() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** Called with every new state, whoever caused it (a player, the clock, a bot, the assistant). */
  onUpdate(listener: (game: ReturnType<LudoService['view']>) => void) {
    this.listeners.push(listener);
  }

  view(game: LudoGame) {
    return { ...game, serverNow: Date.now() };
  }

  private publish(game: LudoGame) {
    const view = this.view(game);
    for (const listener of this.listeners) listener(view);
    return view;
  }

  /** One change at a time per game, so a double tap can't roll twice. */
  private async withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    this.locks.set(key, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === run) this.locks.delete(key);
    }
  }

  private settings(input: Partial<LudoSettings>): LudoSettings {
    const mode = input.mode && LUDO_MODES[input.mode] ? input.mode : '1v1';
    const variant = input.variant && LUDO_VARIANTS[input.variant] ? input.variant : 'classic';
    const entryFee = LUDO_ENTRY_FEES.includes(Number(input.entryFee)) ? Number(input.entryFee) : 0;
    return { mode, variant, entryFee };
  }

  // ── Profile, coins and dice ──────────────────────────────────────────────

  private ensureProfile(userId: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.ludoProfile.upsert({ where: { userId }, create: { userId }, update: {} });
  }

  /** Days are counted in South African time. */
  private day(date: Date) {
    return Math.floor((date.getTime() + 2 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
  }

  private daily(profile: LudoProfile) {
    const today = this.day(new Date());
    const last = profile.lastDailyAt ? this.day(profile.lastDailyAt) : null;
    const available = last === null || last < today;
    const streak = !available ? profile.dailyStreak : last === today - 1 ? profile.dailyStreak + 1 : 1;
    return { available, streak, amount: Math.min(100 + (Math.max(streak, 1) - 1) * 50, 400) };
  }

  private profileView(profile: LudoProfile): LudoProfileDto {
    const daily = this.daily(profile);
    return {
      userId: profile.userId,
      coins: profile.coins,
      xp: profile.xp,
      played: profile.played,
      wins: profile.wins,
      captures: profile.captures,
      winStreak: profile.winStreak,
      bestStreak: profile.bestStreak,
      diceSkin: profile.diceSkin,
      ownedSkins: profile.ownedSkins,
      dailyStreak: profile.dailyStreak,
      dailyAvailable: daily.available,
      dailyAmount: daily.amount,
    };
  }

  async getProfile(userId: string) {
    return this.profileView(await this.ensureProfile(userId));
  }

  async claimDaily(userId: string) {
    const profile = await this.ensureProfile(userId);
    const daily = this.daily(profile);
    if (!daily.available) throw new BadRequestException('You already collected today. Come back tomorrow.');
    // Only one of two simultaneous claims can match the old timestamp.
    const claimed = await this.prisma.ludoProfile.updateMany({
      where: { userId, lastDailyAt: profile.lastDailyAt },
      data: { coins: { increment: daily.amount }, dailyStreak: daily.streak, lastDailyAt: new Date() },
    });
    if (!claimed.count) throw new BadRequestException('You already collected today.');
    return { claimed: daily.amount, profile: await this.getProfile(userId) };
  }

  /** Buys a dice skin if needed, then puts it on. */
  async useSkin(userId: string, skinId: string) {
    const skin = LUDO_DICE_SKINS.find((s) => s.id === skinId);
    if (!skin) throw new NotFoundException('No such dice');
    const profile = await this.ensureProfile(userId);
    if (!profile.ownedSkins.includes(skin.id)) {
      const bought = await this.prisma.ludoProfile.updateMany({
        where: { userId, coins: { gte: skin.price }, NOT: { ownedSkins: { has: skin.id } } },
        data: { coins: { decrement: skin.price }, ownedSkins: { push: skin.id }, diceSkin: skin.id },
      });
      if (!bought.count) throw new BadRequestException('Not enough Ludo coins yet.');
    } else {
      await this.prisma.ludoProfile.update({ where: { userId }, data: { diceSkin: skin.id } });
    }
    return this.getProfile(userId);
  }

  async leaderboard(userId: string): Promise<{ top: LudoLeaderRow[]; myRank: number | null }> {
    const rows = await this.prisma.ludoProfile.findMany({
      where: { played: { gt: 0 } },
      orderBy: [{ wins: 'desc' }, { xp: 'desc' }],
      take: 50,
      include: { user: { select: { username: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
    });
    const top = rows.map((r) => ({
      userId: r.userId,
      displayName: r.user.profile?.displayName || r.user.username,
      avatarUrl: r.user.profile?.avatarUrl ?? null,
      wins: r.wins,
      played: r.played,
      xp: r.xp,
      coins: r.coins,
    }));
    const me = await this.prisma.ludoProfile.findUnique({ where: { userId } });
    const myRank = me?.played
      ? 1 +
        (await this.prisma.ludoProfile.count({
          where: { played: { gt: 0 }, OR: [{ wins: { gt: me.wins } }, { wins: me.wins, xp: { gt: me.xp } }] },
        }))
      : null;
    return { top, myRank };
  }

  private async requireCoins(userId: string, fee: number) {
    const profile = await this.ensureProfile(userId);
    if (profile.coins < fee) {
      throw new BadRequestException(`You need ${fee} Ludo coins to join. You have ${profile.coins}.`);
    }
  }

  /** Takes the entry fee from every person at the table, all or nobody. */
  private async charge(userIds: string[], fee: number) {
    if (!fee) return;
    await this.prisma.$transaction(async (tx) => {
      for (const userId of userIds) {
        await this.ensureProfile(userId, tx);
        const paid = await tx.ludoProfile.updateMany({
          where: { userId, coins: { gte: fee } },
          data: { coins: { decrement: fee } },
        });
        if (!paid.count) throw new BadRequestException('Someone at the table does not have enough coins.');
      }
    });
  }

  private async seatFor(player: LudoPlayer, seatIndex: number): Promise<LudoSeatDto> {
    const profile = await this.ensureProfile(player.userId);
    return {
      seatIndex,
      userId: player.userId,
      isAI: false,
      displayName: player.displayName,
      avatarUrl: player.avatarUrl ?? null,
      diceSkin: profile.diceSkin,
    };
  }

  private emptySeat(seatIndex: number): LudoSeatDto {
    return { seatIndex, userId: null, isAI: false, displayName: '' };
  }

  private botSeat(seatIndex: number): LudoSeatDto {
    return { seatIndex, userId: null, isAI: true, displayName: BOT_NAMES[seatIndex % BOT_NAMES.length] };
  }

  // ── Matchmaking ──────────────────────────────────────────────────────────

  async joinQueue(input: Partial<LudoSettings>, player: LudoPlayer, socketId: string) {
    const settings = this.settings(input);
    await this.requireCoins(player.userId, settings.entryFee);
    for (const other of this.queues.values()) {
      const at = other.findIndex((p) => p.userId === player.userId);
      if (at !== -1) other.splice(at, 1);
    }
    const key = `${settings.mode}|${settings.variant}|${settings.entryFee}`;
    const list = this.queues.get(key) ?? [];
    this.queues.set(key, list);
    list.push({ ...player, socketId });

    const needed = getActiveSeats(LUDO_MODES[settings.mode]).length;
    if (list.length < needed) return null;
    const players = list.splice(0, needed);
    const game = await this.createStarted(
      settings,
      await this.seatsFor(settings.mode, players),
      players[0].userId,
    );
    return { game, socketIds: players.map((p) => p.socketId) };
  }

  removeFromQueue(socketId: string) {
    for (const list of this.queues.values()) {
      const idx = list.findIndex((p) => p.socketId === socketId);
      if (idx !== -1) list.splice(idx, 1);
    }
  }

  // ── Creating games ───────────────────────────────────────────────────────

  /** Fills the mode's playing seats in order; corners the mode does not use stay empty. */
  private async seatsFor(mode: LudoMode, players: LudoPlayer[]): Promise<LudoSeatDto[]> {
    const config = LUDO_MODES[mode];
    const active = getActiveSeats(config);
    return Promise.all(
      Array.from({ length: config.corners }, async (_, seatIndex) => {
        const at = active.indexOf(seatIndex);
        if (at === -1) return this.emptySeat(seatIndex);
        return players[at] ? this.seatFor(players[at], seatIndex) : this.botSeat(seatIndex);
      }),
    );
  }

  private async createStarted(settings: LudoSettings, seats: LudoSeatDto[], createdById: string) {
    const config = LUDO_MODES[settings.mode];
    const active = getActiveSeats(config);
    await this.charge(
      seats.filter((s) => s.userId).map((s) => s.userId as string),
      settings.entryFee,
    );
    const deadline = this.deadlineFor(seats[active[0]]);
    const game = await this.prisma.ludoGame.create({
      data: {
        ...settings,
        seats: seats as unknown as Prisma.InputJsonValue,
        tokens: createInitialTokens(config.corners, settings.variant, active) as unknown as Prisma.InputJsonValue,
        captures: Array(config.corners).fill(0),
        missedTurns: Array(config.corners).fill(0),
        currentSeat: active[0],
        status: 'active',
        turnDeadline: deadline,
        createdById,
      },
    });
    this.arm(game, seats[active[0]].isAI ? BOT_ROLL_MS * 2 : LUDO_TURN_SECONDS * 1000);
    return this.view(game);
  }

  /** A match against the computer. Free, and only ever seats the caller. */
  async startAIGame(input: Partial<LudoSettings>, player: LudoPlayer) {
    const settings = { ...this.settings(input), entryFee: 0 };
    return this.createStarted(settings, await this.seatsFor(settings.mode, [player]), player.userId);
  }

  // ── Private rooms ────────────────────────────────────────────────────────

  private async newCode() {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
      if (!(await this.prisma.ludoGame.findFirst({ where: { roomCode: code, status: 'waiting' } }))) return code;
    }
    throw new BadRequestException('Could not make a room, try again.');
  }

  async createRoom(input: Partial<LudoSettings>, host: LudoPlayer) {
    const settings = this.settings(input);
    await this.requireCoins(host.userId, settings.entryFee);
    await this.prisma.ludoGame.updateMany({
      where: { createdById: host.userId, status: 'waiting' },
      data: { status: 'cancelled' },
    });
    const config = LUDO_MODES[settings.mode];
    const active = getActiveSeats(config);
    const seats = Array.from({ length: config.corners }, (_, i) => this.emptySeat(i));
    seats[active[0]] = await this.seatFor(host, active[0]);
    const game = await this.prisma.ludoGame.create({
      data: {
        ...settings,
        seats: seats as unknown as Prisma.InputJsonValue,
        tokens: createInitialTokens(config.corners, settings.variant, active) as unknown as Prisma.InputJsonValue,
        captures: Array(config.corners).fill(0),
        missedTurns: Array(config.corners).fill(0),
        currentSeat: active[0],
        status: 'waiting',
        roomCode: await this.newCode(),
        createdById: host.userId,
      },
    });
    return this.view(game);
  }

  async joinRoom(code: string, player: LudoPlayer) {
    const found = await this.prisma.ludoGame.findFirst({
      where: {
        roomCode: String(code || '').trim().toUpperCase(),
        status: { in: ['waiting', 'active'] },
        createdAt: { gt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!found) throw new NotFoundException('No room with that code. Check it and try again.');
    return this.withLock(found.id, async () => {
      const game = await this.load(found.id);
      const seats = game.seats as unknown as LudoSeatDto[];
      if (seats.some((s) => s.userId === player.userId && !s.forfeited)) return this.view(game);
      if (game.status !== 'waiting') throw new BadRequestException('That game has already started.');
      await this.requireCoins(player.userId, game.entryFee);
      const free = getActiveSeats(LUDO_MODES[game.mode as LudoMode]).find((i) => !seats[i].userId);
      if (free === undefined) throw new BadRequestException('That room is full.');
      seats[free] = await this.seatFor(player, free);
      return this.publish(
        await this.prisma.ludoGame.update({
          where: { id: game.id },
          data: { seats: seats as unknown as Prisma.InputJsonValue, seq: { increment: 1 } },
        }),
      );
    });
  }

  async startRoom(gameId: string, userId: string) {
    return this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      if (game.status !== 'waiting') return this.view(game);
      if (game.createdById !== userId) throw new ForbiddenException('Only the host can start the game.');
      const seats = game.seats as unknown as LudoSeatDto[];
      const active = getActiveSeats(LUDO_MODES[game.mode as LudoMode]);
      const empty = active.filter((i) => !seats[i].userId);
      if (empty.length && game.entryFee > 0) {
        throw new BadRequestException('A room with an entry fee needs every seat filled by a friend.');
      }
      for (const i of empty) seats[i] = this.botSeat(i);
      await this.charge(
        seats.filter((s) => s.userId).map((s) => s.userId as string),
        game.entryFee,
      );
      const first = seats[active[0]];
      const updated = await this.prisma.ludoGame.update({
        where: { id: gameId },
        data: {
          seats: seats as unknown as Prisma.InputJsonValue,
          status: 'active',
          turnDeadline: this.deadlineFor(first),
          lastAction: { seq: game.seq + 1, type: 'start', seat: active[0] },
          seq: game.seq + 1,
        },
      });
      this.arm(updated, first.isAI ? BOT_ROLL_MS * 2 : LUDO_TURN_SECONDS * 1000);
      return this.publish(updated);
    });
  }

  /** Tells a friend about a waiting room. */
  async invite(gameId: string, hostId: string, friendId: string) {
    const game = await this.load(gameId);
    const seats = game.seats as unknown as LudoSeatDto[];
    const host = seats.find((s) => s.userId === hostId);
    if (!host) throw new ForbiddenException('You are not in this room.');
    if (game.status !== 'waiting' || !game.roomCode) throw new BadRequestException('This room is not open.');
    const friends = await this.prisma.friendship.findFirst({
      where: {
        status: 'accepted',
        OR: [
          { requesterId: hostId, addresseeId: friendId },
          { requesterId: friendId, addresseeId: hostId },
        ],
      },
    });
    if (!friends) throw new ForbiddenException('You can only invite friends.');
    const key = `${gameId}:${friendId}`;
    if (this.invited.has(key)) return { sent: true };
    this.invited.add(key);

    const title = 'Ludo invite';
    const body = `${host.displayName} wants you in their Ludo room. Code ${game.roomCode}`;
    const data = { type: 'ludo.invite', gameId, code: game.roomCode };
    await this.notifications.create(friendId, 'ludo.invite', title, body, data);
    const friend = await this.prisma.user.findUnique({ where: { id: friendId }, select: { expoPushToken: true } });
    if (friend?.expoPushToken) {
      await sendCategorizedPush(this.prisma, friendId, 'social', friend.expoPushToken, title, body, data);
    }
    return { sent: true };
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  private async load(gameId: string) {
    const game = await this.prisma.ludoGame.findUnique({ where: { id: String(gameId) } });
    if (!game) throw new NotFoundException('Game not found');
    return game;
  }

  async getGame(gameId: string) {
    const game = await this.prisma.ludoGame.findUnique({ where: { id: gameId } });
    return game ? this.view(game) : null;
  }

  /** The match or room the player can still get back to. */
  async activeFor(userId: string) {
    const game = await this.prisma.ludoGame.findFirst({
      where: {
        status: { in: ['active', 'waiting'] },
        updatedAt: { gt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
        seats: { array_contains: [{ userId }] },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const seat = game && (game.seats as unknown as LudoSeatDto[]).find((s) => s.userId === userId);
    return { game: game && seat && !seat.forfeited ? this.view(game) : null };
  }

  async isPlayer(gameId: string, userId: string) {
    const game = await this.prisma.ludoGame.findUnique({ where: { id: String(gameId) } });
    return !!game && (game.seats as unknown as LudoSeatDto[]).some((s) => s.userId === userId);
  }

  /** Restarts the clock for a match whose timer was lost (say, the server restarted). */
  async ensureRunning(gameId: string) {
    if (this.timers.has(gameId)) return;
    const game = await this.prisma.ludoGame.findUnique({ where: { id: String(gameId) } });
    if (game?.status === 'active' && game.turnDeadline) {
      this.arm(game, Math.max(BOT_ROLL_MS, game.turnDeadline.getTime() - Date.now()));
    }
  }

  // ── Turns ────────────────────────────────────────────────────────────────

  private canAct(game: LudoGame, userId: string) {
    if (game.status !== 'active') return false;
    const seat = (game.seats as unknown as LudoSeatDto[])[game.currentSeat];
    return !seat.isAI && seat.userId === userId;
  }

  async rollDice(gameId: string, userId: string) {
    return this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      if (!this.canAct(game, userId) || game.diceValue !== null) return null;
      const state = this.stateOf(game);
      state.missedTurns[game.currentSeat] = 0;
      return this.roll(game, state, false);
    });
  }

  async moveToken(gameId: string, userId: string, tokenIndex: number) {
    return this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      if (!this.canAct(game, userId) || game.diceValue === null) return null;
      const state = this.stateOf(game);
      state.missedTurns[game.currentSeat] = 0;
      return this.move(game, state, Number(tokenIndex), false);
    });
  }

  private stateOf(game: LudoGame): State {
    const corners = LUDO_MODES[game.mode as LudoMode].corners;
    const counts = (value: Prisma.JsonValue) => {
      const list = (value ?? []) as unknown as number[];
      return Array.from({ length: corners }, (_, i) => list[i] ?? 0);
    };
    return {
      seats: structuredClone(game.seats) as unknown as LudoSeatDto[],
      tokens: structuredClone(game.tokens) as unknown as number[][],
      captures: counts(game.captures),
      missedTurns: counts(game.missedTurns),
      ranking: [...((game.ranking ?? []) as unknown as number[])],
      currentSeat: game.currentSeat,
      diceValue: game.diceValue,
      consecutiveSixes: game.consecutiveSixes,
      status: game.status as State['status'],
      winnerTeam: game.winnerTeam,
      lastAction: null,
      seq: game.seq + 1,
    };
  }

  private legal(game: LudoGame, state: State, dice: number): LegalMove[] {
    const config = LUDO_MODES[game.mode as LudoMode];
    return getLegalMoves(state.tokens, state.currentSeat, config.corners, dice, config.teams, {
      variant: game.variant as LudoVariant,
      captures: state.captures,
    });
  }

  private nextSeat(game: LudoGame, state: State) {
    const config = LUDO_MODES[game.mode as LudoMode];
    return nextActiveSeat(
      state.currentSeat,
      config.corners,
      state.tokens,
      getActiveSeats(config),
      game.variant as LudoVariant,
    );
  }

  private async roll(game: LudoGame, state: State, auto: boolean) {
    const seat = state.currentSeat;
    const dice = randomInt(1, 7);
    const sixes = dice === 6 ? state.consecutiveSixes + 1 : 0;
    const passed: LudoAction['passed'] =
      sixes >= 3 ? 'three_sixes' : this.legal(game, state, dice).length === 0 ? 'no_moves' : undefined;

    if (passed) {
      state.currentSeat = this.nextSeat(game, state);
      state.diceValue = null;
      state.consecutiveSixes = 0;
    } else {
      state.diceValue = dice;
      state.consecutiveSixes = sixes;
    }
    state.lastAction = { seq: state.seq, type: 'roll', seat, dice, passed, auto };
    return this.commit(game, state);
  }

  private async move(game: LudoGame, state: State, tokenIndex: number, auto: boolean) {
    const config = LUDO_MODES[game.mode as LudoMode];
    const variant = game.variant as LudoVariant;
    const seat = state.currentSeat;
    const dice = state.diceValue as number;
    const move = this.legal(game, state, dice).find((m) => m.tokenIndex === tokenIndex);
    if (!move) return null;

    const from = state.tokens[seat][tokenIndex];
    const captured = move.capturedTargets.map((t) => ({ ...t, from: state.tokens[t.seat][t.token] }));
    state.tokens = applyMove(state.tokens, seat, move);
    state.captures[seat] += captured.length;
    const result = updateRanking(state.ranking, state.tokens, config.teams, config.corners, variant);
    state.ranking = result.ranking;
    state.diceValue = null;

    const extra: LudoAction['extraTurn'] =
      dice === 6 ? 'six' : captured.length ? 'capture' : move.entersHome ? 'home' : undefined;
    const done = isPlayerFinished(state.tokens[seat], config.corners, variant);
    state.lastAction = {
      seq: state.seq,
      type: 'move',
      seat,
      dice,
      tokenIndex,
      from,
      to: move.newLocalSteps,
      arrowFrom: move.arrowFrom,
      captured,
      extraTurn: result.over || done ? undefined : extra,
      auto,
    };

    if (result.over || this.onlyBotsLeft(game, state)) return this.finish(game, state);

    if (!extra || done) {
      state.currentSeat = this.nextSeat(game, state);
      state.consecutiveSixes = 0;
    }
    return this.commit(game, state);
  }

  /** True once every person has finished, so nobody sits watching the computer play itself. */
  private onlyBotsLeft(game: LudoGame, state: State) {
    const { teams } = LUDO_MODES[game.mode as LudoMode];
    if (!state.ranking.length) return false;
    return !teams.some(
      (team, i) => !state.ranking.includes(i) && team.some((s) => state.seats[s].userId && !state.seats[s].forfeited),
    );
  }

  private deadlineFor(seat: LudoSeatDto, extraMs = 0) {
    return new Date(Date.now() + (seat.isAI ? 0 : LUDO_TURN_SECONDS * 1000) + extraMs);
  }

  /** How long to wait before the clock acts for whoever's turn it now is. */
  private delayFor(game: LudoGame, state: State) {
    const action = state.lastAction;
    const hops =
      action?.type === 'move'
        ? pathBetween(action.from!, action.to!, LUDO_MODES[game.mode as LudoMode].corners).length
        : 0;
    const animation = hops * STEP_MS + (action?.captured?.length ? 500 : 0);
    const seat = state.seats[state.currentSeat];
    if (state.diceValue !== null) {
      const outcomes = new Set(
        this.legal(game, state, state.diceValue).map(
          (m) => `${state.tokens[state.currentSeat][m.tokenIndex]}>${m.newLocalSteps}`,
        ),
      );
      if (outcomes.size === 1) return { ms: FORCED_MOVE_MS + animation, forced: true, animation };
    }
    if (seat.isAI) {
      return { ms: (state.diceValue === null ? BOT_ROLL_MS : BOT_MOVE_MS) + animation, forced: false, animation };
    }
    return { ms: LUDO_TURN_SECONDS * 1000 + animation, forced: false, animation };
  }

  private async commit(game: LudoGame, state: State) {
    const plan = this.delayFor(game, state);
    const updated = await this.prisma.ludoGame.update({
      where: { id: game.id },
      data: {
        ...this.data(state),
        turnDeadline:
          state.status === 'active' ? this.deadlineFor(state.seats[state.currentSeat], plan.animation) : null,
      },
    });
    if (state.status === 'active') this.arm(updated, plan.ms);
    else this.disarm(game.id);
    return this.publish(updated);
  }

  private data(state: State): Prisma.LudoGameUpdateInput {
    return {
      seats: state.seats as unknown as Prisma.InputJsonValue,
      tokens: state.tokens,
      captures: state.captures,
      missedTurns: state.missedTurns,
      ranking: state.ranking,
      currentSeat: state.currentSeat,
      diceValue: state.diceValue,
      consecutiveSixes: state.consecutiveSixes,
      status: state.status,
      winnerTeam: state.winnerTeam,
      lastAction: (state.lastAction as unknown as Prisma.InputJsonValue) ?? Prisma.DbNull,
      seq: state.seq,
    };
  }

  private disarm(gameId: string) {
    clearTimeout(this.timers.get(gameId));
    this.timers.delete(gameId);
  }

  private arm(game: LudoGame, ms: number) {
    this.disarm(game.id);
    const timer: NodeJS.Timeout = setTimeout(() => {
      this.timers.delete(game.id);
      this.tick(game.id, game.seq).catch((e) => this.logger.error(`Ludo clock failed: ${e.message}`));
    }, ms) as unknown as NodeJS.Timeout;
    timer.unref?.();
    this.timers.set(game.id, timer);
  }

  /** The clock ran out: a bot plays its turn, or a person's move is made for them. */
  private async tick(gameId: string, seq: number) {
    await this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      if (game.status !== 'active' || game.seq !== seq) return;
      const state = this.stateOf(game);
      const seatIndex = state.currentSeat;
      let seat = state.seats[seatIndex];
      const forced = state.diceValue !== null && this.delayFor(game, state).forced;

      if (!seat.isAI && !forced) {
        state.missedTurns[seatIndex] += 1;
        if (state.missedTurns[seatIndex] >= LUDO_MAX_MISSED && seat.userId) {
          await this.drop(game, state, seat.userId);
          return;
        }
      }
      seat = state.seats[seatIndex];
      const auto = !seat.isAI && !forced;
      if (state.diceValue === null) {
        await this.roll(game, state, auto);
        return;
      }
      const config = LUDO_MODES[game.mode as LudoMode];
      const choice = selectAIMove(this.legal(game, state, state.diceValue), state.tokens[seatIndex], {
        tokens: state.tokens,
        seatIndex,
        corners: config.corners,
        teams: config.teams,
      });
      if (choice) await this.move(game, state, choice.tokenIndex, auto);
    });
  }

  // ── Leaving and finishing ────────────────────────────────────────────────

  async leave(gameId: string, userId: string) {
    return this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      const state = this.stateOf(game);
      const seat = state.seats.find((s) => s.userId === userId && !s.forfeited);
      if (!seat) return this.view(game);

      if (game.status === 'waiting') {
        if (game.createdById === userId) state.status = 'cancelled';
        else state.seats[seat.seatIndex] = this.emptySeat(seat.seatIndex);
        return this.commit(game, state);
      }
      if (game.status !== 'active') return this.view(game);
      return this.drop(game, state, userId);
    });
  }

  /** Takes a player out of a running match; the computer finishes their tokens. */
  private async drop(game: LudoGame, state: State, userId: string) {
    const { teams } = LUDO_MODES[game.mode as LudoMode];
    const seat = state.seats.find((s) => s.userId === userId && !s.forfeited)!;
    seat.isAI = true;
    seat.forfeited = true;
    state.lastAction = { seq: state.seq, type: 'left', seat: seat.seatIndex };
    await this.prisma.ludoProfile.updateMany({
      where: { userId },
      data: { played: { increment: 1 }, winStreak: 0 },
    });

    const humanTeams = (stillHere: boolean) =>
      teams
        .map((team, i) => ({ team, i }))
        .filter(({ team }) =>
          team.some((s) => state.seats[s].userId && (!stillHere || !state.seats[s].forfeited)),
        )
        .map(({ i }) => i);
    const here = humanTeams(true);
    if (!here.length) {
      state.status = 'cancelled';
      state.diceValue = null;
      return this.commit(game, state);
    }
    // People were playing each other and only one side is left: that side wins.
    if (humanTeams(false).length > 1 && here.length === 1 && !state.ranking.includes(here[0])) {
      state.ranking.push(here[0]);
      return this.finish(game, state);
    }
    return this.commit(game, state);
  }

  /** Ranks whoever is still playing by how far they got, then pays out. */
  private async finish(game: LudoGame, state: State) {
    const { teams } = LUDO_MODES[game.mode as LudoMode];
    const progress = (team: number) =>
      teams[team].reduce((sum, s) => sum + state.tokens[s].reduce((a, t) => a + t + 1, 0), 0);
    const rest = teams
      .map((_, i) => i)
      .filter((i) => !state.ranking.includes(i))
      .sort((a, b) => progress(b) - progress(a));
    state.ranking = [...state.ranking, ...rest];
    state.winnerTeam = state.ranking[0];
    state.status = 'finished';
    state.diceValue = null;

    const rewards = await this.payOut(game, state);
    const updated = await this.prisma.ludoGame.update({
      where: { id: game.id },
      data: { ...this.data(state), turnDeadline: null, rewards: rewards as unknown as Prisma.InputJsonValue },
    });
    this.disarm(game.id);
    return this.publish(updated);
  }

  private async payOut(game: LudoGame, state: State) {
    const { teams } = LUDO_MODES[game.mode as LudoMode];
    const pot = game.entryFee * state.seats.filter((s) => s.userId).length;
    // Two sides: winner takes all. More: first gets 70%, second 30%.
    const shares = teams.length === 2 ? [1, 0] : [0.7, 0.3];
    const vsBots = state.seats.filter((s) => s.userId).length === 1;
    const rewards: Record<string, LudoReward> = {};

    for (const seat of state.seats) {
      if (!seat.userId || seat.forfeited) continue;
      const team = getTeamOf(seat.seatIndex, teams);
      const place = state.ranking.indexOf(team) + 1;
      const teammates = teams[team].filter((s) => state.seats[s].userId && !state.seats[s].forfeited).length;
      const won = place === 1;
      const coins =
        Math.floor((pot * (shares[place - 1] ?? 0)) / teammates) + (won ? (vsBots ? 40 : 60) : vsBots ? 0 : 10);
      const xp = 20 + (won ? 40 : 0) + state.captures[seat.seatIndex] * 2;
      rewards[seat.userId] = { coins, xp, place };

      const profile = await this.ensureProfile(seat.userId);
      const streak = won ? profile.winStreak + 1 : 0;
      await this.prisma.ludoProfile.update({
        where: { userId: seat.userId },
        data: {
          coins: { increment: coins },
          xp: { increment: xp },
          played: { increment: 1 },
          wins: { increment: won ? 1 : 0 },
          captures: { increment: state.captures[seat.seatIndex] },
          winStreak: streak,
          bestStreak: Math.max(profile.bestStreak, streak),
        },
      });
    }
    return rewards;
  }

  // ── Rematch ──────────────────────────────────────────────────────────────

  private rematchVotes = new Map<string, Set<string>>();

  /** Starts the same table again once everyone still there has asked for it. */
  async rematch(gameId: string, userId: string) {
    return this.withLock(gameId, async () => {
      const game = await this.load(gameId);
      if (game.status !== 'finished') return null;
      const seats = game.seats as unknown as LudoSeatDto[];
      const people = seats.filter((s) => s.userId && !s.forfeited);
      if (!people.some((s) => s.userId === userId)) return null;
      if (game.entryFee > 0 && seats.some((s) => s.forfeited)) {
        throw new BadRequestException('Someone left, so this table cannot replay for coins.');
      }
      if (game.entryFee > 0) await this.requireCoins(userId, game.entryFee);

      const votes = this.rematchVotes.get(gameId) ?? new Set<string>();
      votes.add(userId);
      this.rematchVotes.set(gameId, votes);
      const state = { votes: [...votes], needed: people.length, gameId: null as string | null };
      if (votes.size < people.length) return state;

      this.rematchVotes.delete(gameId);
      const next = seats.map((s) => (s.forfeited ? this.botSeat(s.seatIndex) : s));
      const created = await this.createStarted(
        this.settings(game as unknown as LudoSettings),
        next,
        game.createdById,
      );
      state.gameId = created.id;
      return state;
    });
  }
}
