import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma.service';
import { JWT_SECRET } from '../auth/jwt-secret';

export type ChatPrivacyMode = 'LOCKED' | 'HIDDEN';

const MAX_ATTEMPTS = 5;
const BLOCK_MS = 5 * 60 * 1000;
const UNLOCK_SECONDS = 30 * 60;

// Its own secret, so an unlock token can never pass as a login token.
const unlockTokens = new JwtService({ secret: `${JWT_SECRET}:chat-unlock` });

export const chatIsLocked = () =>
  new ForbiddenException({ message: 'This chat is locked', code: 'CHAT_LOCKED' });

/**
 * Locked and hidden chats, per person: what one member protects changes
 * nothing for the others. Both need the chat PIN to read. A locked chat moves
 * to a "Locked chats" folder and notifies without saying who or what; a hidden
 * one is not mentioned anywhere and does not notify at all.
 *
 * Enforced here rather than in the app, so a protected chat's messages are not
 * sent to a phone that has not been given the PIN.
 */
@Injectable()
export class ChatPrivacyService {
  constructor(private prisma: PrismaService) {}

  /** This user's protected chats. */
  async modes(userId: string): Promise<Map<string, ChatPrivacyMode>> {
    const rows = await this.prisma.chatPrivacy.findMany({ where: { userId } });
    return new Map(rows.map((r) => [r.chatId, r.mode as ChatPrivacyMode]));
  }

  /** How each of these users has protected one chat. */
  async modesForChat(chatId: string, userIds: string[]): Promise<Map<string, ChatPrivacyMode>> {
    const rows = await this.prisma.chatPrivacy.findMany({ where: { chatId, userId: { in: userIds } } });
    return new Map(rows.map((r) => [r.userId, r.mode as ChatPrivacyMode]));
  }

  async modeOf(userId: string, chatId: string): Promise<ChatPrivacyMode | null> {
    const row = await this.prisma.chatPrivacy.findUnique({ where: { userId_chatId: { userId, chatId } } });
    return (row?.mode as ChatPrivacyMode) ?? null;
  }

  /** Throws CHAT_LOCKED unless the chat is unprotected or the unlock token is good. */
  async assertUnlocked(userId: string, chatId: string, token?: string) {
    if (!(await this.modeOf(userId, chatId))) return;
    if (!(await this.tokenIsValid(userId, token))) throw chatIsLocked();
  }

  async tokenIsValid(userId: string, token?: string): Promise<boolean> {
    if (!token) return false;
    let payload: { sub?: string; v?: number };
    try {
      payload = unlockTokens.verify(token);
    } catch {
      return false;
    }
    if (payload.sub !== userId) return false;
    // Changing the PIN ends every unlock made with the old one.
    const pin = await this.prisma.chatPin.findUnique({ where: { userId } });
    return !!pin && pin.version === payload.v;
  }

  /** What the app may know before the PIN: protected ids (to drop its own copies) and the locked folder. */
  async summary(userId: string) {
    const [pin, rows] = await Promise.all([
      this.prisma.chatPin.findUnique({ where: { userId } }),
      this.prisma.chatPrivacy.findMany({ where: { userId } }),
    ]);
    const locked = rows.filter((r) => r.mode === 'LOCKED').map((r) => r.chatId);
    const memberships = locked.length
      ? await this.prisma.chatMember.findMany({
          where: { userId, chatId: { in: locked } },
          select: { chatId: true, lastReadAt: true },
        })
      : [];
    const unread = await Promise.all(
      memberships.map((m) =>
        this.prisma.message.count({ where: { chatId: m.chatId, senderId: { not: userId }, createdAt: { gt: m.lastReadAt } } }),
      ),
    );
    return {
      hasPin: !!pin,
      lockedCount: locked.length,
      lockedUnread: unread.filter((n) => n > 0).length,
      protectedIds: rows.map((r) => r.chatId),
    };
  }

  async unlock(userId: string, pin: string) {
    const version = await this.checkPin(userId, pin);
    return this.issue(userId, version);
  }

