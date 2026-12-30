import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ChatService } from '../chat/chat.service';
import { ChatGateway } from '../chat/chat.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { pollCard } from './ballot-cards';
import { personName } from './election-view';
import type { CreatePollDto } from './dto/create-poll.dto';

const PERSON = { select: { id: true, username: true, profile: { select: { displayName: true } } } };
const POLL_INCLUDE = {
  creator: PERSON,
  shares: { select: { chatId: true } },
  votes: { include: { user: PERSON }, orderBy: { updatedAt: 'asc' } },
} satisfies Prisma.PollInclude;

export type PollRow = Prisma.PollGetPayload<{ include: typeof POLL_INCLUDE }>;

export const pollClosed = (p: { closedAt: Date | null; closesAt: Date | null }, now = new Date()) =>
  !!p.closedAt || (!!p.closesAt && p.closesAt <= now);

/**
 * One poll as one person may see it. The tally stays hidden until they have
 * voted or voting is over, so early votes don't steer later ones. Anonymous
 * polls never name anyone.
 */
export function pollView(poll: PollRow, userId: string, now = new Date()) {
  const mine = poll.creatorId === userId;
  const myChoices = poll.votes.find((v) => v.userId === userId)?.choices ?? null;
  const closed = pollClosed(poll, now);
  const resultsVisible = mine || closed || !!myChoices;
  return {
    id: poll.id,
    question: poll.question,
    multiple: poll.multiple,
    anonymous: poll.anonymous,
    friends: poll.friends,
    closesAt: poll.closesAt,
    createdAt: poll.createdAt,
    closed,
    mine,
    creatorName: personName(poll.creator),
    myChoices,
    totalVoters: poll.votes.length,
    resultsVisible,
    options: poll.options.map((text, i) => {
      const voters = poll.votes.filter((v) => v.choices.includes(i));
      return {
        text,
        count: resultsVisible ? voters.length : null,
        voters: resultsVisible && !poll.anonymous ? voters.map((v) => personName(v.user)) : undefined,
      };
    }),
  };
}

export type PollView = ReturnType<typeof pollView>;

/** Which options lead, once there is at least one vote. More than one means a tie. */
export function leaders(view: Pick<PollView, 'options'>): string[] {
  const top = Math.max(0, ...view.options.map((o) => o.count ?? 0));
  return top === 0 ? [] : view.options.filter((o) => o.count === top).map((o) => o.text);
}

@Injectable()
export class PollService {
  constructor(
    private prisma: PrismaService,
    private chat: ChatService,
    private gateway: ChatGateway,
    private notifications: NotificationsService,
  ) {}

