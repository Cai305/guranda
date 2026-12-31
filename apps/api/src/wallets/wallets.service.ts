import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma.service';
import { VerificationService } from '../verification/verification.service';
import { EventBusService } from '../events/event-bus.service';
import { BadgeService } from '../profile/badge.service';
import { BlocksService } from '../blocks/blocks.service';
import { FriendsService } from '../friends/friends.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ChatService } from '../chat/chat.service';
import { ChatGateway } from '../chat/chat.gateway';
import { haversineKm, bearingDeg } from '../common/geo';
import { reservedRand } from '../common/money-guards';

// Mirrors MONEY_CARD_TAG in apps/mobile/src/components/cards/MoneyMiniCard.tsx —
// keep both in sync if this ever changes; the API only ever writes this
// shape, the mobile client is what decodes it.
const MONEY_CARD_TAG = '__moneyCard';

// AirPay ("send like AirDrop") reuses the same lat/lng each device already
// syncs every few minutes via POST /users/location (see AuthContext's
// syncLocation) — no separate proximity/BLE stack yet. A location is only
// treated as "nearby-worthy" if it's this fresh, so someone who closed the
// app an hour ago doesn't linger in someone else's radar.
const AIRPAY_LOCATION_FRESHNESS_MS = 30 * 60 * 1000;
const AIRPAY_MIN_RADIUS_M = 5;
const AIRPAY_MAX_RADIUS_M = 2000;
const AIRPAY_RESULT_LIMIT = 30;

// Content Contribution Remuneration pays out once a month, on the 14th, at
// midnight — this must stay in sync with the @Cron expression on
// payoutCreatorFunds() below, since getNextPayoutDate() is what the mobile
// client displays as "next payout" and it has to describe the same schedule
// the cron enforces. pendingCreatorFunds therefore represents "accumulated
// so far this pay period" (up to a month), not a running-forever balance.
function getNextPayoutDate(from = new Date()): Date {
  const next = new Date(from);
  next.setHours(0, 0, 0, 0);
  if (next.getDate() < 14) {
    next.setDate(14);
  } else {
    next.setMonth(next.getMonth() + 1, 14);
  }
  return next;
}

// ONE WALLET · ONE ECONOMY.
// The Rand (R) ledger balance is the single source of truth for every
// balance shown and every spend in Guranda — sends, AI transfers,
// purchases. The XRPL address remains the wallet's public identity for future
// on-chain settlement, but balances never come from the chain.

@Injectable()
export class WalletsService {
  constructor(
    private prisma: PrismaService,
    private verificationService: VerificationService,
    private eventBus: EventBusService,
    private badgeService: BadgeService,
    private blocksService: BlocksService,
    private friendsService: FriendsService,
    private notificationsService: NotificationsService,
    private chatService: ChatService,
    private chatGateway: ChatGateway,
  ) {}

