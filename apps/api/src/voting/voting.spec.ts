import { electionStatus, publicElection } from './election-view';
import { TallyService } from './tally.service';
import { PollService, pollView, leaders } from './poll.service';
import { VotingService } from './voting.service';
import { pollProposal } from '../chat/poll-proposal';
import { cardNotificationText } from '../chat/card-text';
import { pollCard } from './ballot-cards';

// The chat, push and ledger libraries are ESM, which Jest does not load; no test here reaches them.
jest.mock('../finance/xrpl.service', () => ({ XrplService: class {} }));
jest.mock('../chat/chat.service', () => ({ ChatService: class {} }));
jest.mock('../chat/chat.gateway', () => ({ ChatGateway: class {} }));
jest.mock('../common/push', () => ({ sendCategorizedPush: jest.fn() }));
jest.mock('../verification/verification.service', () => ({ VerificationService: class {} }));

const NOW = new Date('2026-06-01T12:00:00Z');
const past = new Date('2026-05-01T00:00:00Z');
const future = new Date('2026-07-01T00:00:00Z');

describe('election status and secrets', () => {
  it('follows the clock as well as the stored status', () => {
    expect(electionStatus({ status: 'OPEN', opensAt: past, closesAt: null }, NOW)).toBe('OPEN');
    expect(electionStatus({ status: 'OPEN', opensAt: future, closesAt: null }, NOW)).toBe('SCHEDULED');
    expect(electionStatus({ status: 'OPEN', opensAt: past, closesAt: past }, NOW)).toBe('CLOSED');
    expect(electionStatus({ status: 'CLOSED', opensAt: past, closesAt: null }, NOW)).toBe('CLOSED');
  });

  it('never passes the ballot box key on', () => {
    const shown = publicElection({ status: 'OPEN', opensAt: past, closesAt: null, ballotBoxXrplSeed: 'secret', ballotBoxXrplAddress: 'rBox' });
    expect(JSON.stringify(shown)).not.toContain('secret');
    expect(shown).toHaveProperty('ballotBoxXrplAddress', 'rBox');
  });
});

describe('counting', () => {
  const tally = new TallyService();
  const candidates = ['a', 'b', 'c'].map((id) => ({ id, name: id, slateName: null }));
  const picks = (...ids: string[]) => ids.map((candidateId) => ({ selection: { candidateId } }));

  it('fills every seat by highest count', () => {
    const votes = [{ selection: { candidateIds: ['a', 'b'] } }, { selection: { candidateIds: ['a', 'b'] } }, { selection: { candidateIds: ['a', 'c'] } }];
    const r = tally.tally({ votingType: 'MULTI_SELECT', seats: 2, candidates }, votes);
    expect(r.winners).toEqual(['a', 'b']);
    expect(r.tied).toBeUndefined();
  });

  it('reports a draw for the last seat instead of picking one', () => {
    const r = tally.tally({ votingType: 'SINGLE_CHOICE', seats: 1, candidates }, picks('a', 'b'));
    expect(r.winners).toEqual([]);
    expect(r.tied?.sort()).toEqual(['a', 'b']);
  });

  it('declares nobody when nobody voted', () => {
    for (const votingType of ['SINGLE_CHOICE', 'RANKED_CHOICE']) {
      expect(tally.tally({ votingType, seats: 1, candidates }, []).winners).toEqual([]);
    }
  });

  it('runs ranked rounds and calls a level final a tie', () => {
    const rank = (...rankedCandidateIds: string[]) => ({ selection: { rankedCandidateIds } });
    const won = tally.tally({ votingType: 'RANKED_CHOICE', seats: 1, candidates }, [rank('a'), rank('a'), rank('b'), rank('b'), rank('c', 'a')]);
    expect(won.winners).toEqual(['a']);
    const level = tally.tally({ votingType: 'RANKED_CHOICE', seats: 1, candidates: candidates.slice(0, 2) }, [rank('a'), rank('b')]);
    expect(level.winners).toEqual([]);
    expect(level.tied?.sort()).toEqual(['a', 'b']);
  });
});

const user = (id: string) => ({ id, username: id, profile: null });
const poll = (over: any = {}) => ({
  id: 'p1',
  creatorId: 'host',
  creator: user('host'),
  question: 'Lunch?',
  options: ['Pizza', 'Sushi'],
  multiple: false,
  anonymous: false,
  friends: false,
  closesAt: null,
  closedAt: null,
  createdAt: past,
  shares: [{ chatId: 'c1' }],
  votes: [{ userId: 'ann', choices: [0], user: user('ann') }],
  ...over,
});

