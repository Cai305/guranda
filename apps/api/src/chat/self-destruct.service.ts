// Opening, showing and destroying disappearing messages.
import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { removePrivate, signPrivate } from '../supabase.util';
import { isGone, ownsRef, secretKind, secretRefs } from './self-destruct';

/** How long a link to a private file works once it is handed out. */
const LINK_SECONDS = 15 * 60;
/** Files outlive their message briefly, so the last viewer can finish loading them. */
const PURGE_AFTER_MS = 10 * 60 * 1000;

interface StoredMessage {
  id: string;
  chatId: string;
  senderId: string;
  actualSenderId?: string | null;
  content: string;
  mediaUrl?: string | null;
  maxViews?: number | null;
  expiresAt?: Date | null;
  destroyedAt?: Date | null;
}

@Injectable()
export class SelfDestructService {
  constructor(private readonly prisma: PrismaService) {}

  /** Swaps private-file references for links, only for files the sender uploaded. */
  private async sign(m: StoredMessage): Promise<{ content: string; mediaUrl?: string }> {
    let content = m.content;
    let mediaUrl = m.mediaUrl ?? undefined;
    for (const ref of secretRefs(content, mediaUrl)) {
      const mine = ownsRef(ref, m.senderId) || (!!m.actualSenderId && ownsRef(ref, m.actualSenderId));
      const link = mine ? await signPrivate(ref, LINK_SECONDS) : '';
      content = content.split(ref).join(link);
      mediaUrl = mediaUrl === ref ? link || undefined : mediaUrl;
    }
    return { content, mediaUrl };
  }

  /**
   * Messages as one person may see them. A view-limited message never carries
   * its content: that comes from `view`, which counts.
   */
  async present<T extends StoredMessage>(messages: T[], viewerId?: string): Promise<any[]> {
    const limited = messages.filter((m) => m.maxViews && !isGone(m)).map((m) => m.id);
    const views = limited.length
      ? await this.prisma.messageView.findMany({ where: { messageId: { in: limited }, count: { gt: 0 } } })
      : [];
    return Promise.all(
      messages.map(async (m) => {
        if (isGone(m)) return { ...m, content: '', mediaUrl: undefined, destroyed: true };
        if (m.maxViews) {
          const opened = views.filter((v) => v.messageId === m.id);
          return {
            ...m,
            content: '',
            mediaUrl: undefined,
            secret: {
              kind: secretKind(m.content, m.mediaUrl),
              maxViews: m.maxViews,
              viewsUsed: opened.find((v) => v.userId === viewerId)?.count ?? 0,
              openedBy: opened.length,
            },
          };
        }
        return m.expiresAt ? { ...m, ...(await this.sign(m)) } : m;
      }),
    );
  }

  /** Spends one view. Counted atomically, so two taps can't both get the last one. */
  async view(userId: string, messageId: string, assertOpen?: (chatId: string) => Promise<unknown>) {
    const message = await this.prisma.message.findUnique({ where: { id: messageId } });
    if (!message || message.deletedAt) throw new NotFoundException('Message not found');
    const member = await this.prisma.chatMember.findUnique({
      where: { chatId_userId: { chatId: message.chatId, userId } },
    });
    // Also refuses a partner the chat is shared with: the view isn't theirs to spend.
    if (!member) throw new ForbiddenException('You are not a member of this chat');
    // A locked chat still needs its PIN.
    await assertOpen?.(message.chatId);
    if (isGone(message)) throw new GoneException('This message has self-destructed');
    if (!message.maxViews) throw new BadRequestException('This message has no view limit');
    if (message.senderId === userId || message.actualSenderId === userId) {
      throw new ForbiddenException("You can't open a view-limited message you sent");
    }

    const key = { messageId_userId: { messageId, userId } };
    await this.prisma.messageView.upsert({ where: key, update: {}, create: { messageId, userId } });
    const spent = await this.prisma.messageView.updateMany({
      where: { messageId, userId, count: { lt: message.maxViews } },
      data: { count: { increment: 1 }, lastViewedAt: new Date() },
    });
    if (!spent.count) throw new GoneException("You've already opened this message");
    const used = (await this.prisma.messageView.findUnique({ where: key }))!.count;
    const shown = await this.sign(message);

    // Gone for good once everyone it was sent to has used their views.
    const recipients = await this.prisma.chatMember.findMany({
      where: { chatId: message.chatId, userId: { notIn: [message.senderId, message.actualSenderId ?? ''] } },
      select: { userId: true },
    });
    const finished = await this.prisma.messageView.count({
      where: {
        messageId,
        userId: { in: recipients.map((r) => r.userId) },
        count: { gte: message.maxViews },
      },
    });
    const destroyed = finished >= recipients.length;
    if (destroyed) await this.destroy(message);

    return {
      chatId: message.chatId,
      ...shown,
      kind: secretKind(message.content, message.mediaUrl),
      viewsUsed: used,
      viewsLeft: message.maxViews - used,
      destroyed,
    };
  }

  /** Wipes the words now; a private file is kept a few minutes and then purged. */
  async destroy(message: StoredMessage) {
    const [ref] = secretRefs(message.content, message.mediaUrl);
    await this.prisma.message.update({
      where: { id: message.id },
      data: { content: '', mediaUrl: ref ?? null, destroyedAt: new Date(), pinnedAt: null },
    });
  }

  /** Destroys whatever has run out of time and returns it, so screens can be told. */
  async sweep(now = new Date()) {
    const due = await this.prisma.message.findMany({
      where: { destroyedAt: null, expiresAt: { lte: now } },
      take: 500,
    });
    for (const message of due) await this.destroy(message);

    const stale = await this.prisma.message.findMany({
      where: {
        destroyedAt: { lte: new Date(now.getTime() - PURGE_AFTER_MS) },
        mediaUrl: { startsWith: 'secret:' },
      },
      select: { id: true, mediaUrl: true },
      take: 100,
    });
    for (const m of stale) {
      // Kept while another live message points at the same file.
      const shared = await this.prisma.message.count({ where: { mediaUrl: m.mediaUrl, destroyedAt: null } });
      if (!shared) await removePrivate(m.mediaUrl!);
      await this.prisma.message.update({ where: { id: m.id }, data: { mediaUrl: null } });
    }
    return due.map((m) => ({ id: m.id, chatId: m.chatId }));
  }
}
