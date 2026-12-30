import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { PollService, PollView } from './poll.service';
import { electionStatus, personName } from './election-view';

export type BallotKind = 'poll' | 'election' | 'stokvel' | 'live' | 'challenge';

/** One thing to vote on, wherever in Guranda it lives. */
export interface BallotItem {
  kind: BallotKind;
  /** Poll, election, funding request, live poll or challenge id. */
  id: string;
  title: string;
  context: string;
  detail?: string;
  closesAt: Date | null;
  poll?: PollView;
  options?: string[];
  amountXrp?: number;
  roomId?: string;
}

const soonestFirst = (a: BallotItem, b: BallotItem) =>
  (a.closesAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.closesAt?.getTime() ?? Number.MAX_SAFE_INTEGER);

@Injectable()
export class BallotService {
  constructor(
    private prisma: PrismaService,
    private polls: PollService,
  ) {}

  /** Everything waiting for this person's vote, and what they can look back on. */
  async inbox(userId: string) {
    const [polls, elections, stokvel, live, challenges] = await Promise.all([
      this.polls.list(userId),
      this.elections(userId),
      this.stokvelRequests(userId),
      this.livePolls(userId),
      this.challenges(userId),
    ]);

    const pollItem = (p: PollView): BallotItem => ({
      kind: 'poll',
      id: p.id,
      title: p.question,
      context: p.mine ? 'Your poll' : `Poll by ${p.creatorName}`,
      detail: `${p.totalVoters} voted`,
      closesAt: p.closesAt,
      poll: p,
    });
    const open = polls.filter((p) => !p.closed);
    const pending = [
      ...open.filter((p) => !p.myChoices).map(pollItem),
      ...elections.pending,
      ...stokvel,
      ...live,
      ...challenges,
    ].sort(soonestFirst);

    return {
      pending,
      // Voted and still running, or finished: the place to check the outcome.
      polls: polls.filter((p) => p.closed || p.myChoices || p.mine),
      elections: elections.done,
    };
  }

  private async elections(userId: string) {
    const rows = await this.prisma.election.findMany({
      where: { structure: { members: { some: { userId, status: 'ACTIVE' } } } },
      include: {
        structure: { select: { name: true } },
        positions: {
          select: {
            _count: { select: { candidates: true } },
            votes: { where: { structureMember: { userId } }, select: { id: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });

    const pending: BallotItem[] = [];
    const done: BallotItem[] = [];
    for (const e of rows) {
      const status = electionStatus(e);
      const ballots = e.positions.filter((p) => p._count.candidates > 0);
      const left = ballots.filter((p) => p.votes.length === 0).length;
      const voted = ballots.length - left;
      const item: BallotItem = {
        kind: 'election',
        id: e.id,
        title: e.title,
        context: e.structure.name,
        closesAt: e.closesAt,
        detail:
          status === 'CLOSED'
            ? 'Closed · see results'
            : left === 0
              ? 'You have voted'
              : `${left} of ${ballots.length} ballot${ballots.length === 1 ? '' : 's'} to cast`,
      };
      if (status === 'OPEN' && left > 0) pending.push(item);
      else if (status === 'CLOSED' || voted > 0) done.push(item);
    }
    return { pending, done };
  }

  private async stokvelRequests(userId: string): Promise<BallotItem[]> {
    const rows = await this.prisma.stokvelFundingRequest.findMany({
      where: {
        status: 'VOTING',
        stokvel: { members: { some: { userId, status: 'ACTIVE' } } },
        votes: { none: { member: { userId } } },
      },
      include: {
        stokvel: { select: { name: true } },
        requester: { select: { username: true, profile: { select: { displayName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rows.map((r) => ({
      kind: 'stokvel',
      id: r.id,
      title: r.title,
      context: r.stokvel.name,
      detail: `${personName(r.requester)} is asking for ${r.amountXrp} XRP`,
      amountXrp: r.amountXrp,
      closesAt: null,
    }));
  }

  private async livePolls(userId: string): Promise<BallotItem[]> {
    const rows = await this.prisma.livePoll.findMany({
      where: { status: 'OPEN', room: { isLive: true, hostId: { not: userId } }, votes: { none: { userId } } },
      include: { room: { select: { id: true, title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    return rows.map((p) => ({
      kind: 'live',
      id: p.id,
      title: p.question,
      context: `Live now · ${p.room.title}`,
      options: p.options,
      roomId: p.room.id,
      closesAt: null,
    }));
  }

  private async challenges(userId: string): Promise<BallotItem[]> {
    const unrated = { userId: { not: userId }, status: 'PUBLISHED', votes: { none: { userId } } };
    const rows = await this.prisma.challenge.findMany({
      where: { status: 'ACTIVE', endAt: { gt: new Date() }, entries: { some: unrated } },
      select: { id: true, title: true, endAt: true, _count: { select: { entries: { where: unrated } } } },
      orderBy: { endAt: 'asc' },
      take: 10,
    });
    return rows.map((c) => ({
      kind: 'challenge',
      id: c.id,
      title: c.title,
      context: 'Challenge',
      detail: `${c._count.entries} ${c._count.entries === 1 ? 'entry' : 'entries'} to rate`,
      closesAt: c.endAt,
    }));
  }
}
