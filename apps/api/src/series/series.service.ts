import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

type ItemRef = { type: 'VIDEO' | 'POST'; id: string };

const MODES = ['SERIAL', 'COLLECTION'] as const;
const MAX_SERIES_PER_USER = 50;
const MAX_ITEMS_PER_SERIES = 200;
// A COLLECTION with autoTag pulls this many of the owner's newest tagged
// videos on top of anything added by hand.
const AUTO_TAG_LIMIT = 60;

const CREATOR_SELECT = {
  id: true,
  username: true,
  profile: { select: { displayName: true, avatarUrl: true } },
} as const;

const VIDEO_SELECT = {
  id: true,
  title: true,
  thumbnailUrl: true,
  duration: true,
  views: true,
  createdAt: true,
  category: true,
  tags: true,
  videoType: true,
  creator: { select: CREATOR_SELECT },
  _count: { select: { likes: true, comments: true } },
} as const;

const POST_SELECT = {
  id: true,
  content: true,
  createdAt: true,
  author: { select: CREATOR_SELECT },
  media: { orderBy: { position: 'asc' as const }, take: 1, select: { url: true, type: true, thumbnailUrl: true } },
  _count: { select: { likes: true, comments: true } },
} as const;

function clean(v: unknown, max: number) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function cleanTag(v: unknown) {
  const t = clean(v, 30).replace(/^#/, '').toLowerCase();
  return t.length ? t : null;
}

@Injectable()
export class SeriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ── helpers ───────────────────────────────────────────────────────────────

  private async ownOrThrow(userId: string, seriesId: string) {
    const s = await this.prisma.series.findUnique({ where: { id: seriesId } });
    if (!s) throw new NotFoundException('Series not found');
    if (s.ownerId !== userId) throw new ForbiddenException('Only the owner can change this series');
    return s;
  }

  private parseRefs(raw: unknown): ItemRef[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: ItemRef[] = [];
    for (const r of raw) {
      const type = r?.type === 'POST' ? 'POST' : r?.type === 'VIDEO' ? 'VIDEO' : null;
      const id = typeof r?.id === 'string' ? r.id : '';
      if (!type || !id || seen.has(`${type}:${id}`)) continue;
      seen.add(`${type}:${id}`);
      out.push({ type, id });
    }
    return out;
  }

  // Only your own content can go into your series.
  private async assertOwnContent(userId: string, refs: ItemRef[]) {
    const videoIds = refs.filter((r) => r.type === 'VIDEO').map((r) => r.id);
    const postIds = refs.filter((r) => r.type === 'POST').map((r) => r.id);
    const [vids, posts] = await Promise.all([
      videoIds.length ? this.prisma.video.findMany({ where: { id: { in: videoIds }, creatorId: userId }, select: { id: true } }) : [],
      postIds.length ? this.prisma.post.findMany({ where: { id: { in: postIds }, authorId: userId }, select: { id: true } }) : [],
    ]);
    if (vids.length !== videoIds.length || posts.length !== postIds.length) {
      throw new BadRequestException('You can only add your own videos and posts');
    }
  }

  // The ordered list a series is really made of: hand-picked items in their
  // order, plus (COLLECTION with autoTag) the owner's newest tagged videos.
  private async resolveRefs(series: { id: string; ownerId: string; mode: string; autoTag: string | null }) {
    const rows = await this.prisma.series.findUnique({
      where: { id: series.id },
      select: { items: { orderBy: [{ position: 'asc' }, { addedAt: 'asc' }], select: { id: true, videoId: true, postId: true } } },
    });
    const refs: (ItemRef & { itemId: string | null })[] = (rows?.items ?? []).map((i) => ({
      itemId: i.id,
      type: i.videoId ? ('VIDEO' as const) : ('POST' as const),
      id: (i.videoId ?? i.postId) as string,
    }));
    if (series.mode === 'COLLECTION' && series.autoTag) {
      const have = new Set(refs.filter((r) => r.type === 'VIDEO').map((r) => r.id));
      const tagged = await this.prisma.video.findMany({
        where: { creatorId: series.ownerId, tags: { has: series.autoTag }, id: { notIn: [...have] } },
        orderBy: { createdAt: 'desc' },
        take: AUTO_TAG_LIMIT,
        select: { id: true },
      });
      for (const v of tagged) refs.push({ itemId: null, type: 'VIDEO', id: v.id });
    }
    return refs;
  }

  private async hydrate(refs: (ItemRef & { itemId: string | null })[]) {
    const videoIds = refs.filter((r) => r.type === 'VIDEO').map((r) => r.id);
    const postIds = refs.filter((r) => r.type === 'POST').map((r) => r.id);
    const [videos, posts] = await Promise.all([
      videoIds.length ? this.prisma.video.findMany({ where: { id: { in: videoIds } }, select: VIDEO_SELECT }) : [],
      postIds.length ? this.prisma.post.findMany({ where: { id: { in: postIds } }, select: POST_SELECT }) : [],
    ]);
    const vMap = new Map<string, any>((videos as any[]).map((v) => [v.id, v]));
    const pMap = new Map<string, any>((posts as any[]).map((p) => [p.id, p]));
    const out: any[] = [];
    refs.forEach((r) => {
      const data = r.type === 'VIDEO' ? vMap.get(r.id) : pMap.get(r.id);
      if (!data) return;
      out.push({
        itemId: r.itemId,
        auto: r.itemId === null,
        number: out.length + 1,
        type: r.type,
        ...(r.type === 'VIDEO' ? { video: data } : { post: data }),
      });
    });
    return out;
  }

  // Own cover if set, else the first part that has a picture.
  private coverOf(s: { coverUrl: string | null }, items: any[] = []) {
    if (s.coverUrl) return s.coverUrl;
    for (const it of items) {
      const pic = it?.video?.thumbnailUrl ?? it?.post?.media?.[0]?.thumbnailUrl ?? (it?.post?.media?.[0]?.type === 'IMAGE' ? it.post.media[0].url : null);
      if (pic) return pic;
    }
    return null;
  }

  private async card(viewerId: string | null, s: any) {
    const refs = await this.resolveRefs(s);
    const lead = refs.length ? await this.hydrate(refs.slice(0, 6)) : [];
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      mode: s.mode,
      autoTag: s.autoTag,
      isPublic: s.isPublic,
      cover: this.coverOf(s, lead),
      count: refs.length,
      owner: s.owner,
      updatedAt: s.updatedAt,
      followers: s._count?.follows ?? 0,
      mine: viewerId === s.ownerId,
    };
  }

  // ── create / edit ─────────────────────────────────────────────────────────

  async create(userId: string, body: any) {
    const title = clean(body?.title, 80);
    if (title.length < 2) throw new BadRequestException('Give your series a name (at least 2 letters)');
    const mode = MODES.includes(body?.mode) ? body.mode : 'SERIAL';
    const autoTag = mode === 'COLLECTION' ? cleanTag(body?.autoTag) : null;
    const owned = await this.prisma.series.count({ where: { ownerId: userId } });
    if (owned >= MAX_SERIES_PER_USER) throw new BadRequestException(`You can have up to ${MAX_SERIES_PER_USER} series`);
    const refs = this.parseRefs(body?.items).slice(0, MAX_ITEMS_PER_SERIES);
    await this.assertOwnContent(userId, refs);

    const series = await this.prisma.series.create({
      data: {
        ownerId: userId,
        title,
        description: clean(body?.description, 300),
        coverUrl: clean(body?.coverUrl, 500) || null,
        mode,
        autoTag,
        isPublic: body?.isPublic !== false,
        items: {
          create: refs.map((r, i) => ({
            position: i,
            ...(r.type === 'VIDEO' ? { videoId: r.id } : { postId: r.id }),
          })),
        },
      },
    });
    return this.get(userId, series.id);
  }

  async update(userId: string, seriesId: string, body: any) {
    const cur = await this.ownOrThrow(userId, seriesId);
    const data: any = {};
    if (body?.title !== undefined) {
      const t = clean(body.title, 80);
      if (t.length < 2) throw new BadRequestException('Give your series a name (at least 2 letters)');
      data.title = t;
    }
    if (body?.description !== undefined) data.description = clean(body.description, 300);
    if (body?.coverUrl !== undefined) data.coverUrl = clean(body.coverUrl, 500) || null;
    if (body?.isPublic !== undefined) data.isPublic = !!body.isPublic;
    const mode = MODES.includes(body?.mode) ? body.mode : cur.mode;
    if (body?.mode !== undefined) data.mode = mode;
    if (mode !== 'COLLECTION') data.autoTag = null;
    else if (body?.autoTag !== undefined) data.autoTag = cleanTag(body.autoTag);
    await this.prisma.series.update({ where: { id: seriesId }, data });
    return this.get(userId, seriesId);
  }

  async remove(userId: string, seriesId: string) {
    await this.ownOrThrow(userId, seriesId);
    await this.prisma.series.delete({ where: { id: seriesId } });
    return { ok: true };
  }

  // ── items ─────────────────────────────────────────────────────────────────

  async addItems(userId: string, seriesId: string, body: any) {
    const series = await this.ownOrThrow(userId, seriesId);
    const refs = this.parseRefs(body?.items);
    if (!refs.length) throw new BadRequestException('Pick something to add');
    await this.assertOwnContent(userId, refs);

    const existing = await this.prisma.seriesItem.findMany({
      where: { seriesId },
      select: { videoId: true, postId: true, position: true },
    });
    if (existing.length + refs.length > MAX_ITEMS_PER_SERIES) {
      throw new BadRequestException(`A series can hold up to ${MAX_ITEMS_PER_SERIES} items`);
    }
    const have = new Set(existing.map((e) => (e.videoId ? `VIDEO:${e.videoId}` : `POST:${e.postId}`)));
    const fresh = refs.filter((r) => !have.has(`${r.type}:${r.id}`));
    let next = existing.reduce((m, e) => Math.max(m, e.position), -1) + 1;
    if (fresh.length) {
      await this.prisma.seriesItem.createMany({
        data: fresh.map((r) => ({
          seriesId,
          position: next++,
          ...(r.type === 'VIDEO' ? { videoId: r.id } : { postId: r.id }),
        })),
      });
      await this.prisma.series.update({ where: { id: seriesId }, data: { updatedAt: new Date() } });
      void this.notifyFollowers(series, fresh.length);
    }
    return this.get(userId, seriesId);
  }

  async removeItem(userId: string, seriesId: string, itemId: string) {
    await this.ownOrThrow(userId, seriesId);
    await this.prisma.seriesItem.deleteMany({ where: { id: itemId, seriesId } });
    return this.get(userId, seriesId);
  }

  async reorder(userId: string, seriesId: string, body: any) {
    await this.ownOrThrow(userId, seriesId);
    const ids: string[] = Array.isArray(body?.itemIds) ? body.itemIds.filter((x: unknown) => typeof x === 'string') : [];
    const items = await this.prisma.seriesItem.findMany({ where: { seriesId }, select: { id: true } });
    const valid = new Set(items.map((i) => i.id));
    const order = ids.filter((id) => valid.has(id));
    // Anything not mentioned keeps its place after the listed ones.
    const rest = items.map((i) => i.id).filter((id) => !order.includes(id));
    await this.prisma.$transaction(
      [...order, ...rest].map((id, i) => this.prisma.seriesItem.update({ where: { id }, data: { position: i } })),
    );
    return this.get(userId, seriesId);
  }

  private async notifyFollowers(series: { id: string; title: string; ownerId: string }, added: number) {
    try {
      const followers = await this.prisma.seriesFollow.findMany({
        where: { seriesId: series.id, userId: { not: series.ownerId } },
        select: { userId: true },
        take: 500,
      });
      const body = added === 1 ? 'A new part just landed.' : `${added} new parts just landed.`;
      await Promise.all(
        followers.map((f) => this.notifications.create(f.userId, 'series.new', series.title, body, { seriesId: series.id })),
      );
    } catch {
      // Best effort: adding the item must never fail because a notice did.
    }
  }

  // ── reading ───────────────────────────────────────────────────────────────

  async get(viewerId: string | null, seriesId: string) {
    const s = await this.prisma.series.findUnique({
      where: { id: seriesId },
      include: { owner: { select: CREATOR_SELECT }, _count: { select: { follows: true } } },
    });
    if (!s) throw new NotFoundException('Series not found');
    if (!s.isPublic && s.ownerId !== viewerId) throw new NotFoundException('Series not found');
    const refs = await this.resolveRefs(s);
    const items = await this.hydrate(refs);
    const followed = viewerId
      ? !!(await this.prisma.seriesFollow.findUnique({ where: { seriesId_userId: { seriesId, userId: viewerId } } }))
      : false;
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      mode: s.mode,
      autoTag: s.autoTag,
      isPublic: s.isPublic,
      coverUrl: s.coverUrl,
      cover: this.coverOf(s, items),
      owner: s.owner,
      mine: viewerId === s.ownerId,
      followers: s._count.follows,
      followedByMe: followed,
      count: items.length,
      updatedAt: s.updatedAt,
      items,
    };
  }

  async mine(userId: string) {
    const rows = await this.prisma.series.findMany({
      where: { ownerId: userId },
      orderBy: { updatedAt: 'desc' },
      include: { owner: { select: CREATOR_SELECT }, _count: { select: { follows: true } } },
    });
    return Promise.all(rows.map((s) => this.card(userId, s)));
  }

  async following(userId: string) {
    const rows = await this.prisma.series.findMany({
      where: { follows: { some: { userId } }, OR: [{ isPublic: true }, { ownerId: userId }] },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      include: { owner: { select: CREATOR_SELECT }, _count: { select: { follows: true } } },
    });
    return Promise.all(rows.map((s) => this.card(userId, s)));
  }

  async byUser(viewerId: string, userId: string) {
    const rows = await this.prisma.series.findMany({
      where: { ownerId: userId, ...(viewerId === userId ? {} : { isPublic: true }) },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      include: { owner: { select: CREATOR_SELECT }, _count: { select: { follows: true } } },
    });
    return Promise.all(rows.map((s) => this.card(viewerId, s)));
  }

  // Newest public series that actually have something in them.
  async discover(viewerId: string, take = 20) {
    const rows = await this.prisma.series.findMany({
      where: {
        isPublic: true,
        OR: [{ items: { some: {} } }, { autoTag: { not: null } }],
      },
      orderBy: { updatedAt: 'desc' },
      take: Math.min(Math.max(take, 1), 50),
      include: { owner: { select: CREATOR_SELECT }, _count: { select: { follows: true } } },
    });
    const cards = await Promise.all(rows.map((s) => this.card(viewerId, s)));
    return cards.filter((c) => c.count > 0);
  }

  // For feed badges: which series is each of these items part of, where does
  // it sit, and what comes next. One query for memberships, one for siblings.
  async lookup(viewerId: string, videoIds: string[], postIds: string[]) {
    const v = videoIds.slice(0, 60);
    const p = postIds.slice(0, 60);
    if (!v.length && !p.length) return {};
    const memberships = await this.prisma.seriesItem.findMany({
      where: {
        OR: [...(v.length ? [{ videoId: { in: v } }] : []), ...(p.length ? [{ postId: { in: p } }] : [])],
        series: { OR: [{ isPublic: true }, { ownerId: viewerId }] },
      },
      orderBy: { addedAt: 'desc' },
      select: { videoId: true, postId: true, seriesId: true, series: { select: { id: true, title: true, mode: true } } },
    });
    const seriesIds = [...new Set(memberships.map((m) => m.seriesId))];
    if (!seriesIds.length) return {};
    const siblings = await this.prisma.seriesItem.findMany({
      where: { seriesId: { in: seriesIds } },
      orderBy: [{ position: 'asc' }, { addedAt: 'asc' }],
      select: { seriesId: true, videoId: true, postId: true },
    });
    const bySeries = new Map<string, { type: 'VIDEO' | 'POST'; id: string }[]>();
    for (const s of siblings) {
      const arr = bySeries.get(s.seriesId) ?? [];
      arr.push(s.videoId ? { type: 'VIDEO', id: s.videoId } : { type: 'POST', id: s.postId as string });
      bySeries.set(s.seriesId, arr);
    }
    const out: Record<string, any> = {};
    for (const m of memberships) {
      const itemId = (m.videoId ?? m.postId) as string;
      if (out[itemId]) continue; // newest series wins
      const type = m.videoId ? 'VIDEO' : 'POST';
      const list = bySeries.get(m.seriesId) ?? [];
      const at = list.findIndex((x) => x.type === type && x.id === itemId);
      const next = m.series.mode === 'SERIAL' && at >= 0 ? list[at + 1] ?? null : null;
      out[itemId] = {
        seriesId: m.series.id,
        title: m.series.title,
        mode: m.series.mode,
        number: at + 1,
        total: list.length,
        next,
      };
    }
    return out;
  }

  // The creator's own videos and posts, newest first, for the "add to series" picker.
  async picker(userId: string) {
    const [videos, posts] = await Promise.all([
      this.prisma.video.findMany({
        where: { creatorId: userId },
        orderBy: { createdAt: 'desc' },
        take: 80,
        select: { id: true, title: true, thumbnailUrl: true, duration: true, createdAt: true, tags: true },
      }),
      this.prisma.post.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: 'desc' },
        take: 80,
        select: {
          id: true, content: true, createdAt: true,
          media: { orderBy: { position: 'asc' }, take: 1, select: { url: true, type: true, thumbnailUrl: true } },
        },
      }),
    ]);
    return { videos, posts };
  }

  // ── following a series ────────────────────────────────────────────────────

  async follow(userId: string, seriesId: string) {
    const s = await this.prisma.series.findUnique({ where: { id: seriesId }, select: { id: true, isPublic: true, ownerId: true } });
    if (!s || (!s.isPublic && s.ownerId !== userId)) throw new NotFoundException('Series not found');
    await this.prisma.seriesFollow.upsert({
      where: { seriesId_userId: { seriesId, userId } },
      create: { seriesId, userId },
      update: {},
    });
    return { followedByMe: true };
  }

  async unfollow(userId: string, seriesId: string) {
    await this.prisma.seriesFollow.deleteMany({ where: { seriesId, userId } });
    return { followedByMe: false };
  }
}
