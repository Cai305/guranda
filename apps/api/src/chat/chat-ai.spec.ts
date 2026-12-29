import { ChatSocketGuard } from './chat-socket.guard';
import { ChatAiService } from './chat-ai.service';
import { messageText } from './message-text';

// The guard reaches the token checker, which refuses to load without a real secret.
jest.mock('../auth/jwt-secret', () => ({ JWT_SECRET: 'test-only' }));
// The real chat service pulls in the wallet libraries, which Jest cannot load.
jest.mock('./chat.service', () => ({ ChatService: class {} }));

const contextFor = (identity: any, data: any) =>
  ({
    switchToWs: () => ({ getClient: () => ({ data: { identity } }), getData: () => data }),
  }) as any;

describe('ChatSocketGuard', () => {
  const me = { userId: 'me', displayName: 'Me', avatarUrl: null };

  it('replaces whoever the client claims to be with the signed-in user', () => {
    const data = { userId: 'victim', senderId: 'victim', callerId: 'victim', callerName: 'Victim', content: 'hi' };
    new ChatSocketGuard().canActivate(contextFor(me, data));
    expect(data).toEqual({ userId: 'me', senderId: 'me', callerId: 'me', callerName: 'Me', content: 'hi' });
  });

  it('fills in an id the client left out', () => {
    const data: any = { messageId: 'm1' };
    new ChatSocketGuard().canActivate(contextFor(me, data));
    expect(data.userId).toBe('me');
  });

  it('rejects a socket with no verified identity', () => {
    expect(() => new ChatSocketGuard().canActivate(contextFor(undefined, {}))).toThrow();
  });
});

describe('@ai in a chat', () => {
  const setup = () => {
    const prisma: any = {
      chat: { findUnique: jest.fn().mockResolvedValue({ type: 'GROUP' }) },
      aiAgent: { findUnique: jest.fn().mockResolvedValue(null) },
      message: { create: jest.fn(async ({ data }) => ({ id: 'r1', ...data })) },
    };
    const chat: any = { getTranscript: jest.fn().mockResolvedValue([{ sender: 'Sam', text: '@ai hi' }]) };
    const llm: any = { runTurn: jest.fn().mockResolvedValue({ content: 'Hello!', toolCalls: [] }) };
    return { service: new ChatAiService(prisma, chat, llm), llm, prisma };
  };

  it('notices a mention, not an email address or a longer word', () => {
    const { service } = setup();
    expect(service.mentionsAi('@ai what time?')).toBe(true);
    expect(service.mentionsAi('ask @Guranda please')).toBe(true);
    expect(service.mentionsAi('mail me@ai.com')).toBe(false);
    expect(service.mentionsAi('@aisha are you in?')).toBe(false);
  });

  it('answers with no tools and marks the reply as AI', async () => {
    const { service, llm, prisma } = setup();
    await service.reply('u1', 'c1', 'q1');
    expect(llm.runTurn.mock.calls[0][0].tools).toEqual([]);
    expect(prisma.message.create.mock.calls[0][0].data).toMatchObject({ content: 'Hello!', isAiGenerated: true, replyToId: 'q1' });
  });

  it('stops after ten questions from one person', async () => {
    const { service } = setup();
    for (let i = 0; i < 10; i++) await service.reply('u1', 'c1', 'q');
    await expect(service.reply('u1', 'c1', 'q')).rejects.toThrow('a lot of questions');
  });
});

describe('messageText', () => {
  it('turns cards, stickers and files into words', () => {
    expect(messageText({ content: '{"__moneyCard":true,"amount":5}' })).toBe('(money card)');
    expect(messageText({ content: '', mediaUrl: 'x.jpg' })).toBe('(attachment)');
    expect(messageText({ content: 'see  you\nat 5' })).toBe('see you at 5');
  });
});
