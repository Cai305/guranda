import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { XrplService } from '../finance/xrpl.service';
import { VerificationService } from '../verification/verification.service';
import { TallyService } from './tally.service';
import { PollService } from './poll.service';
import { ChatGateway } from '../chat/chat.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { sendCategorizedPush } from '../common/push';
import { electionCard } from './ballot-cards';
import { electionStatus, publicElection } from './election-view';

const MEMBER_SELECT = {
  include: { user: { select: { id: true, username: true, profile: true } } },
};

@Injectable()
export class VotingService {
  constructor(
    private prisma: PrismaService,
    private xrpl: XrplService,
    private verification: VerificationService,
    private tallyService: TallyService,
    private polls: PollService,
    private gateway: ChatGateway,
    private notifications: NotificationsService,
  ) {}

  private async requireMembership(structureId: string, userId: string) {
    const member = await this.prisma.structureMember.findUnique({
      where: { structureId_userId: { structureId, userId } },
    });
    if (!member || member.status !== 'ACTIVE')
      throw new ForbiddenException('You are not on this structure\'s roll');
    return member;
  }

  private async requireAdmin(structureId: string, userId: string) {
    const member = await this.requireMembership(structureId, userId);
    if (member.role !== 'ADMIN')
      throw new ForbiddenException('Only a structure admin can do this');
    return member;
  }

