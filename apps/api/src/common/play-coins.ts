import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Play coins — the one currency every game stake and game prize uses. They are
 * earned in games, never bought and never turned into Rand, so a game result
 * can never create or take real money.
 *
 * The balance is LudoProfile.coins (Ludo had coins first; new players start
 * with 1000 and can collect a daily bonus).
 */
type Db = Pick<Prisma.TransactionClient, 'ludoProfile'>;

/** The biggest stake one game accepts. */
export const MAX_STAKE = 100;
/** The biggest tournament entry fee or live bet. */
export const MAX_ENTRY = 1000;

/** A stake as a whole number of coins; 0 means "just for fun". */
export function parseStake(value: unknown, max: number = MAX_STAKE): number {
  const stake = Number(value ?? 0);
  if (!Number.isInteger(stake) || stake < 0 || stake > max) {
    throw new BadRequestException(`A stake is a whole number of coins from 0 to ${max}`);
  }
  return stake;
}

function ensurePlayer(db: Db, userId: string) {
  return db.ludoProfile.upsert({ where: { userId }, create: { userId }, update: {} });
}

export async function coinBalance(db: Db, userId: string): Promise<number> {
  return (await ensurePlayer(db, userId)).coins;
}

/** Takes coins, or throws without changing anything if there are not enough. */
export async function chargeCoins(db: Db, userId: string, amount: number): Promise<void> {
  if (!(amount > 0)) return;
  await ensurePlayer(db, userId);
  const charged = await db.ludoProfile.updateMany({
    where: { userId, coins: { gte: amount } },
    data: { coins: { decrement: amount } },
  });
  if (!charged.count) throw new BadRequestException(`Not enough play coins — you need ${amount}`);
}

export async function addCoins(db: Db, userId: string, amount: number): Promise<void> {
  if (!(amount > 0)) return;
  await ensurePlayer(db, userId);
  await db.ludoProfile.update({ where: { userId }, data: { coins: { increment: Math.floor(amount) } } });
}
