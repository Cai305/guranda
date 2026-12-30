import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { sendCategorizedPush } from '../common/push';
import { NotificationsService } from '../notifications/notifications.service';
import { AchievementsService } from '../achievements/achievements.service';
import type { RelationshipStatusType } from '@prisma/client';
import { ChatGateway } from '../chat/chat.gateway';
import { BlocksService } from '../blocks/blocks.service';
import { anniversaryInfo, localDay, questionFor } from './couple-questions';

const NUDGE_EVERY_MS = 60 * 60_000;

const AUTHOR_SELECT = {
  id: true,
  username: true,
  profile: { select: { displayName: true, avatarUrl: true } },
} as const;

function toFlatAuthor(user: any) {
  if (!user) return user;
  const { profile, ...rest } = user;
  return { ...rest, ...profile };
}

@Injectable()
export class RelationshipsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private achievements: AchievementsService,
    private chatGateway: ChatGateway,
    private blocks: BlocksService,
  ) {}

  private async hasActiveRelationship(userId: string): Promise<boolean> {
    const existing = await this.prisma.relationship.findFirst({
      where: { status: 'active', OR: [{ userAId: userId }, { userBId: userId }] },
    });
    return !!existing;
  }

  async sendRequest(requesterId: string, partnerId: string, intendedStatus: RelationshipStatusType = 'IN_RELATIONSHIP') {
    if (requesterId === partnerId) {
      throw new BadRequestException('You cannot send yourself a relationship request');
    }
    if (await this.blocks.isBlockedEitherDirection(requesterId, partnerId)) {
      throw new BadRequestException('You can\'t send this person a request');
    }
    if (await this.hasActiveRelationship(requesterId)) {
      throw new BadRequestException('You already have an active relationship linked');
    }
    if (await this.hasActiveRelationship(partnerId)) {
      throw new BadRequestException('That person already has an active relationship linked');
    }

    const existing = await this.prisma.relationshipRequest.findFirst({
      where: {
        OR: [
          { requesterId, partnerId },
          { requesterId: partnerId, partnerId: requesterId },
        ],
      },
    });
    if (existing) {
      if (existing.status === 'pending' && existing.requesterId === partnerId) {
        // They'd already asked us — treat this as accepting their request.
        return this.acceptRequest(existing.id, requesterId);
      }
      if (existing.status === 'pending') return existing; // already sent, no-op
    }

    const data = { requesterId, partnerId, status: 'pending', intendedStatus };
    const request = existing
      ? await this.prisma.relationshipRequest.update({ where: { id: existing.id }, data })
      : await this.prisma.relationshipRequest.create({ data });

    // Sending, cancelling and sending again must not ping them every time.
    const toldRecently = await this.prisma.notification.findFirst({
      where: {
        userId: partnerId,
        type: 'relationship.request',
        createdAt: { gt: new Date(Date.now() - NUDGE_EVERY_MS) },
        data: { path: ['requesterId'], equals: requesterId },
      },
      select: { id: true },
    });
    if (toldRecently) return request;

    const partner = await this.prisma.user.findUnique({ where: { id: partnerId } });
    if (partner?.expoPushToken) {
      await sendCategorizedPush(
        this.prisma,
        partnerId,
        'social',
        partner.expoPushToken,
        'New relationship request',
        'Someone wants to link up as a couple on Guranda',
      );
    }
    // Persistent inbox entry alongside the push — push is fire-and-forget
    // and does nothing for a user who wasn't looking at their phone at the
    // time; this is the first real Notification consumer (§25 of the
    // platform evolution plan).
    await this.notifications.create(
      partnerId,
      'relationship.request',
      'New relationship request',
      'Someone wants to link up as a couple on Guranda',
      { requestId: request.id, requesterId },
    );
    return request;
  }

  async acceptRequest(requestId: string, userId: string) {
    const request = await this.prisma.relationshipRequest.findUnique({ where: { id: requestId } });
    if (!request || request.partnerId !== userId) {
      throw new NotFoundException('Relationship request not found');
    }
    if (await this.hasActiveRelationship(request.requesterId)) {
      throw new BadRequestException('The requester already has an active relationship linked');
    }
    if (await this.hasActiveRelationship(userId)) {
      throw new BadRequestException('You already have an active relationship linked');
    }

    // The same two people getting back together reuse their old row.
    const before = await this.prisma.relationship.findFirst({
      where: {
        OR: [
          { userAId: request.requesterId, userBId: userId },
          { userAId: userId, userBId: request.requesterId },
        ],
      },
    });

    const [, relationship] = await this.prisma.$transaction([
      this.prisma.relationshipRequest.update({ where: { id: requestId }, data: { status: 'accepted' } }),
      before
        ? this.prisma.relationship.update({
            where: { id: before.id },
            data: {
              status: 'active', startDate: new Date(), endedAt: null, anniversaryDate: null,
              currentStreak: 0, lastActivityDate: null, spiceLevel: 'SWEET', spicyOptInA: false, spicyOptInB: false,
              showOnProfileA: true, showOnProfileB: true, nudgedAAt: null, nudgedBAt: null,
            },
          })
        : this.prisma.relationship.create({ data: { userAId: request.requesterId, userBId: userId } }),
      this.prisma.userProfile.update({
        where: { userId: request.requesterId },
        data: { relationshipStatus: request.intendedStatus },
      }),
      this.prisma.userProfile.update({
        where: { userId },
        data: { relationshipStatus: request.intendedStatus },
      }),
    ]);
    await this.notifications.create(
      request.requesterId,
      'relationship.request_accepted',
      'Relationship request accepted',
      'Your relationship request was accepted',
      { requestId: request.id, accepterId: userId },
    );
    this.achievements.evaluatePlatformAchievementsForUser(request.requesterId).catch(() => {});
    this.achievements.evaluatePlatformAchievementsForUser(userId).catch(() => {});
    return relationship;
  }

  async declineRequest(requestId: string, userId: string) {
    const request = await this.prisma.relationshipRequest.findUnique({ where: { id: requestId } });
    if (!request || request.partnerId !== userId) {
      throw new NotFoundException('Relationship request not found');
    }
    return this.prisma.relationshipRequest.update({ where: { id: requestId }, data: { status: 'declined' } });
  }

  async listPending(userId: string) {
    return this.prisma.relationshipRequest.findMany({
      where: { status: 'pending', partnerId: userId },
      include: { requester: { select: AUTHOR_SELECT } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getMine(userId: string) {
    const relationship = await this.prisma.relationship.findFirst({
      where: { status: 'active', OR: [{ userAId: userId }, { userBId: userId }] },
      include: {
        userA: { select: AUTHOR_SELECT },
        userB: { select: AUTHOR_SELECT },
      },
    });
    if (!relationship) return null;

    const { userA, userB, ...rest } = relationship;
    const partner = relationship.userAId === userId ? userB : userA;
    return {
      ...rest,
      partner: toFlatAuthor(partner),
      rank: rankForXp(relationship.xp),
    };
  }

  async updateStatus(userId: string, status: RelationshipStatusType) {
    // Ending a relationship is its own, deliberate step: changing the label
    // alone would leave the two still linked.
    if ((status === 'SINGLE' || status === 'PREFER_NOT_TO_SAY') && (await this.hasActiveRelationship(userId))) {
      throw new BadRequestException('You are still linked to a partner. End the relationship first.');
    }
    return this.prisma.userProfile.update({
      where: { userId },
      data: { relationshipStatus: status },
    });
  }

  private async nameOf(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { username: true, profile: { select: { displayName: true } } } });
    return user?.profile?.displayName || user?.username || 'Your partner';
  }

  /** An inbox entry and, if their settings allow it, a push. */
  private async tell(userId: string, type: string, title: string, body: string, data: Record<string, unknown> = {}) {
    await this.notifications.create(userId, type, title, body, data);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { expoPushToken: true } });
    await sendCategorizedPush(this.prisma, userId, 'social', user?.expoPushToken, title, body).catch(() => false);
  }

  private async mustBeLinked(userId: string) {
    const relationship = await this.prisma.relationship.findFirst({
      where: { status: 'active', OR: [{ userAId: userId }, { userBId: userId }] },
    });
    if (!relationship) throw new BadRequestException('You are not linked to a partner');
    const isA = relationship.userAId === userId;
    return { relationship, isA, partnerId: isA ? relationship.userBId : relationship.userAId };
  }

  /** Everything the Relationship screen shows, in one request. */
  async overview(userId: string) {
    const [profile, incoming, sent, linked] = await Promise.all([
      this.prisma.userProfile.findUnique({ where: { userId }, select: { relationshipStatus: true } }),
      this.listPending(userId),
      this.prisma.relationshipRequest.findMany({
        where: { status: 'pending', requesterId: userId },
        include: { partner: { select: AUTHOR_SELECT } },
        orderBy: { createdAt: 'desc' },
      }),
      this.getMine(userId),
    ]);
    const base = {
      status: profile?.relationshipStatus ?? null,
      incoming: incoming.map((r) => ({ id: r.id, intendedStatus: r.intendedStatus, person: toFlatAuthor(r.requester) })),
      sent: sent.map((r) => ({ id: r.id, intendedStatus: r.intendedStatus, person: toFlatAuthor(r.partner) })),
    };
    if (!linked) return { ...base, couple: null };

    const isA = linked.userAId === userId;
    const partnerId = linked.partner.id as string;
    const today = localDay();
    const [answers, completions] = await Promise.all([
      this.prisma.coupleDailyAnswer.findMany({ where: { relationshipId: linked.id }, orderBy: { day: 'desc' }, take: 60 }),
      this.prisma.coupleChallengeCompletion.findMany({
        where: { relationshipId: linked.id },
        include: { template: { select: { title: true } } },
        orderBy: { completedAt: 'desc' },
        take: 20,
      }),
    ]);

    const todays = answers.filter((a) => a.day.getTime() === today.getTime());
    const mine = todays.find((a) => a.userId === userId);
    const theirs = todays.find((a) => a.userId === partnerId);

    // Past days count as a memory only when both of them answered.
    const days = new Map<number, typeof answers>();
    for (const a of answers) days.set(a.day.getTime(), [...(days.get(a.day.getTime()) ?? []), a]);
    const answered = [...days.values()]
      .filter((pair) => pair.some((a) => a.userId === userId) && pair.some((a) => a.userId === partnerId))
      .map((pair) => ({
        kind: 'question' as const,
        at: pair[0].day.toISOString(),
        title: pair[0].question,
        mine: pair.find((a) => a.userId === userId)!.answer,
        theirs: pair.find((a) => a.userId === partnerId)!.answer,
      }));
    const challenges = completions.map((c) => ({ kind: 'challenge' as const, at: c.completedAt.toISOString(), title: c.template.title, note: c.note }));

    const lastNudge = isA ? linked.nudgedAAt : linked.nudgedBAt;
    return {
      ...base,
      couple: {
        id: linked.id,
        partner: linked.partner,
        rank: linked.rank,
        xp: linked.xp,
        nextRank: nextRank(linked.xp),
        streak: linked.currentStreak,
        since: (linked.anniversaryDate ?? linked.startDate).toISOString(),
        anniversaryDate: linked.anniversaryDate ? linked.anniversaryDate.toISOString().slice(0, 10) : null,
        ...anniversaryInfo(linked.anniversaryDate ?? linked.startDate, today),
        showOnProfile: isA ? linked.showOnProfileA : linked.showOnProfileB,
        partnerShowsOnProfile: isA ? linked.showOnProfileB : linked.showOnProfileA,
        nudgeAgainAt: lastNudge ? new Date(lastNudge.getTime() + NUDGE_EVERY_MS).toISOString() : null,
        daily: {
          question: (mine ?? theirs)?.question ?? questionFor(linked.id, today),
          myAnswer: mine?.answer ?? null,
          partnerAnswered: !!theirs,
          // Theirs stays hidden until I have answered too.
          partnerAnswer: mine && theirs ? theirs.answer : null,
        },
        memories: [...challenges, ...answered].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
      },
    };
  }

  async answerDaily(userId: string, answer: unknown) {
    const text = typeof answer === 'string' ? answer.trim() : '';
    if (!text) throw new BadRequestException('Write an answer first');
    if (text.length > 500) throw new BadRequestException('Keep it under 500 characters');
    const { relationship, partnerId } = await this.mustBeLinked(userId);
    if (await this.blocks.isBlockedEitherDirection(userId, partnerId)) {
      throw new BadRequestException('You can\'t send this right now');
    }
    const day = localDay();
    const todays = await this.prisma.coupleDailyAnswer.findMany({ where: { relationshipId: relationship.id, day } });
    const mine = todays.find((a) => a.userId === userId);
    const theirs = todays.find((a) => a.userId === partnerId);
    // Once both are in, they have been revealed and can't be rewritten.
    if (mine && theirs) throw new BadRequestException("You've both answered today's question");
    await this.prisma.coupleDailyAnswer.upsert({
      where: { relationshipId_day_userId: { relationshipId: relationship.id, day, userId } },
      create: { relationshipId: relationship.id, userId, day, question: theirs?.question ?? questionFor(relationship.id, day), answer: text },
      update: { answer: text },
    });
    if (!mine) {
      const name = await this.nameOf(userId);
      await this.tell(
        partnerId,
        'couples.daily_answered',
        theirs ? `${name} answered too` : `${name} answered today's question`,
        theirs ? 'You can both see the answers now.' : 'Answer it to see what they said.',
        { relationshipId: relationship.id },
      );
    }
    return this.overview(userId);
  }

  async nudge(userId: string) {
    const { relationship, isA, partnerId } = await this.mustBeLinked(userId);
    if (await this.blocks.isBlockedEitherDirection(userId, partnerId)) {
      throw new BadRequestException('You can\'t send this right now');
    }
    const now = new Date();
    // Claimed in one step so a double tap can't send two.
    const field = isA ? 'nudgedAAt' : 'nudgedBAt';
    const claimed = await this.prisma.relationship.updateMany({
      where: { id: relationship.id, OR: [{ [field]: null }, { [field]: { lt: new Date(now.getTime() - NUDGE_EVERY_MS) } }] },
      data: { [field]: now },
    });
    if (!claimed.count) throw new BadRequestException('You sent one not long ago. Try again in a little while.');
    await this.tell(partnerId, 'couples.nudge', `💗 ${await this.nameOf(userId)}`, 'is thinking of you.', { relationshipId: relationship.id });
    return { nudgeAgainAt: new Date(now.getTime() + NUDGE_EVERY_MS).toISOString() };
  }

  async setAnniversary(userId: string, date: unknown) {
    const { relationship } = await this.mustBeLinked(userId);
    let value: Date | null = null;
    if (date !== null && date !== '') {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Use a date like 2024-02-14');
      value = new Date(`${date}T00:00:00.000Z`);
      if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== date) throw new BadRequestException('That date does not exist');
      if (value.getTime() > localDay().getTime()) throw new BadRequestException('An anniversary can\'t be in the future');
      if (value.getUTCFullYear() < 1900) throw new BadRequestException('That is a long time ago');
    }
    await this.prisma.relationship.update({ where: { id: relationship.id }, data: { anniversaryDate: value } });
    return this.overview(userId);
  }

  async setVisibility(userId: string, showOnProfile: unknown) {
    const { relationship, isA } = await this.mustBeLinked(userId);
    const show = showOnProfile === true;
    await this.prisma.relationship.update({ where: { id: relationship.id }, data: isA ? { showOnProfileA: show } : { showOnProfileB: show } });
    return this.overview(userId);
  }

  async cancelRequest(requestId: string, userId: string) {
    const request = await this.prisma.relationshipRequest.findUnique({ where: { id: requestId } });
    if (!request || request.requesterId !== userId || request.status !== 'pending') {
      throw new NotFoundException('Relationship request not found');
    }
    await this.prisma.relationshipRequest.delete({ where: { id: requestId } });
    return { ok: true };
  }

  /** Either partner can end it, without the other having to agree. */
  async end(userId: string) {
    const { relationship, partnerId } = await this.mustBeLinked(userId);
    // Chats one of them opened to the other close with it.
    const between = { OR: [{ ownerId: userId, delegateId: partnerId }, { ownerId: partnerId, delegateId: userId }] };
    const shares = await this.prisma.chatShare.findMany({ where: between, select: { chatId: true, delegateId: true } });
    await this.prisma.$transaction([
      this.prisma.relationship.update({ where: { id: relationship.id }, data: { status: 'ended', endedAt: new Date() } }),
      this.prisma.chatShare.deleteMany({ where: between }),
      this.prisma.relationshipRequest.updateMany({
        where: { OR: [{ requesterId: userId, partnerId }, { requesterId: partnerId, partnerId: userId }] },
        data: { status: 'ended' },
      }),
      this.prisma.userProfile.updateMany({ where: { userId: { in: [userId, partnerId] } }, data: { relationshipStatus: 'SINGLE' } }),
    ]);
    for (const share of shares) {
      const member = await this.prisma.chatMember.findUnique({ where: { chatId_userId: { chatId: share.chatId, userId: share.delegateId } }, select: { chatId: true } });
      if (!member) this.chatGateway.leaveUserSockets(share.delegateId, share.chatId);
    }
    await this.tell(partnerId, 'relationship.ended', 'Relationship unlinked', `${await this.nameOf(userId)} removed the relationship link.`);
    return { ok: true };
  }
}

const RANK_THRESHOLDS: { min: number; name: string }[] = [
  { min: 6000, name: 'Legendary Couple' },
  { min: 3000, name: 'Diamond Couple' },
  { min: 1500, name: 'Platinum Couple' },
  { min: 700, name: 'Gold Couple' },
  { min: 300, name: 'Silver Couple' },
  { min: 100, name: 'Bronze Couple' },
  { min: 0, name: 'New Couple' },
];

// Derived from xp on read, not stored — avoids a second field that can
// drift out of sync with the source-of-truth xp value.
export function nextRank(xp: number): { name: string; at: number; from: number } | null {
  const above = [...RANK_THRESHOLDS].reverse().find((t) => t.min > xp);
  if (!above) return null;
  return { name: above.name, at: above.min, from: RANK_THRESHOLDS.find((t) => xp >= t.min)!.min };
}

export function rankForXp(xp: number): string {
  return RANK_THRESHOLDS.find((t) => xp >= t.min)!.name;
}
