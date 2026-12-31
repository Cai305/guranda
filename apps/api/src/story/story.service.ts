import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { FriendsService } from '../friends/friends.service';
import { SongsService } from '../songs/songs.service';
import { reservedRand } from '../common/money-guards';

// CCR = "creator support rate" — the flat Rand cost of each paid interaction
// (like/comment/rank) on a labeled story, paid straight to its author. Server
// is authoritative; the client only displays this for UX.
const CCR_RATE = 0.58;

// Badge utility (product decision, 2026-09) — CCR_CREATOR badge holders
// (earned by receiving their own first CCR payout) pay less to support
// other creators' stories. Same standing-discount pattern as
// GiftsService.myGiftDiscount and CardsTournamentsService's Card Shark
// discount: the CREATOR still receives the full CCR_RATE — only the
// interactor's debit is discounted, the platform absorbs the difference.
const CCR_CREATOR_DISCOUNT_RATE = 0.15;

const USER_SELECT = { id: true, username: true, profile: true } as const;

// Flattens the nested `profile: {displayName, avatarUrl, ...}` Prisma include
// onto the author object, same convention as posts.service.ts's toPostAuthor
// — mobile's StoryDto.author is a flat UserProfile, not `{profile: {...}}}`.
function toStoryAuthor(user: any) {
  if (!user) return user;
  const { profile, ...rest } = user;
  return { ...rest, ...profile };
}

@Injectable()
export class StoryService {
  constructor(
    private prisma: PrismaService,
    private friends: FriendsService,
    private songsService: SongsService,
  ) {}

  async createStory(
    userId: string,
    dto: {
      textContent?: string;
      mediaUrl?: string;
      backgroundColor?: string;
      musicUrl?: string;
      musicTitle?: string;
      // Set when the music above came from the Guranda song catalog
      // (SongPickerScreen) rather than a raw device file — musicUrl/
      // musicTitle are still what actually plays, this just links back to
      // the catalog row so its useCount reflects real usage.
      songId?: string;
      label?: string;
      stickers?: any[];
      visibility?: 'PUBLIC' | 'CONTACTS';
      items?: {
        name: string;
        brand?: string;
        price?: number;
        isForSale?: boolean;
      }[];
    },
  ) {
    const visibility = dto.visibility === 'CONTACTS' ? 'CONTACTS' : 'PUBLIC';
    if (visibility === 'CONTACTS' && dto.items && dto.items.length > 0) {
      throw new BadRequestException(
        'Status posts cannot include shoppable products',
      );
    }
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    const story = await this.prisma.story.create({
      data: {
        userId,
        textContent: dto.textContent,
        mediaUrl: dto.mediaUrl,
        backgroundColor: dto.backgroundColor,
        musicUrl: dto.musicUrl,
        musicTitle: dto.musicTitle,
        songId: dto.songId,
        stickers: dto.stickers ?? undefined,
        label: dto.label ? dto.label.trim().toUpperCase() : null,
        visibility,
        expiresAt,
        items: {
          create: (dto.items ?? []).map((item) => ({
            name: item.name,
            brand: item.brand,
            price: item.price,
            isForSale: !!item.isForSale,
            sellerId: item.isForSale ? userId : null,
          })),
        },
      },
      include: { user: { select: USER_SELECT }, items: true },
    });
    if (dto.songId) await this.songsService.recordUse(dto.songId);
    return story;
  }