  private async friendIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.friendship.findMany({
      where: { status: 'accepted', OR: [{ requesterId: userId }, { addresseeId: userId }] },
      select: { requesterId: true, addresseeId: true },
    });
    return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
  }

  /** Every poll this person may vote in. */
  private async reachable(userId: string): Promise<Prisma.PollWhereInput> {
    const [memberships, friends] = await Promise.all([
      this.prisma.chatMember.findMany({ where: { userId }, select: { chatId: true } }),
      this.friendIds(userId),
    ]);
    return {
      OR: [
        { creatorId: userId },
        { shares: { some: { chatId: { in: memberships.map((m) => m.chatId) } } } },
        { friends: true, creatorId: { in: friends } },
        { votes: { some: { userId } } },
      ],
    };
  }

  private async load(pollId: string, userId: string): Promise<PollRow> {
    const poll = await this.prisma.poll.findFirst({
      where: { id: pollId, AND: [await this.reachable(userId)] },
      include: POLL_INCLUDE,
    });
    // The same answer whether it doesn't exist or isn't theirs to see.
    if (!poll) throw new NotFoundException('This poll isn’t open to you');
    return poll;
  }

  async list(userId: string, take = 40): Promise<PollView[]> {
    const polls = await this.prisma.poll.findMany({
      where: await this.reachable(userId),
      include: POLL_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return polls.map((p) => pollView(p, userId));
  }

  async get(pollId: string, userId: string): Promise<PollView> {
    return pollView(await this.load(pollId, userId), userId);
  }

  async assertChat(chatId: string, userId: string) {
    await this.chat.assertCanRead(chatId, userId);
    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
      select: { type: true, members: { where: { userId }, select: { id: true } } },
    });
    if (!chat || (chat.type !== 'DIRECT' && chat.type !== 'GROUP') || chat.members.length === 0) {
      throw new ForbiddenException('Polls can go in your own direct and group chats');
    }
  }

  async create(userId: string, dto: CreatePollDto): Promise<PollView> {
    const question = dto.question.trim();
    const options = dto.options.map((o) => o.trim()).filter(Boolean);
    if (!question) throw new BadRequestException('Ask a question');
    if (options.length < 2) throw new BadRequestException('Give at least two options');
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
      throw new BadRequestException('Two options say the same thing');
    }
    if (dto.chatId) await this.assertChat(dto.chatId, userId);

    const poll = await this.prisma.poll.create({
      data: {
        creatorId: userId,
        question,
        options,
        multiple: !!dto.multiple,
        anonymous: !!dto.anonymous,
        friends: !!dto.friends,
        closesAt: dto.closesInMinutes ? new Date(Date.now() + dto.closesInMinutes * 60_000) : null,
      },
    });
    if (dto.chatId) await this.post(userId, poll, dto.chatId);
    if (poll.friends) {
      const name = await this.chat.getDisplayName(userId);
      await Promise.all(
        (await this.friendIds(userId)).map((id) =>
          this.notifications.create(id, 'ballot.poll', `${name} started a poll`, question, { pollId: poll.id }),
        ),
      );
    }
    return this.get(poll.id, userId);
  }

  private async post(userId: string, poll: { id: string; question: string }, chatId: string) {
    const share = { pollId: poll.id, chatId };
    const already = await this.prisma.pollShare.findUnique({ where: { pollId_chatId: share } });
    if (!already) await this.prisma.pollShare.create({ data: share });
    try {
      await this.gateway.sendAndDeliver(userId, chatId, pollCard(poll));
    } catch (e) {
      // A card that never arrived must not leave the chat able to vote.
      if (!already) await this.prisma.pollShare.delete({ where: { pollId_chatId: share } });
      throw e;
    }
  }

  /** Only whoever started it decides who else gets in. */
  async share(pollId: string, userId: string, chatId: string) {
    const poll = await this.load(pollId, userId);
    if (poll.creatorId !== userId) throw new ForbiddenException('Only the person who started this poll can share it');
    if (pollClosed(poll)) throw new BadRequestException('This poll has closed');
    await this.assertChat(chatId, userId);
    await this.post(userId, poll, chatId);
    return { ok: true };
  }

  /** Voting again replaces the earlier vote while the poll is open. */
  async vote(pollId: string, userId: string, choices: number[]): Promise<PollView> {
    const poll = await this.load(pollId, userId);
    if (pollClosed(poll)) throw new BadRequestException('This poll has closed');
    const picked = [...new Set(choices)].sort((a, b) => a - b);
    if (picked.length === 0 || picked.some((i) => i < 0 || i >= poll.options.length)) {
      throw new BadRequestException('Choose one of the options');
    }
    if (!poll.multiple && picked.length > 1) throw new BadRequestException('Choose just one option');

    await this.prisma.pollVote.upsert({
      where: { pollId_userId: { pollId, userId } },
      create: { pollId, userId, choices: picked },
      update: { choices: picked },
    });
    this.announceChange(poll);
    return this.get(pollId, userId);
  }

  async close(pollId: string, userId: string): Promise<PollView> {
    const poll = await this.load(pollId, userId);
    if (poll.creatorId !== userId) throw new ForbiddenException('Only the person who started this poll can close it');
    if (pollClosed(poll)) return pollView(poll, userId);

    await this.prisma.poll.update({ where: { id: pollId }, data: { closedAt: new Date() } });
    this.announceChange(poll);
    const view = await this.get(pollId, userId);
    const top = leaders(view);
    const outcome = top.length === 0 ? 'No votes were cast' : top.length === 1 ? `${top[0]} won` : `Tie: ${top.join(', ')}`;
    await Promise.all(
      poll.votes
        .filter((v) => v.userId !== userId)
        .map((v) =>
          this.notifications.create(v.userId, 'ballot.poll', `Poll closed: ${poll.question}`, outcome, { pollId }),
        ),
    );
    return view;
  }

  async remove(pollId: string, userId: string) {
    const poll = await this.load(pollId, userId);
    if (poll.creatorId !== userId) throw new ForbiddenException('Only the person who started this poll can delete it');
    await this.prisma.poll.delete({ where: { id: pollId } });
    this.announceChange(poll);
    return { ok: true };
  }

  /** Cards on screen reload themselves; nothing about the vote travels with this. */
  private announceChange(poll: { id: string; shares: { chatId: string }[] }) {
    for (const { chatId } of poll.shares) this.gateway.emitToChat(chatId, 'poll_updated', { pollId: poll.id });
  }
}
