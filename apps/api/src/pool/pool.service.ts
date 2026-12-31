import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { addCoins, chargeCoins, parseStake } from '../common/play-coins';
import { rackBalls } from './rack';
import { newPoolState } from './rules';

interface QueueEntry {
  userId: string;
  displayName: string;
  socketId: string;
}

@Injectable()
export class PoolService {
  private queue: QueueEntry[] = [];

  constructor(private prisma: PrismaService) {}

  // ---- Matchmaking ----

  joinQueue(userId: string, displayName: string, socketId: string) {
    if (!this.queue.find((p) => p.userId === userId))
      this.queue.push({ userId, displayName, socketId });
    if (this.queue.length >= 2)
      return { matchFound: true, players: this.queue.splice(0, 2) };
    return { matchFound: false, players: [] as QueueEntry[] };
  }

  removeFromQueue(socketId: string) {
    const idx = this.queue.findIndex((p) => p.socketId === socketId);
    if (idx !== -1) this.queue.splice(idx, 1);
  }

  // ---- Game lifecycle ----

  async createGame(
    players: { userId: string; displayName: string }[],
    createdById: string,
  ) {
    const seats = players.map((p, i) => ({
      seatIndex: i,
      userId: p.userId,
      isAI: false,
      displayName: p.displayName,
    }));
    return this.prisma.poolGame.create({
      data: {
        seats: seats as any,
        balls: rackBalls() as any,
        state: newPoolState() as any,
        status: 'active',
        createdById,
      },
    });
  }

  /**
   * A play-coin stake against the computer. Those shots are simulated on the
   * phone, so the phone also reports who won — which is why only play coins,
   * never Rand, can be staked here.
   */
  async startAIMatch(userId: string, displayName: string, wager: unknown) {
    const stake = parseStake(wager);
    if (!stake) throw new BadRequestException('Choose a stake');
    return this.prisma.$transaction(async (tx) => {
      await chargeCoins(tx, userId, stake);
      const game = await tx.poolGame.create({
        data: {
          seats: [
            { seatIndex: 0, userId, isAI: false, displayName },
            { seatIndex: 1, userId: null, isAI: true, displayName: 'Computer' },
          ] as any,
          balls: rackBalls() as any,
          state: newPoolState() as any,
          status: 'active',
          wager: stake,
          coinStake: stake,
          createdById: userId,
        },
      });
      return { gameId: game.id, staked: stake };
    });
  }

  /** Settles that stake, once. */
  async finishAIMatch(userId: string, gameId: string, won: boolean) {
    const game = await this.getGame(gameId);
    if (!game || game.createdById !== userId) throw new NotFoundException('Game not found');
    const payout = won ? game.coinStake * 2 : 0;
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.poolGame.updateMany({
        where: { id: gameId, coinStake: { gt: 0 } },
        data: { coinStake: 0, status: 'finished' },
      });
      if (!claim.count) return { paidOut: 0 };
      await addCoins(tx, userId, payout);
      return { paidOut: payout };
    });
  }

  async getGame(id: string) {
    return this.prisma.poolGame.findUnique({ where: { id } });
  }

  seatOf(game: { seats: any }, userId: string): number | null {
    const seats = game.seats as any[];
    const idx = seats.findIndex((s) => s.userId === userId);
    return idx === -1 ? null : idx;
  }

  // Only the seat whose turn it currently is may submit a result — this is
  // the one integrity check needed since physics itself is trusted from
  // the client (deterministic, no hidden information to cheat with).
  async applyResult(gameId: string, userId: string, balls: any, state: any) {
    const game = await this.getGame(gameId);
    if (!game || game.status !== 'active') return null;
    const seatIndex = this.seatOf(game, userId);
    if (seatIndex === null) return null;
    const currentTurn = (game.state as any).turn;
    if (currentTurn !== seatIndex) return null;

    const finished = state.winner !== null && state.winner !== undefined;
    return this.prisma.poolGame.update({
      where: { id: gameId },
      data: { balls, state, status: finished ? 'finished' : 'active' },
    });
  }
}