  async getFeed(userId: string) {
    const now = new Date();
    const friendIds = await this.friends.getFriendIds(userId);
    // General/ephemeral stories (labeled "of the Day" posts have their own
    // getLabeledFeed) that haven't expired, grouped by user. CONTACTS
    // (Status) stories from anyone but the caller and their accepted
    // friends never leave the database — this is the server-side gate, not
    // a client-side hide.
    const stories = await this.prisma.story.findMany({
      where: {
        expiresAt: { gt: now },
        OR: [
          { visibility: 'PUBLIC' },
          { visibility: 'CONTACTS', userId: { in: [userId, ...friendIds] } },
        ],
      },
      include: {
        user: { select: USER_SELECT },
        views: { where: { viewerId: userId }, select: { id: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const grouped = new Map<string, { user: any; stories: any[] }>();
    for (const { views, ...story } of stories) {
      const tagged = { ...story, viewedByMe: views.length > 0 };
      if (!grouped.has(story.userId)) {
        grouped.set(story.userId, { user: story.user, stories: [] });
      }
      grouped.get(story.userId)!.stories.push(tagged);
    }

    const result: { userId: string; user: any; stories: any[] }[] = [];
    const myGroup = grouped.get(userId);
    if (myGroup) {
      result.push({ userId, ...myGroup });
      grouped.delete(userId);
    }
    for (const [uid, data] of grouped) {
      result.push({ userId: uid, ...data });
    }

    return result;
  }

  /** The "of the Day" feed: non-expired labeled stories, optionally filtered to one label. */
  async getLabeledFeed(label?: string) {
    const now = new Date();
    const stories = await this.prisma.story.findMany({
      where: {
        expiresAt: { gt: now },
        label: label ? label.trim().toUpperCase() : { not: null },
      },
      include: {
        user: { select: USER_SELECT },
        items: true,
        likes: true,
        comments: true,
        ranks: true,
      },
      orderBy: { likes: { _count: 'desc' } },
    });

    // One grouped query instead of one gift lookup per story, same
    // avoid-N+1 approach used for the Social Feed's bookmark resolution.
    const giftTotals = await this.prisma.gift.groupBy({
      by: ['contextId'],
      where: { context: 'story', contextId: { in: stories.map((s) => s.id) } },
      _sum: { amount: true },
      _count: true,
    });
    const giftMap = new Map(
      giftTotals.map((g) => [g.contextId, { giftTotal: g._sum.amount ?? 0, giftCount: g._count }]),
    );

    // Mobile's StoryDto (and every other feed — posts/comments) expects the
    // author flattened under `author`, not Prisma's raw `user` relation name
    // with a nested `.profile` — without this TrendingStoriesFeed silently
    // falls back to a generic "User" name and a random-seed placeholder
    // avatar for every labeled story.
    return stories.map(({ user, ...s }) => ({
      ...s,
      author: toStoryAuthor(user),
      ...(giftMap.get(s.id) ?? { giftTotal: 0, giftCount: 0 }),
    }));
  }

  /** Top labels by post count, plus a day-bucketed series for the top label — used by admin and by the trending-chips row in the feed. */
  async getTrendingLabels(days = 7) {
    const since = new Date();
    since.setDate(since.getDate() - days);

    const labeled = await this.prisma.story.findMany({
      where: { label: { not: null }, createdAt: { gte: since } },
      select: { label: true, createdAt: true },
    });

    const counts: Record<string, number> = {};
    labeled.forEach((s) => {
      counts[s.label!] = (counts[s.label!] ?? 0) + 1;
    });

    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({ label, count }));
  }

  async deleteStory(storyId: string, userId: string) {
    return this.prisma.story.deleteMany({ where: { id: storyId, userId } });
  }

  /** Owner-only "who viewed my status" — most-recent-first. */
  async getStoryViewers(storyId: string, userId: string) {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
    });
    if (!story) throw new NotFoundException('Story not found');
    if (story.userId !== userId)
      throw new BadRequestException('Not your story');

    const rows = await this.prisma.storyView.findMany({
      where: { storyId },
      include: { viewer: { select: USER_SELECT } },
      orderBy: { viewedAt: 'desc' },
    });
    return rows.map(({ viewer, ...r }) => ({
      ...r,
      viewer: toStoryAuthor(viewer),
    }));
  }

  /** Idempotent — reopening a story doesn't create duplicate view rows.
   * Only CONTACTS (Status) stories are tracked: public "of the Day" stories
   * keep using their existing like/comment/rank/gift signals instead. */
  async recordView(storyId: string, viewerId: string) {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
    });
    if (!story) throw new NotFoundException('Story not found');
    if (story.userId === viewerId) return null;
    if (story.visibility !== 'CONTACTS') return null;

    return this.prisma.storyView.upsert({
      where: { storyId_viewerId: { storyId, viewerId } },
      create: { storyId, viewerId },
      update: {},
    });
  }

  // Surfaced separately from chargeInteraction() so the story UI can show
  // "15% off with your CCR Creator badge" before the interaction happens.
  async myCcrDiscount(userId: string) {
    const owned = await this.prisma.userBadge.findFirst({
      where: { userId, badge: { code: 'CCR_CREATOR' } },
    });
    return { active: !!owned, rate: CCR_CREATOR_DISCOUNT_RATE, standardRate: CCR_RATE };
  }

