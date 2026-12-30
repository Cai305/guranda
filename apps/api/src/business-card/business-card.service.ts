import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { CardFields, CardLink, CardTheme, PublicCard, cleanCard } from './business-card.util';

const PERSON = {
  id: true,
  username: true,
  isSuspended: true,
  profile: { select: { displayName: true, avatarUrl: true, bio: true } },
  businessCard: true,
} as const;

@Injectable()
export class BusinessCardService {
  constructor(private prisma: PrismaService) {}

  private shape(user: any): PublicCard & { isPublic: boolean; views: number; userId: string } {
    const card = user.businessCard;
    return {
      userId: user.id,
      username: user.username,
      displayName: user.profile?.displayName || user.username,
      avatarUrl: user.profile?.avatarUrl ?? null,
      bio: user.profile?.bio ?? null,
      headline: card?.headline ?? null,
      company: card?.company ?? null,
      phone: card?.phone ?? null,
      email: card?.email ?? null,
      website: card?.website ?? null,
      location: card?.location ?? null,
      links: (card?.links as CardLink[] | undefined) ?? [],
      theme: (card?.theme as CardTheme | undefined) ?? 'violet',
      isPublic: card?.isPublic ?? false,
      views: card?.views ?? 0,
    };
  }

  /** The caller's own card, whether or not they have set one up yet. */
  async mine(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: PERSON });
    if (!user) throw new NotFoundException('User not found');
    return this.shape(user);
  }

  async save(userId: string, body: unknown) {
    const fields: CardFields = cleanCard(body);
    const data = { ...fields, links: fields.links as any };
    await this.prisma.businessCard.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.mine(userId);
  }

  /** Someone's card, only while they have it switched on. */
  async publicCard(username: string, viewerId?: string): Promise<(PublicCard & { userId: string }) | null> {
    const user = await this.prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } },
      select: PERSON,
    });
    if (!user || user.isSuspended || !user.businessCard?.isPublic) return null;
    if (viewerId && viewerId !== user.id) {
      // A block in either direction hides the card inside the app.
      const blocked = await this.prisma.block.findFirst({
        where: { OR: [{ blockerId: viewerId, blockedId: user.id }, { blockerId: user.id, blockedId: viewerId }] },
        select: { id: true },
      });
      if (blocked) return null;
    }
    const { isPublic: _isPublic, views: _views, ...card } = this.shape(user);
    return card;
  }

  async countView(userId: string) {
    await this.prisma.businessCard.update({ where: { userId }, data: { views: { increment: 1 } } }).catch(() => {});
  }
}