  /**
   * People currently near the caller, for the AirPay radar. Distance comes
   * from each user's last-synced GPS fix (see the module-level comment) —
   * `needsLocation: true` means the caller has no fresh-enough fix of their
   * own yet, so the screen should prompt for location instead of showing an
   * empty radar. `contactsOnly` restricts results to accepted friends, same
   * relationship `getFriendIds` already gates CONTACTS-visibility stories
   * with.
   */
  async getNearbyForAirPay(userId: string, radiusMeters: number, contactsOnly: boolean) {
    const safeRadius = Math.max(
      AIRPAY_MIN_RADIUS_M,
      Math.min(AIRPAY_MAX_RADIUS_M, Number(radiusMeters) || 50),
    );
    const freshCutoff = new Date(Date.now() - AIRPAY_LOCATION_FRESHNESS_MS);

    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { locationLat: true, locationLng: true, locationUpdatedAt: true },
    });
    if (
      me?.locationLat == null ||
      me?.locationLng == null ||
      !me.locationUpdatedAt ||
      me.locationUpdatedAt < freshCutoff
    ) {
      return { needsLocation: true, radiusMeters: safeRadius, people: [] };
    }

    const blocked = await this.blocksService.getBlockedEitherDirection(userId);
    const friendIds = contactsOnly ? await this.friendsService.getFriendIds(userId) : null;

    const candidates = await this.prisma.user.findMany({
      where: {
        id: { not: userId },
        locationLat: { not: null },
        locationLng: { not: null },
        locationUpdatedAt: { gte: freshCutoff },
      },
      select: {
        id: true,
        username: true,
        locationLat: true,
        locationLng: true,
        profile: { select: { displayName: true, avatarUrl: true } },
      },
      take: 500, // same "scan then filter" shape as ride.service.ts's getNearbyOnlineDrivers
    });

    const people = candidates
      .filter((c) => !blocked.has(c.id))
      .filter((c) => !friendIds || friendIds.has(c.id))
      .map((c) => ({
        c,
        distanceMeters: Math.round(
          haversineKm(
            me.locationLat as number,
            me.locationLng as number,
            c.locationLat as number,
            c.locationLng as number,
          ) * 1000,
        ),
        bearingDeg: bearingDeg(
          me.locationLat as number,
          me.locationLng as number,
          c.locationLat as number,
          c.locationLng as number,
        ),
      }))
      .filter((entry) => entry.distanceMeters <= safeRadius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, AIRPAY_RESULT_LIMIT)
      .map(({ c, distanceMeters, bearingDeg: bearing }) => ({
        id: c.id,
        username: c.username,
        displayName: c.profile?.displayName ?? c.username,
        avatarUrl: c.profile?.avatarUrl ?? null,
        distanceMeters,
        bearingDeg: bearing,
      }));

    return { needsLocation: false, radiusMeters: safeRadius, people };
  }

  async getMyWallet(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({
      where: { userId },
      include: {
        transactions: {
          orderBy: { timestamp: 'desc' },
          take: 20,
        },
      },
    });

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }
    return wallet;
  }

  // Cursor-paginated transaction history for the "All Transactions" screen —
  // getMyWallet only ever returns the latest 20, which isn't enough to page
  // through everything. Same lt-cursor-on-timestamp shape as video.service.ts's
  // getFeed, minus the score-reranking pool trick (this list is plain
  // chronological, so no gap-under-cursor risk).
  async getWalletTransactionsPage(userId: string, cursor?: string, take = 20) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }
    const pageSize = Math.min(Math.max(take, 1), 50);
    const transactions = await this.prisma.transaction.findMany({
      where: {
        walletId: wallet.id,
        ...(cursor ? { timestamp: { lt: new Date(cursor) } } : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: pageSize,
    });
    const nextCursor =
      transactions.length < pageSize
        ? null
        : transactions[transactions.length - 1].timestamp.toISOString();
    return { transactions, nextCursor };
  }

  // Month-to-date totals for the Activity dashboard, computed over ALL of
  // this month's transactions (not just the latest 20 getMyWallet returns) —
  // "money in" matches the exact set of types the transaction list already
  // renders in green (isPositive in WalletDashboardScreen/WalletTransactionsScreen),
  // so the dashboard's total never disagrees with what the list shows.
  async getWalletSummary(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthTransactions = await this.prisma.transaction.findMany({
      where: { walletId: wallet.id, timestamp: { gte: periodStart } },
      select: { amount: true, type: true },
    });

    // Some types (e.g. VIDEO_REWARD_FUND, a reward-pool reservation) are
    // recorded with a negative amount as a ledger-internal debit convention
    // — a magnitude dashboard should always show "how much moved", so every
    // total and bar here is built from the absolute value, never the raw
    // signed amount.
    const POSITIVE_TYPES = new Set(['RECEIVE', 'DEPOSIT']);
    let moneyIn = 0;
    let moneyOut = 0;
    const byType = new Map<string, number>();
    for (const t of monthTransactions) {
      const amount = Math.abs(Number(t.amount));
      if (POSITIVE_TYPES.has(t.type)) moneyIn += amount;
      else moneyOut += amount;
      byType.set(t.type, (byType.get(t.type) ?? 0) + amount);
    }

    return {
      periodStart: periodStart.toISOString(),
      moneyIn,
      moneyOut,
      byType: Array.from(byType.entries())
        .map(([type, amount]) => ({ type, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  }

  /**
   * Transfer Rand between Guranda users on the ledger.
   * `destination` accepts a Guranda username or a wallet's XRPL address.
   */
  async sendMasheleni(
    senderUserId: string,
    destination: string,
    amount: string,
  ) {
    await this.verificationService.assertVerified(senderUserId, 'Sending Rand');

    const value = parseFloat(amount);
    if (!(value > 0)) {
      throw new BadRequestException('Invalid amount');
    }

    const senderWallet = await this.prisma.wallet.findUnique({
      where: { userId: senderUserId },
    });
    if (!senderWallet) {
      throw new BadRequestException('Sender wallet not found');
    }
    if (Number(senderWallet.balanceMasheleni) < value) {
      throw new BadRequestException(
        `Not enough Rand — balance is ${senderWallet.balanceMasheleni}`,
      );
    }

    // Resolve the recipient: xrpl address, then username, then a raw user
    // id — the last one exists for callers that only have a userId in scope
    // (e.g. sending to a chat partner via ChatScreen's `targetUserId`, which
    // has no username handy without an extra lookup of its own).
    let recipientWallet = await this.prisma.wallet.findFirst({
      where: { xrplAddress: destination },
    });
    if (!recipientWallet) {
      const byUsername = await this.prisma.user.findUnique({
        where: { username: destination.replace(/^@/, '') },
        include: { wallet: true },
      });
      recipientWallet = byUsername?.wallet ?? null;
    }
    if (!recipientWallet) {
      const byUserId = await this.prisma.user.findUnique({
        where: { id: destination },
        include: { wallet: true },
      });
      recipientWallet = byUserId?.wallet ?? null;
    }
    if (!recipientWallet) {
      throw new BadRequestException(
        'Recipient not found — use a Guranda username or wallet address',
      );
    }
    if (recipientWallet.id === senderWallet.id) {
      throw new BadRequestException('You cannot send Rand to yourself');
    }

    const [, , transaction] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: senderWallet.id, balanceMasheleni: { gte: Number(value) + (await reservedRand(this.prisma, { id: senderWallet.id })) } },
        data: { balanceMasheleni: { decrement: value } },
      }),
      this.prisma.wallet.update({
        where: { id: recipientWallet.id },
        data: { balanceMasheleni: { increment: value } },
      }),
      this.prisma.transaction.create({
        data: {
          walletId: senderWallet.id,
          amount: -value,
          type: 'SEND',
          status: 'SUCCESS',
        },
      }),
      this.prisma.transaction.create({
        data: {
          walletId: recipientWallet.id,
          amount: value,
          type: 'RECEIVE',
          status: 'SUCCESS',
        },
      }),
      this.prisma.event.create(
        this.eventBus.write('wallet.transfer.completed', senderWallet.id, {
          senderWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amount: value,
        }),
      ),
    ]);

    // Notification + an inline "You sent Rx to Y" card in their chat — both
    // best-effort: the transfer above already succeeded and committed, so a
    // failure here (e.g. the recipient blocked the sender, cutting off new
    // DIRECT messages) must never surface as a failed payment.
    this.notifyTransfer(senderUserId, recipientWallet.userId, value, transaction.id).catch((e) =>
      console.error('wallet transfer notify/chat-card failed:', e?.message),
    );

    return { success: true, transaction };
  }

  private async notifyTransfer(
    senderUserId: string,
    recipientUserId: string,
    amount: number,
    transactionId: string,
  ): Promise<void> {
    const sender = await this.prisma.user.findUnique({
      where: { id: senderUserId },
      select: { username: true, profile: { select: { displayName: true, avatarUrl: true } } },
    });
    const senderName = sender?.profile?.displayName || sender?.username || 'Someone';
    const amountLabel = amount.toFixed(2);

    await this.notificationsService.create(
      recipientUserId,
      'wallet.transfer.received',
      'Money received',
      `${senderName} sent you R${amountLabel}`,
      { amount, senderId: senderUserId, transactionId },
    );

    const chat = await this.chatService.createDirectChat(senderUserId, recipientUserId);
    // Both sides need to be in the socket room immediately, same reasoning
    // as chat.controller.ts's createDirectChat endpoint — otherwise whichever
    // side doesn't already have this chat open misses realtime delivery of
    // the card below until their next reconnect.
    await this.chatGateway.joinUserSockets(senderUserId, chat.id);
    await this.chatGateway.joinUserSockets(recipientUserId, chat.id);

    const content = JSON.stringify({
      [MONEY_CARD_TAG]: true,
      amount,
      senderId: senderUserId,
      senderName,
      senderAvatarUrl: sender?.profile?.avatarUrl ?? null,
      recipientId: recipientUserId,
      transactionId,
      sentAt: new Date().toISOString(),
    });
    const savedMessage = await this.chatService.sendMessage(senderUserId, chat.id, content);
    this.chatGateway.broadcastNewMessage(chat.id, savedMessage);
  }

  /**
   * Available balance for holds is a COMPUTED value (balance minus the sum
   * of this wallet's active holds), not a stored field — deliberately, so
   * every existing call site that reads `wallet.balanceMasheleni` directly
   * keeps working unchanged; only hold-aware flows need to think in terms
   * of "available" vs "total".
   */
  async availableBalance(walletId: string): Promise<number> {
    const [wallet, activeHolds] = await Promise.all([
      this.prisma.wallet.findUniqueOrThrow({ where: { id: walletId } }),
      this.prisma.walletHold.aggregate({
        where: { walletId, status: 'HELD' },
        _sum: { amount: true },
      }),
    ]);
    return Number(wallet.balanceMasheleni) - (activeHolds._sum.amount ?? 0);
  }

  /**
   * Escrow primitive (§10/§25 of the platform evolution plan): reserves
   * `amount` without touching balanceMasheleni yet. No live flow calls this
   * today — no booking/purchase flow needs a multi-step approve-then-spend
   * yet — this is the seed for the AI-planned-purchase flow described in
   * the plan's §7, tested directly rather than wired into an existing path.
   */
  async holdFunds(walletId: string, amount: number, reason: string, ttlMinutes = 15) {
    if (!(amount > 0)) throw new BadRequestException('Invalid hold amount');
    const available = await this.availableBalance(walletId);
    if (available < amount) {
      throw new BadRequestException(`Not enough available balance — R${available} free`);
    }
    return this.prisma.walletHold.create({
      data: {
        walletId,
        amount,
        reason,
        expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
      },
    });
  }

  /** Converts a HELD row into a real atomic debit — the actual spend. */
  async captureHold(holdId: string) {
    const hold = await this.prisma.walletHold.findUniqueOrThrow({ where: { id: holdId } });
    if (hold.status !== 'HELD') {
      throw new BadRequestException(`Hold is ${hold.status}, not HELD`);
    }
    const [, , , updatedHold] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: {
          id: hold.walletId,
          // everything reserved, this hold included, must still be there
          balanceMasheleni: { gte: Math.max(hold.amount, await reservedRand(this.prisma, { id: hold.walletId })) },
        },
        data: { balanceMasheleni: { decrement: hold.amount } },
      }),
      this.prisma.transaction.create({
        data: { walletId: hold.walletId, amount: -hold.amount, type: 'PAYMENT', status: 'SUCCESS' },
      }),
      this.prisma.event.create(
        this.eventBus.write('wallet.hold.captured', hold.walletId, { holdId, amount: hold.amount, reason: hold.reason }),
      ),
      this.prisma.walletHold.update({
        where: { id: holdId, status: 'HELD' },
        data: { status: 'CAPTURED', resolvedAt: new Date() },
      }),
    ]);
    return updatedHold;
  }

  /** Releases a hold back to spendable balance — nothing to reverse, since holding never touched balanceMasheleni. */
  async releaseHold(holdId: string) {
    const hold = await this.prisma.walletHold.findUniqueOrThrow({ where: { id: holdId } });
    if (hold.status !== 'HELD') {
      throw new BadRequestException(`Hold is ${hold.status}, not HELD`);
    }
    return this.prisma.walletHold.update({
      where: { id: holdId, status: 'HELD' },
      data: { status: 'RELEASED', resolvedAt: new Date() },
    });
  }

  /**
   * Start a deposit: real-world money (currently PayShap only) coming onto the
   * Rand ledger. No live PSP is wired in yet, so this returns payment
   * instructions against a fixed reference and leaves the request PENDING —
   * an admin confirms it once the money actually lands (or, later, a PSP
   * webhook can call confirmDeposit() directly instead of a human).
   */
  async requestDeposit(userId: string, amountZar: string) {
    const value = parseFloat(amountZar);
    if (!(value > 0)) {
      throw new BadRequestException('Invalid amount');
    }

    // The PayShap number that really receives deposits. Without one there is
    // nowhere to send money, so no instructions may be given out.
    const payShapId = process.env.DEPOSIT_PAYSHAP_ID?.trim();
    if (!payShapId) {
      throw new BadRequestException('Deposits are not available yet. Please do not send money to any number.');
    }

    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) {
      throw new BadRequestException('Wallet not found');
    }

    const reference = `GRD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const deposit = await this.prisma.depositRequest.create({
      data: {
        userId,
        walletId: wallet.id,
        reference,
        method: 'PAYSHAP',
        amountZar: value,
      },
    });

    return {
      ...deposit,
      payShapId,
      instructions: `Send R${value.toFixed(2)} via PayShap to ${payShapId} using reference ${reference}. Your Rand balance updates once it's confirmed.`,
    };
  }

  async listMyDeposits(userId: string) {
    return this.prisma.depositRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listPendingDeposits() {
    return this.prisma.depositRequest.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { username: true } } },
    });
  }

  async confirmDeposit(depositId: string, adminNote?: string) {
    const deposit = await this.prisma.depositRequest.findUnique({
      where: { id: depositId },
    });
    if (!deposit) {
      throw new NotFoundException('Deposit request not found');
    }
    if (deposit.status !== 'PENDING') {
      throw new BadRequestException(`Deposit is already ${deposit.status}`);
    }

    const [, , updated] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: deposit.walletId },
        data: { balanceMasheleni: { increment: deposit.amountZar } },
      }),
      this.prisma.transaction.create({
        data: {
          walletId: deposit.walletId,
          amount: deposit.amountZar,
          type: 'DEPOSIT',
          status: 'SUCCESS',
        },
      }),
      this.prisma.depositRequest.update({
        where: { id: depositId, status: 'PENDING' },
        data: { status: 'PAID', confirmedAt: new Date(), adminNote },
      }),
    ]);

    return updated;
  }

  async rejectDeposit(depositId: string, adminNote?: string) {
    const deposit = await this.prisma.depositRequest.findUnique({
      where: { id: depositId },
    });
    if (!deposit) {
      throw new NotFoundException('Deposit request not found');
    }
    if (deposit.status !== 'PENDING') {
      throw new BadRequestException(`Deposit is already ${deposit.status}`);
    }
    return this.prisma.depositRequest.update({
      where: { id: depositId, status: 'PENDING' },
      data: { status: 'REJECTED', confirmedAt: new Date(), adminNote },
    });
  }

  async getCreatorFundsSummary(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');
    return {
      // Accrued since the last payout — with a monthly cadence this is
      // effectively "how much you've earned this pay period so far".
      accumulatedThisMonth: wallet.pendingCreatorFunds,
      pendingBalance: wallet.pendingCreatorFunds,
      nextPayoutDate: getNextPayoutDate().toISOString(),
    };
  }

  /**
   * Real per-item breakdown behind Profile's "Content Earnings" row (was a
   * dead-end summary line before). Three genuinely real income sources —
   * checked against actual call sites, not just the Transaction.type enum
   * comment: CCR (story likes/comments/ranks, tracked as pending-until-
   * payout Transaction rows, same ones payoutCreatorFunds() batches),
   * story item sales (Transaction rows, seller side only — amount > 0),
   * and video gifts (Gift.context === 'video', the only Gift context a
   * real screen actually wires up; 'story' gifting is typed but never
   * used by any screen, so it's deliberately left out rather than shown
   * as an always-empty fake category).
   */
  async getContentEarningsBreakdown(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const CCR_TYPES = ['STORY_LIKE', 'STORY_COMMENT', 'STORY_RANK'];
    const CCR_LABEL: Record<string, string> = {
      STORY_LIKE: 'Story like',
      STORY_COMMENT: 'Story comment',
      STORY_RANK: 'Story rank bonus',
    };

    // CCR transactions come in debit/credit pairs on two different wallets
    // (see story.service.ts's chargeInteraction: the interactor's wallet
    // gets a negative row, the creator's wallet gets a positive one) — so
    // amount > 0 is required here too, or a creator who also likes other
    // people's stories would see their own outgoing CCR payments counted
    // as earnings.
    const ccrWhere = { walletId: wallet.id, type: { in: CCR_TYPES }, amount: { gt: 0 } };
    const storySalesWhere = { walletId: wallet.id, type: 'STORY_ITEM_SALE', amount: { gt: 0 } };

    const [ccrTx, storySales, videoGifts, allTimeCcr, allTimeSales, allTimeGifts] = await Promise.all([
      this.prisma.transaction.findMany({
        where: ccrWhere,
        orderBy: { timestamp: 'desc' },
        take: 30,
      }),
      this.prisma.transaction.findMany({
        where: storySalesWhere,
        orderBy: { timestamp: 'desc' },
        take: 30,
      }),
      this.prisma.gift.findMany({
        where: { recipientId: userId, context: 'video' },
        include: { sender: { select: { username: true, profile: { select: { displayName: true } } } } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.transaction.aggregate({ where: ccrWhere, _sum: { amount: true } }),
      this.prisma.transaction.aggregate({ where: storySalesWhere, _sum: { amount: true } }),
      this.prisma.gift.aggregate({ where: { recipientId: userId, context: 'video' }, _sum: { amount: true } }),
    ]);

    type Item = { id: string; source: 'ccr' | 'story_sale' | 'video_gift'; label: string; amount: number; status: string; when: string };
    const items: Item[] = [
      ...ccrTx.map((t) => ({
        id: t.id,
        source: 'ccr' as const,
        label: CCR_LABEL[t.type] ?? t.type,
        amount: Number(t.amount),
        status: t.status,
        when: t.timestamp.toISOString(),
      })),
      ...storySales.map((t) => ({
        id: t.id,
        source: 'story_sale' as const,
        label: 'Story item sold',
        amount: Number(t.amount),
        status: t.status,
        when: t.timestamp.toISOString(),
      })),
      ...videoGifts.map((g) => ({
        id: g.id,
        source: 'video_gift' as const,
        label: `${g.giftType} from ${g.sender.profile?.displayName || g.sender.username}`,
        amount: g.amount,
        status: 'SUCCESS',
        when: g.createdAt.toISOString(),
      })),
    ].sort((a, b) => b.when.localeCompare(a.when));

    return {
      summary: {
        pendingThisMonth: wallet.pendingCreatorFunds,
        nextPayoutDate: getNextPayoutDate().toISOString(),
        totalAllTime:
          Number(allTimeCcr._sum.amount ?? 0) +
          Number(allTimeSales._sum.amount ?? 0) +
          Number(allTimeGifts._sum.amount ?? 0),
      },
      items: items.slice(0, 50),
    };
  }

  // Batches every user's accrued Content Contribution Remuneration
  // (from story likes/comments/ranks — see StoryService) into their
  // spendable balance in one lump sum, matching getNextPayoutDate() above.
  @Cron('0 0 14 * *')
  async payoutCreatorFunds() {
    const wallets = await this.prisma.wallet.findMany({
      where: { pendingCreatorFunds: { gt: 0 } },
    });
    for (const wallet of wallets) {
      // Best-effort — an uncapped mint should never block a real payout.
      this.badgeService.mintUncapped(wallet.userId, 'CCR_CREATOR').catch(() => {});
      await this.prisma.$transaction([
        this.prisma.wallet.update({
          where: { id: wallet.id },
          data: {
            balanceMasheleni: { increment: wallet.pendingCreatorFunds },
            pendingCreatorFunds: 0,
          },
        }),
        this.prisma.transaction.updateMany({
          where: {
            walletId: wallet.id,
            status: 'PENDING',
            type: { in: ['STORY_LIKE', 'STORY_COMMENT', 'STORY_RANK'] },
          },
          data: { status: 'SUCCESS' },
        }),
      ]);
    }
    return { walletsPaid: wallets.length };
  }
}