  async getMyStats(userId: string) {
    const [storyCount, likesReceived, commentsReceived, ranksReceived, myStoryIds] =
      await Promise.all([
        this.prisma.story.count({ where: { userId } }),
        this.prisma.storyLike.count({ where: { story: { userId } } }),
        this.prisma.storyComment.count({ where: { story: { userId } } }),
        this.prisma.storyRank.count({ where: { story: { userId } } }),
        this.prisma.story.findMany({ where: { userId }, select: { id: true } }),
      ]);
    // Gift.contextId is a free-form string, not a real FK to Story, so
    // gifts-received has to be resolved as a second query against the
    // user's own story ids rather than a join.
    const giftAgg = await this.prisma.gift.aggregate({
      where: { context: 'story', contextId: { in: myStoryIds.map((s) => s.id) } },
      _sum: { amount: true },
      _count: true,
    });
    return {
      storyCount,
      likesReceived,
      commentsReceived,
      ranksReceived,
      giftsReceived: giftAgg._sum.amount ?? 0,
      giftCount: giftAgg._count,
    };
  }

  private async chargeInteraction(storyId: string, userId: string) {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
    });
    if (!story) throw new NotFoundException('Story not found');

    const [wallet, hasDiscountBadge] = await Promise.all([
      this.prisma.wallet.findUnique({ where: { userId } }),
      this.prisma.userBadge.findFirst({ where: { userId, badge: { code: 'CCR_CREATOR' } } }),
    ]);
    if (!wallet) throw new BadRequestException('Wallet not found');
    const payerRate = hasDiscountBadge
      ? Math.round(CCR_RATE * (1 - CCR_CREATOR_DISCOUNT_RATE) * 100) / 100
      : CCR_RATE;
    if (Number(wallet.balanceMasheleni) < payerRate) {
      throw new BadRequestException(
        `Not enough Rand — balance is R${wallet.balanceMasheleni}`,
      );
    }

    const creatorWallet = await this.prisma.wallet.findUnique({
      where: { userId: story.userId },
    });
    if (!creatorWallet)
      throw new BadRequestException("Creator's wallet not found");

    return { story, wallet, creatorWallet, payerRate };
  }

  async like(storyId: string, userId: string) {
    const existing = await this.prisma.storyLike.findUnique({
      where: { storyId_userId: { storyId, userId } },
    });
    if (existing) throw new BadRequestException('Already liked');

    const { wallet, creatorWallet, payerRate } = await this.chargeInteraction(
      storyId,
      userId,
    );

    const [, , , like] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: wallet.id, balanceMasheleni: { gte: Number(payerRate) + (await reservedRand(this.prisma, { id: wallet.id })) } },
        data: { balanceMasheleni: { decrement: payerRate } },
      }),
      // Creator's share accrues into pendingCreatorFunds, not spendable
      // balance — the weekly payout batch (CreatorFundsService) moves it
      // into balanceMasheleni in one lump sum. Always the full CCR_RATE,
      // regardless of the payer's badge discount — the creator is never
      // the one who pays for that discount, the platform is.
      this.prisma.wallet.update({
        where: { id: creatorWallet.id },
        data: { pendingCreatorFunds: { increment: CCR_RATE } },
      }),
      this.prisma.transaction.createMany({
        data: [
          {
            walletId: wallet.id,
            amount: -payerRate,
            type: 'STORY_LIKE',
            status: 'SUCCESS',
          },
          {
            walletId: creatorWallet.id,
            amount: CCR_RATE,
            type: 'STORY_LIKE',
            status: 'PENDING',
          },
        ],
      }),
      this.prisma.storyLike.create({ data: { storyId, userId } }),
    ]);

    return like;
  }

  async comment(storyId: string, userId: string, text: string) {
    if (!text?.trim())
      throw new BadRequestException('Comment text is required');
    const existing = await this.prisma.storyComment.findUnique({
      where: { storyId_userId: { storyId, userId } },
    });
    if (existing) throw new BadRequestException('Already commented');

    const { wallet, creatorWallet, payerRate } = await this.chargeInteraction(
      storyId,
      userId,
    );

    const [, , , comment] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: wallet.id, balanceMasheleni: { gte: Number(payerRate) + (await reservedRand(this.prisma, { id: wallet.id })) } },
        data: { balanceMasheleni: { decrement: payerRate } },
      }),
      this.prisma.wallet.update({
        where: { id: creatorWallet.id },
        data: { pendingCreatorFunds: { increment: CCR_RATE } },
      }),
      this.prisma.transaction.createMany({
        data: [
          {
            walletId: wallet.id,
            amount: -payerRate,
            type: 'STORY_COMMENT',
            status: 'SUCCESS',
          },
          {
            walletId: creatorWallet.id,
            amount: CCR_RATE,
            type: 'STORY_COMMENT',
            status: 'PENDING',
          },
        ],
      }),
      this.prisma.storyComment.create({
        data: { storyId, userId, text: text.trim() },
      }),
    ]);

    return comment;
  }

  async rank(storyId: string, userId: string, value: number) {
    if (!Number.isInteger(value) || value < 1 || value > 10) {
      throw new BadRequestException('Rank must be an integer between 1 and 10');
    }
    const existing = await this.prisma.storyRank.findUnique({
      where: { storyId_userId: { storyId, userId } },
    });
    if (existing) throw new BadRequestException('Already ranked');

    const { wallet, creatorWallet, payerRate } = await this.chargeInteraction(
      storyId,
      userId,
    );

    const [, , , rank] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: wallet.id, balanceMasheleni: { gte: Number(payerRate) + (await reservedRand(this.prisma, { id: wallet.id })) } },
        data: { balanceMasheleni: { decrement: payerRate } },
      }),
      this.prisma.wallet.update({
        where: { id: creatorWallet.id },
        data: { pendingCreatorFunds: { increment: CCR_RATE } },
      }),
      this.prisma.transaction.createMany({
        data: [
          {
            walletId: wallet.id,
            amount: -payerRate,
            type: 'STORY_RANK',
            status: 'SUCCESS',
          },
          {
            walletId: creatorWallet.id,
            amount: CCR_RATE,
            type: 'STORY_RANK',
            status: 'PENDING',
          },
        ],
      }),
      this.prisma.storyRank.create({ data: { storyId, userId, value } }),
    ]);

    return rank;
  }

  async buyItem(storyId: string, itemId: string, buyerId: string) {
    const item = await this.prisma.storyItem.findUnique({
      where: { id: itemId },
    });
    if (!item || item.storyId !== storyId)
      throw new NotFoundException('Item not found');
    if (!item.isForSale)
      throw new BadRequestException('This item is not for sale');
    if (item.soldAt)
      throw new BadRequestException('This item has already sold');
    if (item.sellerId === buyerId)
      throw new BadRequestException('You cannot buy your own item');
    if (!item.sellerId)
      throw new BadRequestException('This item has no seller');

    const price = Number(item.price ?? 0);
    if (!(price > 0)) throw new BadRequestException('Invalid item price');

    const buyerWallet = await this.prisma.wallet.findUnique({
      where: { userId: buyerId },
    });
    if (!buyerWallet) throw new BadRequestException('Wallet not found');
    if (Number(buyerWallet.balanceMasheleni) < price) {
      throw new BadRequestException(
        `Not enough Rand — balance is R${buyerWallet.balanceMasheleni}`,
      );
    }
    const sellerWallet = await this.prisma.wallet.findUnique({
      where: { userId: item.sellerId },
    });
    if (!sellerWallet)
      throw new BadRequestException("Seller's wallet not found");

    const [, , , updatedItem] = await this.prisma.$transaction([
      this.prisma.wallet.update({
        where: { id: buyerWallet.id, balanceMasheleni: { gte: Number(price) + (await reservedRand(this.prisma, { id: buyerWallet.id })) } },
        data: { balanceMasheleni: { decrement: price } },
      }),
      this.prisma.wallet.update({
        where: { id: sellerWallet.id },
        data: { balanceMasheleni: { increment: price } },
      }),
      this.prisma.transaction.createMany({
        data: [
          {
            walletId: buyerWallet.id,
            amount: -price,
            type: 'STORY_ITEM_SALE',
            status: 'SUCCESS',
          },
          {
            walletId: sellerWallet.id,
            amount: price,
            type: 'STORY_ITEM_SALE',
            status: 'SUCCESS',
          },
        ],
      }),
      this.prisma.storyItem.update({
        where: { id: itemId, soldAt: null },
        data: { buyerId, soldAt: new Date() },
      }),
    ]);

    return updatedItem;
  }
}