  private async personalWallet(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet?.xrplAddress || !wallet.encryptedSeed) {
      throw new BadRequestException('Your Guranda wallet has no XRPL identity yet');
    }
    return wallet;
  }

  // ── Structures & roll ────────────────────────────────────────────────────

  async createStructure(userId: string, dto: { name: string; type: string }) {
    const structure = await this.prisma.structure.create({
      data: { name: dto.name.trim(), type: dto.type, creatorId: userId },
    });
    await this.prisma.structureMember.create({
      data: { structureId: structure.id, userId, role: 'ADMIN' },
    });
    return structure;
  }

  async myStructures(userId: string) {
    const memberships = await this.prisma.structureMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: {
        structure: {
          include: {
            elections: { orderBy: { createdAt: 'desc' } },
            _count: { select: { members: true } },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });
    return memberships.map((m) => ({
      ...m.structure,
      elections: m.structure.elections.map(publicElection),
      myRole: m.role,
      myVotingWeight: m.votingWeight,
    }));
  }

  async getStructure(structureId: string, userId: string) {
    const member = await this.requireMembership(structureId, userId);
    const structure = await this.prisma.structure.findUnique({
      where: { id: structureId },
      include: {
        members: { ...MEMBER_SELECT, where: { status: 'ACTIVE' }, orderBy: { joinedAt: 'asc' } },
        elections: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!structure) throw new NotFoundException('Structure not found');
    return { ...structure, elections: structure.elections.map(publicElection), myRole: member.role };
  }

  async addMember(structureId: string, actorId: string, dto: { username: string; votingWeight?: number }) {
    await this.requireAdmin(structureId, actorId);
    const user = await this.prisma.user.findUnique({ where: { username: dto.username } });
    if (!user) throw new NotFoundException(`No user "${dto.username}"`);

    const existing = await this.prisma.structureMember.findUnique({
      where: { structureId_userId: { structureId, userId: user.id } },
    });
    if (existing) throw new BadRequestException('Already on the roll');

    const added = await this.prisma.structureMember.create({
      data: { structureId, userId: user.id, votingWeight: dto.votingWeight || 1 },
      ...MEMBER_SELECT,
    });
    const structure = await this.prisma.structure.findUnique({ where: { id: structureId } });
    await this.notifications.create(
      user.id,
      'ballot.roll',
      'You’re on a voter roll',
      `You can now vote in ${structure?.name ?? 'a group'} elections.`,
      { structureId },
    );
    return added;
  }

  // ── Elections / positions / candidates (admin authoring) ────────────────

  async createElection(structureId: string, actorId: string, dto: { title: string; opensAt?: string; closesAt?: string }) {
    await this.requireAdmin(structureId, actorId);
    const opens = dto.opensAt ? new Date(dto.opensAt) : new Date();
    if (dto.closesAt && new Date(dto.closesAt) <= new Date(Math.max(opens.getTime(), Date.now()))) {
      throw new BadRequestException('Voting has to close after it opens, and in the future');
    }
    const { address, encodedSeed } = await this.xrpl.createFundedWallet();
    const election = await this.prisma.election.create({
      data: {
        structureId,
        title: dto.title.trim(),
        opensAt: dto.opensAt ? new Date(dto.opensAt) : undefined,
        closesAt: dto.closesAt ? new Date(dto.closesAt) : undefined,
        ballotBoxXrplAddress: address,
        ballotBoxXrplSeed: encodedSeed,
      },
    });
    return publicElection(election);
  }

  private async electionAdminGuard(electionId: string, actorId: string) {
    const election = await this.prisma.election.findUnique({ where: { id: electionId } });
    if (!election) throw new NotFoundException('Election not found');
    await this.requireAdmin(election.structureId, actorId);
    return election;
  }

  async createPosition(electionId: string, actorId: string, dto: { title: string; votingType: string; seats?: number }) {
    const election = await this.electionAdminGuard(electionId, actorId);
    if (electionStatus(election) === 'CLOSED') throw new BadRequestException('Voting has closed');
    return this.prisma.position.create({
      data: {
        electionId,
        title: dto.title.trim(),
        votingType: dto.votingType,
        seats: dto.seats || 1,
      },
    });
  }

  async createCandidate(positionId: string, actorId: string, dto: { name: string; slateName?: string; colorHex?: string }) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
      include: { election: true },
    });
    if (!position) throw new NotFoundException('Position not found');
    await this.requireAdmin(position.election.structureId, actorId);
    if (electionStatus(position.election) === 'CLOSED') throw new BadRequestException('Voting has closed');
    // Adding a name after votes are in would leave those voters without that choice.
    if (await this.prisma.electionVote.count({ where: { positionId } })) {
      throw new BadRequestException('Voting has started on this position, so its ballot is fixed');
    }
    return this.prisma.candidate.create({
      data: {
        positionId,
        name: dto.name.trim(),
        slateName: dto.slateName || null,
        colorHex: dto.colorHex || null,
      },
    });
  }

  // ── Voter journey ─────────────────────────────────────────────────────────

  async getElection(electionId: string, userId: string) {
    const election = await this.prisma.election.findUnique({
      where: { id: electionId },
      include: {
        structure: true,
        positions: { include: { candidates: true }, orderBy: { title: 'asc' } },
      },
    });
    if (!election) throw new NotFoundException('Election not found');
    const member = await this.requireMembership(election.structureId, userId);

    const checkIn = await this.prisma.electionCheckIn.findUnique({
      where: { electionId_structureMemberId: { electionId, structureMemberId: member.id } },
    });

    const myVotes = await this.prisma.electionVote.findMany({
      where: { structureMemberId: member.id, position: { electionId } },
      select: { positionId: true, xrplTxHash: true },
    });
    const votedPositionIds = new Set(myVotes.map((v) => v.positionId));

    return {
      ...publicElection(election),
      myRole: member.role,
      myVotingWeight: member.votingWeight,
      myCheckedIn: !!checkIn,
      positions: election.positions.map((p) => ({
        ...p,
        myVoted: votedPositionIds.has(p.id),
      })),
    };
  }

  async checkIn(electionId: string, userId: string, method: 'FINGERPRINT' | 'FACE_ID') {
    await this.verification.assertVerified(userId, 'Voting');
    const election = await this.prisma.election.findUnique({ where: { id: electionId } });
    if (!election) throw new NotFoundException('Election not found');
    const member = await this.requireMembership(election.structureId, userId);
    if (electionStatus(election) !== 'OPEN') throw new BadRequestException('This election is not open for voting');

    const existing = await this.prisma.electionCheckIn.findUnique({
      where: { electionId_structureMemberId: { electionId, structureMemberId: member.id } },
    });
    if (existing) return existing;

    return this.prisma.electionCheckIn.create({
      data: { electionId, structureMemberId: member.id, method },
    });
  }

  async castVote(positionId: string, userId: string, selection: Record<string, any>) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
      include: { election: true, candidates: true },
    });
    if (!position) throw new NotFoundException('Position not found');
    if (electionStatus(position.election) !== 'OPEN')
      throw new BadRequestException('This election is not open for voting');

    const member = await this.requireMembership(position.election.structureId, userId);

    const checkIn = await this.prisma.electionCheckIn.findUnique({
      where: {
        electionId_structureMemberId: { electionId: position.electionId, structureMemberId: member.id },
      },
    });
    if (!checkIn)
      throw new ForbiddenException('Complete biometric check-in before voting');

    const existingVote = await this.prisma.electionVote.findUnique({
      where: { positionId_structureMemberId: { positionId, structureMemberId: member.id } },
    });
    if (existingVote)
      throw new BadRequestException('You have already voted for this position');

    this.validateSelection(position, member.votingWeight, selection);

    const wallet = await this.personalWallet(userId);
    await this.xrpl.ensureFunded(wallet.encryptedSeed!);
    if (!position.election.ballotBoxXrplAddress)
      throw new BadRequestException('Election ballot box is not set up');

    const receipt = await this.xrpl.sendMemoPayment(
      wallet.encryptedSeed!,
      position.election.ballotBoxXrplAddress,
      { positionId, structureId: position.election.structureId },
    );

    return this.prisma.electionVote.create({
      data: {
        positionId,
        structureMemberId: member.id,
        selection,
        xrplTxHash: receipt.hash,
        xrplLedgerIndex: receipt.ledgerIndex,
      },
    });
  }

  private validateSelection(
    position: { votingType: string; seats: number; candidates: { id: string }[] },
    votingWeight: number,
    selection: Record<string, any>,
  ) {
    const validIds = new Set(position.candidates.map((c) => c.id));

    switch (position.votingType) {
      case 'SINGLE_CHOICE': {
        if (!selection.candidateId || !validIds.has(selection.candidateId))
          throw new BadRequestException('Choose one valid candidate');
        return;
      }
      case 'MULTI_SELECT': {
        const ids: string[] = selection.candidateIds;
        if (!Array.isArray(ids) || ids.length === 0)
          throw new BadRequestException('Choose at least one candidate');
        if (new Set(ids).size !== ids.length)
          throw new BadRequestException('Duplicate candidate in selection');
        if (ids.length > position.seats)
          throw new BadRequestException(`You may select at most ${position.seats} candidates`);
        if (!ids.every((id) => validIds.has(id)))
          throw new BadRequestException('Selection contains an unknown candidate');
        return;
      }
      case 'RANKED_CHOICE': {
        const ids: string[] = selection.rankedCandidateIds;
        if (!Array.isArray(ids) || ids.length === 0)
          throw new BadRequestException('Rank at least one candidate');
        if (new Set(ids).size !== ids.length)
          throw new BadRequestException('Duplicate candidate in ranking');
        if (!ids.every((id) => validIds.has(id)))
          throw new BadRequestException('Ranking contains an unknown candidate');
        return;
      }
      case 'WEIGHTED': {
        const allocations: Record<string, number> = selection.allocations;
        if (!allocations || typeof allocations !== 'object' || Array.isArray(allocations))
          throw new BadRequestException('Provide an allocation per candidate');
        const entries = Object.entries(allocations);
        if (entries.length === 0)
          throw new BadRequestException('Allocate at least some voting power');
        let total = 0;
        for (const [candidateId, amount] of entries) {
          if (!validIds.has(candidateId))
            throw new BadRequestException('Allocation contains an unknown candidate');
          if (typeof amount !== 'number' || amount < 0)
            throw new BadRequestException('Allocations must be non-negative numbers');
          total += amount;
        }
        if (total > votingWeight)
          throw new BadRequestException(`Allocated ${total} exceeds your voting power of ${votingWeight}`);
        return;
      }
      default:
        throw new BadRequestException('Unknown voting type');
    }
  }

  // ── Results ──────────────────────────────────────────────────────────────

  /**
   * Turnout is open to anyone on the roll. The count for a position is shown once
   * they have voted on it, or voting has closed, so it can't sway their vote.
   */
  async getElectionResults(electionId: string, userId: string) {
    const election = await this.prisma.election.findUnique({
      where: { id: electionId },
      include: { positions: { include: { candidates: true, votes: true }, orderBy: { title: 'asc' } } },
    });
    if (!election) throw new NotFoundException('Election not found');
    const member = await this.requireMembership(election.structureId, userId);
    const eligible = await this.prisma.structureMember.count({
      where: { structureId: election.structureId, status: 'ACTIVE' },
    });
    const closed = electionStatus(election) === 'CLOSED';

    return {
      closed,
      eligible,
      positions: election.positions.map((p) => {
        const visible = closed || p.votes.some((v) => v.structureMemberId === member.id);
        return {
          positionId: p.id,
          title: p.title,
          turnout: p.votes.length,
          result: visible ? this.tallyService.tally(p, p.votes) : null,
        };
      }),
    };
  }

  // ── Running an election ──────────────────────────────────────────────────

  private async members(structureId: string, except: string) {
    return this.prisma.structureMember.findMany({
      where: { structureId, status: 'ACTIVE', userId: { not: except } },
      select: { userId: true, user: { select: { expoPushToken: true } } },
    });
  }

  private async tellRoll(
    election: { id: string; structureId: string },
    except: string,
    type: string,
    title: string,
    body: string,
  ) {
    const members = await this.members(election.structureId, except);
    const data = { electionId: election.id };
    await Promise.all(
      members.map(async (m) => {
        await this.notifications.create(m.userId, type, title, body, data);
        await sendCategorizedPush(this.prisma, m.userId, 'reminders', m.user.expoPushToken, title, body, {
          type,
          ...data,
        });
      }),
    );
    return members.length;
  }

  /** Tells everyone on the roll that voting is open. */
  async announce(electionId: string, actorId: string) {
    const election = await this.electionAdminGuard(electionId, actorId);
    if (electionStatus(election) !== 'OPEN') throw new BadRequestException('This election is not open for voting');
    const ready = await this.prisma.candidate.count({ where: { position: { electionId } } });
    if (!ready) throw new BadRequestException('Add a position with candidates first');
    const recent = await this.prisma.notification.findFirst({
      where: {
        type: 'ballot.election_open',
        data: { path: ['electionId'], equals: electionId },
        createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
      },
    });
    if (recent) throw new BadRequestException('Members were already told in the last hour');
    const structure = await this.prisma.structure.findUnique({ where: { id: election.structureId } });
    const told = await this.tellRoll(
      election,
      actorId,
      'ballot.election_open',
      'Voting is open',
      `${election.title} · ${structure?.name ?? ''}`,
    );
    return { told };
  }

  async closeElection(electionId: string, actorId: string) {
    const election = await this.electionAdminGuard(electionId, actorId);
    if (electionStatus(election) === 'CLOSED') return publicElection(election);
    const closed = await this.prisma.election.update({
      where: { id: electionId },
      data: { status: 'CLOSED', closesAt: new Date() },
    });
    await this.tellRoll(closed, actorId, 'ballot.election_closed', 'Results are in', closed.title);
    return publicElection(closed);
  }

  async shareElection(electionId: string, actorId: string, chatId: string) {
    const election = await this.electionAdminGuard(electionId, actorId);
    await this.polls.assertChat(chatId, actorId);
    const structure = await this.prisma.structure.findUnique({ where: { id: election.structureId } });
    await this.gateway.sendAndDeliver(actorId, chatId, electionCard(election, structure?.name ?? ''));
    return { ok: true };
  }
}