describe('what a poll shows', () => {
  it('hides the count until you have voted', () => {
    const view = pollView(poll(), 'bob', NOW);
    expect(view.resultsVisible).toBe(false);
    expect(view.options[0].count).toBeNull();
    expect(view.totalVoters).toBe(1);
  });

  it('names voters unless the poll is anonymous', () => {
    expect(pollView(poll(), 'ann', NOW).options[0].voters).toEqual(['ann']);
    expect(pollView(poll({ anonymous: true }), 'ann', NOW).options[0].voters).toBeUndefined();
  });

  it('opens the result when it closes', () => {
    const view = pollView(poll({ closesAt: past }), 'bob', NOW);
    expect(view.closed).toBe(true);
    expect(leaders(view)).toEqual(['Pizza']);
  });
});

describe('who can vote and change a poll', () => {
  let found: any;
  const prisma: any = {
    chatMember: { findMany: jest.fn().mockResolvedValue([]) },
    friendship: { findMany: jest.fn().mockResolvedValue([]) },
    poll: { findFirst: jest.fn(async () => found), update: jest.fn(), delete: jest.fn() },
    pollVote: { upsert: jest.fn() },
  };
  const gateway: any = { emitToChat: jest.fn(), sendAndDeliver: jest.fn() };
  const service = new PollService(prisma, {} as any, gateway, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('gives nothing to someone outside its audience', async () => {
    found = null;
    await expect(service.vote('p1', 'stranger', [0])).rejects.toThrow('isn’t open to you');
    expect(prisma.pollVote.upsert).not.toHaveBeenCalled();
  });

  it('takes one choice on a single-choice poll, only for real options', async () => {
    found = poll();
    await expect(service.vote('p1', 'bob', [0, 1])).rejects.toThrow('just one');
    await expect(service.vote('p1', 'bob', [7])).rejects.toThrow('one of the options');
    await service.vote('p1', 'bob', [1]);
    expect(prisma.pollVote.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { choices: [1] } }));
    expect(gateway.emitToChat).toHaveBeenCalledWith('c1', 'poll_updated', { pollId: 'p1' });
  });

  it('refuses votes once closed', async () => {
    found = poll({ closedAt: past });
    await expect(service.vote('p1', 'bob', [1])).rejects.toThrow('closed');
  });

  it('lets only its starter close, share or delete it', async () => {
    found = poll();
    await expect(service.close('p1', 'ann')).rejects.toThrow('Only the person who started');
    await expect(service.share('p1', 'ann', 'c2')).rejects.toThrow('Only the person who started');
    await expect(service.remove('p1', 'ann')).rejects.toThrow('Only the person who started');
    expect(gateway.sendAndDeliver).not.toHaveBeenCalled();
  });
});

describe('election integrity', () => {
  const election = { id: 'e1', structureId: 's1', status: 'OPEN', opensAt: past, closesAt: null };
  const position = { id: 'pos1', title: 'Chair', votingType: 'SINGLE_CHOICE', seats: 1, candidates: [{ id: 'a', name: 'A', slateName: null }], votes: [{ structureMemberId: 'm2', selection: { candidateId: 'a' } }] };
  let voted = 0;
  const prisma: any = {
    structureMember: {
      findUnique: jest.fn().mockResolvedValue({ id: 'm1', status: 'ACTIVE', role: 'ADMIN' }),
      count: jest.fn().mockResolvedValue(3),
    },
    election: { findUnique: jest.fn() },
    position: { findUnique: jest.fn().mockResolvedValue({ ...position, election }) },
    electionVote: { count: jest.fn(async () => voted) },
    candidate: { create: jest.fn() },
  };
  const service = new VotingService(prisma, {} as any, {} as any, new TallyService(), {} as any, {} as any, {} as any);

  it('keeps the count from someone who has not voted while voting is open', async () => {
    prisma.election.findUnique.mockResolvedValue({ ...election, positions: [position] });
    const r = await service.getElectionResults('e1', 'u1');
    expect(r.positions[0]).toMatchObject({ turnout: 1, result: null });
    expect(r.eligible).toBe(3);
  });

  it('shows it once voting has closed', async () => {
    prisma.election.findUnique.mockResolvedValue({ ...election, status: 'CLOSED', positions: [position] });
    const r = await service.getElectionResults('e1', 'u1');
    expect(r.positions[0].result?.winners).toEqual(['a']);
  });

  it('fixes a ballot once someone has voted on it', async () => {
    voted = 1;
    await expect(service.createCandidate('pos1', 'u1', { name: 'Late' })).rejects.toThrow('ballot is fixed');
    expect(prisma.candidate.create).not.toHaveBeenCalled();
  });
});

describe('poll cards', () => {
  it('drafts only a poll with two different options', () => {
    expect(pollProposal({ question: 'Where?', options: ['Home', 'home', ' '] })).toBeNull();
    expect(JSON.parse(pollProposal({ question: 'Where?', options: ['Home', 'Away'] })!)).toMatchObject({ options: ['Home', 'Away'] });
  });

  it('reads as words in a notification', () => {
    expect(cardNotificationText(pollCard({ id: 'p1', question: 'Lunch?' }))).toBe('📊 Poll: Lunch?');
    expect(cardNotificationText('see you at {8}')).toBeNull();
  });
});
