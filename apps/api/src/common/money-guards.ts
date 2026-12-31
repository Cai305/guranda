import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Money and one-time actions are written as "update only if still allowed":
 * enough balance, still pending, not sold yet. The check and the write are one
 * SQL statement, so two requests arriving together cannot both pass it — which
 * reading the balance first and updating afterwards allowed.
 *
 *   wallet.update({
 *     where: { id, balanceMasheleni: { gte: amount + (await reservedRand(tx, { id })) } },
 *     data: { balanceMasheleni: { decrement: amount } },
 *   })
 */

/** Rand already promised to something that has not finished yet (a booked ride). It cannot be spent twice. */
export async function reservedRand(
  db: Pick<Prisma.TransactionClient, 'walletHold'>,
  wallet: { id: string } | { userId: string },
): Promise<number> {
  const holds = await db.walletHold.aggregate({
    where: { status: 'HELD', wallet },
    _sum: { amount: true },
  });
  return holds?._sum?.amount ?? 0;
}

/** Where-clause fields that make an update conditional. */
const STATE_GUARDS = ['status', 'saleStatus', 'soldAt', 'claimedAt', 'rewardStatus', 'remainingBudgetMsh', 'amountPaid'];

const notEnough = () => new BadRequestException('Not enough Rand for this. Money held for a ride cannot be spent.');
const alreadyDone = () => new ConflictException('This was already done. Refresh and check before trying again.');

/**
 * The same translation for a whole `$transaction`. In a grouped transaction
 * every step fails together and an untranslated one can be reported first, so
 * the model named in the error decides.
 */
export function transactionError(error: any) {
  if (error?.code !== 'P2025' || !/to update not found/i.test(error.meta?.cause ?? '')) return error;
  return error.meta.modelName === 'Wallet' ? notEnough() : alreadyDone();
}

/** Prisma reports a failed condition as "record not found"; turn that into something a person can act on. */
export const guardErrors: Prisma.Middleware = async (params, next) => {
  try {
    return await next(params);
  } catch (error: any) {
    const where = params.action === 'update' ? params.args?.where : undefined;
    if (error?.code !== 'P2025' || !where) throw error;
    if (params.model === 'Wallet' && where.balanceMasheleni) {
      throw notEnough();
    }
    if (STATE_GUARDS.some((key) => key in where)) {
      throw alreadyDone();
    }
    throw error;
  }
};
