jest.mock('../auth/jwt-secret', () => ({ JWT_SECRET: 'test-secret' }));
jest.mock('../chat/chat.service', () => ({ ChatService: class {} }));

import { LiveAiService } from './live-ai.service';
import { LiveGateway } from './live.gateway';

const room = {
  isLive: true,
  aiChatEnabled: true,
  title: 'Quiz night',
  categoryId: 'education',
  host: { username: 'host', profile: null },
  polls: [],
  quizzes: [{ question: 'Capital of Peru?', options: ['Lima', 'Cusco'] }],
  showcaseProducts: [],
};

function setup(over: Partial<typeof room> = {}) {
  const current = { ...room, ...over };
  const prisma: any = { liveRoom: { findUnique: jest.fn().mockImplementation(async () => current) } };
  const llm: any = { runTurn: jest.fn().mockResolvedValue({ content: 'Sure.' }) };
  return { current, prisma, llm, service: new LiveAiService(prisma, llm) };
}
const ask = (s: LiveAiService, user = 'u1') => s.answer('r', user, { senderName: 'Sam', text: '@ai hi' }, []);

describe('@ai in a live', () => {
  it('has no tools, no internet and never loads the quiz answer', async () => {
    const { service, llm, prisma } = setup();
    await expect(ask(service)).resolves.toBe('Sure.');
    const turn = llm.runTurn.mock.calls[0][0];
    expect(turn.tools).toEqual([]);
    expect(turn.internetAccessGranted).toBe(false);
    expect(turn.system).toContain('Open quiz (do not answer): Capital of Peru?');
    const loaded = prisma.liveRoom.findUnique.mock.calls.find(([q]: any) => q.include)[0];
    expect(loaded.include.quizzes.select).toEqual({ question: true, options: true });
  });

  it('answers only while the host has it on', async () => {
    const { service, llm } = setup({ aiChatEnabled: false });
    await expect(ask(service)).rejects.toThrow("hasn't turned on");
    expect(llm.runTurn).not.toHaveBeenCalled();
  });

  it('drops the reply if the host switches it off while it is writing', async () => {
    const { service, llm, current } = setup();
    llm.runTurn.mockImplementation(async () => {
      current.aiChatEnabled = false;
      return { content: 'Too late.' };
    });
    await expect(ask(service)).resolves.toBeNull();
  });

  it('limits how often one person can ask', async () => {
    const { service } = setup();
    for (let i = 0; i < 5; i++) await ask(service);
    await expect(ask(service)).rejects.toThrow('a lot');
    await expect(ask(service, 'u2')).resolves.toBe('Sure.');
  });
});

describe('live chat identity', () => {
  function gateway() {
    const emit = jest.fn();
    const g = new LiveGateway({} as any, {} as any);
    g.server = { to: () => ({ emit }) } as any;
    return { g, emit };
  }
  const socket = (identity: any) => ({ data: { identity }, rooms: new Set(['r']), emit: jest.fn() }) as any;
  const me = { userId: 'real-id', displayName: 'Real Name', avatarUrl: null };

  it('takes the sender from the login, not from the message', () => {
    const { g, emit } = gateway();
    g.handleChatMessage({ roomName: 'r', text: 'hi', senderId: 'host', senderName: 'Host', ai: true } as any, socket(me));
    expect(emit).toHaveBeenCalledWith('live_chat_message', expect.objectContaining({ senderId: 'real-id', senderName: 'Real Name' }));
    expect(emit.mock.calls[0][1].ai).toBeUndefined();
  });

  it('refuses anyone who is not signed in', () => {
    const { g, emit } = gateway();
    const client = socket(null);
    g.handleChatMessage({ roomName: 'r', text: 'hi' }, client);
    g.handleReaction({ roomName: 'r', emoji: 'x' }, client);
    expect(emit).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith('live_chat_refused', expect.anything());
  });

  it('refuses a muted viewer even if they leave their id out', () => {
    const { g, emit } = gateway();
    g.setMuted('r', 'real-id', true);
    g.handleChatMessage({ roomName: 'r', text: 'hi' }, socket(me));
    expect(emit).not.toHaveBeenCalled();
  });
});
