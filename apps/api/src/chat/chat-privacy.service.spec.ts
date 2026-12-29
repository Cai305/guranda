import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { ChatPrivacyService } from './chat-privacy.service';

jest.mock('../auth/jwt-secret', () => ({ JWT_SECRET: 'test-only' }));

// Just enough of Prisma for one user's PIN and chat choices.
function fakePrisma(passwordHash = '') {
  let pin: any = null;
  const rows = new Map<string, any>();
  const apply = (data: any) => {
    for (const [k, v] of Object.entries<any>(data)) pin[k] = v && typeof v === 'object' && 'increment' in v ? pin[k] + v.increment : v;
    return { ...pin };
  };
  return {
    chatPin: {
      findUnique: jest.fn(async () => pin && { ...pin }),
      create: jest.fn(async ({ data }) => (pin = { version: 1, failedAttempts: 0, blockedUntil: null, ...data })),
      update: jest.fn(async ({ data }) => apply(data)),
    },
    chatPrivacy: {
      findMany: jest.fn(async () => [...rows.values()]),
      findUnique: jest.fn(async ({ where }) => rows.get(where.userId_chatId.chatId) ?? null),
      upsert: jest.fn(async ({ create }) => rows.set(create.chatId, create)),
      deleteMany: jest.fn(async ({ where }) => rows.delete(where.chatId)),
    },
    chat: { findFirst: jest.fn(async ({ where }) => (where.id === 'mine' ? { id: 'mine' } : null)) },
    notification: { updateMany: jest.fn() },
    user: { findUnique: jest.fn(async () => ({ passwordHash })) },
    unblock: () => { pin.blockedUntil = null; },
  };
}

const setup = async (pin: string | null = '1234', passwordHash?: string) => {
  const prisma = fakePrisma(passwordHash);
  const service = new ChatPrivacyService(prisma as any);
  if (pin) await service.setPin('me', { pin });
  return { prisma, service };
};

describe('chat lock and hide', () => {
  it('will not protect a chat before there is a PIN', async () => {
    const { service } = await setup(null);
    await expect(service.protect('me', 'mine', 'LOCKED')).rejects.toThrow('Set a chat PIN first.');
  });

  it('only takes 4 to 8 digits as a PIN', async () => {
    const { service } = await setup(null);
    for (const pin of ['123', '123456789', '12a4', '']) {
      await expect(service.setPin('me', { pin })).rejects.toThrow('Use 4 to 8 digits.');
    }
  });

  it('keeps a protected chat shut without a good unlock', async () => {
    const { service } = await setup();
    await service.protect('me', 'mine', 'HIDDEN');
    await expect(service.assertUnlocked('me', 'mine')).rejects.toThrow('This chat is locked');
    await expect(service.assertUnlocked('me', 'mine', 'nonsense')).rejects.toThrow('This chat is locked');
    const { token } = await service.unlock('me', '1234');
    await expect(service.assertUnlocked('me', 'mine', token)).resolves.toBeUndefined();
    await expect(service.assertUnlocked('me', 'other-chat')).resolves.toBeUndefined();
  });

  it('refuses another chat, and another person’s unlock', async () => {
    const { service } = await setup();
    await expect(service.protect('me', 'not-mine', 'LOCKED')).rejects.toThrow('Chat not found');
    const { token } = await service.unlock('me', '1234');
    await expect(service.tokenIsValid('someone-else', token)).resolves.toBe(false);
  });

  it('issues unlocks that are not login tokens', async () => {
    const { service } = await setup();
    const { token } = await service.unlock('me', '1234');
    expect(() => new JwtService({ secret: 'test-only' }).verify(token)).toThrow();
  });

  it('ends old unlocks when the PIN changes', async () => {
    const { service } = await setup();
    const { token } = await service.unlock('me', '1234');
    await service.setPin('me', { pin: '5678', currentPin: '1234' });
    await expect(service.tokenIsValid('me', token)).resolves.toBe(false);
    await expect(service.unlock('me', '1234')).rejects.toThrow('Wrong PIN');
    await expect(service.unlock('me', '5678')).resolves.toHaveProperty('token');
  });

  it('will not change a PIN without the old one or the password', async () => {
    const { service } = await setup('1234', await bcrypt.hash('account-password', 4));
    await expect(service.setPin('me', { pin: '5678' })).rejects.toThrow('Enter your current PIN.');
    await expect(service.setPin('me', { pin: '5678', password: 'guess' })).rejects.toThrow('Wrong password');
    await expect(service.setPin('me', { pin: '5678', password: 'account-password' })).resolves.toHaveProperty('token');
  });

  it('stops guessing after five wrong PINs, even with the right one', async () => {
    const { service, prisma } = await setup();
    for (let i = 0; i < 4; i++) await expect(service.unlock('me', '0000')).rejects.toThrow('Wrong PIN');
    await expect(service.unlock('me', '0000')).rejects.toThrow('Too many attempts');
    await expect(service.unlock('me', '1234')).rejects.toThrow('Too many attempts');
    prisma.unblock();
    await expect(service.unlock('me', '1234')).resolves.toHaveProperty('token');
  });

  it('counts guesses sent at the same moment', async () => {
    const { service } = await setup();
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => service.unlock('me', '0000')));
    const wrong = results.filter((r) => r.status === 'rejected' && /Wrong PIN/.test(r.reason.message));
    expect(wrong.length).toBeLessThanOrEqual(5);
  });

  it('unprotects only with an unlock', async () => {
    const { service } = await setup();
    await service.protect('me', 'mine', 'LOCKED');
    await expect(service.unprotect('me', 'mine')).rejects.toThrow('This chat is locked');
    const { token } = await service.unlock('me', '1234');
    await service.unprotect('me', 'mine', token);
    await expect(service.modeOf('me', 'mine')).resolves.toBeNull();
  });
});