  /** First PIN, a change (needs the old PIN) or a reset (needs the account password). */
  async setPin(userId: string, input: { pin: string; currentPin?: string; password?: string }) {
    if (!/^\d{4,8}$/.test(input.pin ?? '')) throw new BadRequestException('Use 4 to 8 digits.');
    const existing = await this.prisma.chatPin.findUnique({ where: { userId } });
    const pinHash = await bcrypt.hash(input.pin, 10);

    if (!existing) {
      const created = await this.prisma.chatPin.create({ data: { userId, pinHash } });
      return this.issue(userId, created.version);
    }

    if (input.currentPin) await this.checkPin(userId, input.currentPin);
    else if (input.password) await this.checkPassword(userId, input.password);
    else throw new BadRequestException('Enter your current PIN.');

    const updated = await this.prisma.chatPin.update({
      where: { userId },
      data: { pinHash, version: { increment: 1 }, failedAttempts: 0, blockedUntil: null },
    });
    return this.issue(userId, updated.version);
  }

  async protect(userId: string, chatId: string, mode: ChatPrivacyMode) {
    if (mode !== 'LOCKED' && mode !== 'HIDDEN') throw new BadRequestException('Choose lock or hide.');
    if (!(await this.prisma.chatPin.findUnique({ where: { userId } }))) {
      throw new BadRequestException('Set a chat PIN first.');
    }
    const chat = await this.prisma.chat.findFirst({
      where: {
        id: chatId,
        type: { in: ['DIRECT', 'GROUP'] },
        OR: [{ members: { some: { userId } } }, { shares: { some: { delegateId: userId } } }],
      },
      select: { id: true },
    });
    if (!chat) throw new NotFoundException('Chat not found');

    await this.prisma.chatPrivacy.upsert({
      where: { userId_chatId: { userId, chatId } },
      create: { userId, chatId, mode },
      update: { mode },
    });
    await this.redactNotifications(userId, chatId);
    return { chatId, mode };
  }

  async unprotect(userId: string, chatId: string, token?: string) {
    if (!(await this.tokenIsValid(userId, token))) throw chatIsLocked();
    await this.prisma.chatPrivacy.deleteMany({ where: { userId, chatId } });
    return { chatId, mode: null };
  }

  // Notifications already in the list still quote the chat.
  private async redactNotifications(userId: string, chatId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, type: 'chat.message', data: { path: ['chatId'], equals: chatId } },
      data: { title: 'Locked chat', body: 'New message', data: {} },
    });
  }

  private issue(userId: string, version: number) {
    return {
      token: unlockTokens.sign({ sub: userId, v: version }, { expiresIn: UNLOCK_SECONDS }),
      expiresAt: new Date(Date.now() + UNLOCK_SECONDS * 1000).toISOString(),
    };
  }

  /** Returns the PIN's version. The attempt is counted before comparing, so parallel guesses count too. */
  private async checkPin(userId: string, pin: string): Promise<number> {
    const row = await this.countAttempt(userId);
    if (!(await bcrypt.compare(String(pin ?? ''), row.pinHash))) await this.refuse(userId, row, 'Wrong PIN');
    await this.clearAttempts(userId);
    return row.version;
  }

  private async checkPassword(userId: string, password: string) {
    const row = await this.countAttempt(userId);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      await this.refuse(userId, row, 'Wrong password');
    }
    await this.clearAttempts(userId);
  }

  private async countAttempt(userId: string) {
    const current = await this.prisma.chatPin.findUnique({ where: { userId } });
    if (!current) throw new BadRequestException('Set a chat PIN first.');
    if (current.blockedUntil && current.blockedUntil > new Date()) throw this.blocked();
    const row = await this.prisma.chatPin.update({
      where: { userId },
      data: { failedAttempts: { increment: 1 } },
    });
    if (row.failedAttempts > MAX_ATTEMPTS) await this.block(userId);
    return row;
  }

  private async refuse(userId: string, row: { failedAttempts: number }, message: string): Promise<never> {
    if (row.failedAttempts >= MAX_ATTEMPTS) await this.block(userId);
    throw new ForbiddenException(message);
  }

  private async block(userId: string): Promise<never> {
    await this.prisma.chatPin.update({
      where: { userId },
      data: { failedAttempts: 0, blockedUntil: new Date(Date.now() + BLOCK_MS) },
    });
    throw this.blocked();
  }

  private blocked() {
    return new HttpException('Too many attempts. Try again in 5 minutes.', HttpStatus.TOO_MANY_REQUESTS);
  }

  private clearAttempts(userId: string) {
    return this.prisma.chatPin.update({ where: { userId }, data: { failedAttempts: 0, blockedUntil: null } });
  }
}
