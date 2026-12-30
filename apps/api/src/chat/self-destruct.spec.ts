jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../supabase.util', () => ({
  signPrivate: jest.fn(async (ref: string) => `https://signed/${ref.slice(7)}`),
  removePrivate: jest.fn(async () => {}),
}));

import { removePrivate, signPrivate } from '../supabase.util';
import { assertCanSelfDestruct, ownsRef, parseRule, secretKind } from './self-destruct';
import { SelfDestructService } from './self-destruct.service';
import { messageText } from './message-text';

const message = (over: Record<string, unknown> = {}) => ({
  id: 'm1', chatId: 'c1', senderId: 'ann', actualSenderId: null,
  content: 'the gate code is 4411', mediaUrl: null as string | null,
  maxViews: null as number | null, expiresAt: null as Date | null, destroyedAt: null as Date | null,
  ...over,
});

/** Just enough of the database: one message, its chat and the view counts. */
function setup(stored: ReturnType<typeof message>, members = ['ann', 'bob']) {
  const views = new Map<string, number>();
  const prisma = {
    message: {
      findUnique: jest.fn(async () => stored),
      update: jest.fn(async ({ data }: any) => Object.assign(stored, data)),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
    chatMember: {
      findUnique: jest.fn(async ({ where }: any) => (members.includes(where.chatId_userId.userId) ? {} : null)),
      findMany: jest.fn(async ({ where }: any) => members.filter((u) => !where.userId.notIn.includes(u)).map((userId) => ({ userId }))),
    },
    messageView: {
      upsert: jest.fn(async ({ create }: any) => { if (!views.has(create.userId)) views.set(create.userId, 0); }),
      updateMany: jest.fn(async ({ where }: any) => {
        const used = views.get(where.userId)!;
        if (used >= where.count.lt) return { count: 0 };
        views.set(where.userId, used + 1);
        return { count: 1 };
      }),
      findUnique: jest.fn(async ({ where }: any) => ({ count: views.get(where.messageId_userId.userId) })),
      findMany: jest.fn(async () => [...views].map(([userId, count]) => ({ messageId: 'm1', userId, count }))),
      count: jest.fn(async ({ where }: any) => where.userId.in.filter((u: string) => (views.get(u) ?? 0) >= where.count.gte).length),
    },
  };
  return { service: new SelfDestructService(prisma as any), prisma, stored };
}

describe('disappearing message rules', () => {
  it('accepts a view limit or a time limit, and refuses nonsense', () => {
    expect(parseRule(undefined)).toEqual({});
    expect(parseRule({ views: 1 })).toEqual({ maxViews: 1 });
    expect(parseRule({ seconds: 3600 }, 0)).toEqual({ expiresAt: new Date(3_600_000) });
    for (const bad of [{ views: 0 }, { views: 101 }, { views: 1.5 }, { seconds: 5 }, { seconds: 1e9 }, {}]) {
      expect(() => parseRule(bad)).toThrow();
    }
  });

  it('keeps cards that record money or votes', () => {
    expect(() => assertCanSelfDestruct('{"__moneyCard":true}')).toThrow();
    expect(() => assertCanSelfDestruct('{"__fileCard":true,"url":"secret:a/b.pdf"}')).not.toThrow();
    expect(() => assertCanSelfDestruct('hello')).not.toThrow();
  });

  it('only lets the uploader use a private file', () => {
    expect(ownsRef('secret:ann/1.jpg', 'ann')).toBe(true);
    expect(ownsRef('secret:bob/1.jpg', 'ann')).toBe(false);
    expect(ownsRef('secret:ann/../bob/1.jpg', 'ann')).toBe(false);
    expect(secretKind('', 'secret:ann/1.m4a')).toBe('voice');
  });

  it('is never read out to the AI', () => {
    expect(messageText(message({ maxViews: 1 }))).toBe('(disappearing message)');
    expect(messageText(message({ expiresAt: new Date(Date.now() + 1000) }))).toBe('(disappearing message)');
  });
});

describe('SelfDestructService', () => {
  it('does not send a view-limited message with the history', async () => {
    const { service } = setup(message({ maxViews: 1, mediaUrl: 'secret:ann/1.jpg' }));
    const [shown] = await service.present([message({ maxViews: 1, mediaUrl: 'secret:ann/1.jpg' })], 'bob');
    expect(shown.content).toBe('');
    expect(shown.mediaUrl).toBeUndefined();
    expect(shown.secret).toEqual({ kind: 'photo', maxViews: 1, viewsUsed: 0, openedBy: 0 });
    expect(signPrivate).not.toHaveBeenCalled();
  });

  it('opens a view-once message exactly once, then wipes it', async () => {
    const { service, stored } = setup(message({ maxViews: 1, mediaUrl: 'secret:ann/1.jpg' }));
    const first = await service.view('bob', 'm1');
    expect(first).toMatchObject({ content: 'the gate code is 4411', mediaUrl: 'https://signed/ann/1.jpg', viewsLeft: 0, destroyed: true });
    expect(stored.content).toBe('');
    expect(stored.destroyedAt).toBeInstanceOf(Date);
    await expect(service.view('bob', 'm1')).rejects.toThrow('self-destructed');
  });

  it('counts views per person and keeps it until everyone has used theirs', async () => {
    const { service, stored } = setup(message({ maxViews: 2 }), ['ann', 'bob', 'cat']);
    expect((await service.view('bob', 'm1')).viewsLeft).toBe(1);
    expect((await service.view('bob', 'm1')).destroyed).toBe(false);
    await expect(service.view('bob', 'm1')).rejects.toThrow("already opened");
    await service.view('cat', 'm1');
    expect(stored.destroyedAt).toBeNull();
    expect((await service.view('cat', 'm1')).destroyed).toBe(true);
  });

  it('refuses the sender and outsiders', async () => {
    const { service } = setup(message({ maxViews: 1 }));
    await expect(service.view('ann', 'm1')).rejects.toThrow('you sent');
    await expect(service.view('eve', 'm1')).rejects.toThrow('not a member');
  });

  it('shows nothing once the time is up', async () => {
    const old = message({ expiresAt: new Date(Date.now() - 1) });
    const [shown] = await setup(old).service.present([old]);
    expect(shown).toMatchObject({ content: '', destroyed: true });
  });

  it("never signs another person's file", async () => {
    (signPrivate as jest.Mock).mockClear();
    const forged = message({ expiresAt: new Date(Date.now() + 60_000), mediaUrl: 'secret:bob/1.jpg' });
    const [shown] = await setup(forged).service.present([forged]);
    expect(shown.mediaUrl).toBeUndefined();
    expect(signPrivate).not.toHaveBeenCalled();
  });

  it('keeps a wiped file briefly, then purges it', async () => {
    const stored = message({ maxViews: 1, mediaUrl: 'secret:ann/1.jpg' });
    const { service, prisma } = setup(stored);
    await service.destroy(stored);
    expect(stored).toMatchObject({ content: '', mediaUrl: 'secret:ann/1.jpg' });
    expect(removePrivate).not.toHaveBeenCalled();
    prisma.message.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'm1', mediaUrl: 'secret:ann/1.jpg' }] as never);
    await service.sweep();
    expect(removePrivate).toHaveBeenCalledWith('secret:ann/1.jpg');
    expect(stored.mediaUrl).toBeNull();
  });
});
