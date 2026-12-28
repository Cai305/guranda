import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { LIVE_TYPES } from '../live/live.service';
import { sendCategorizedPush } from '../common/push';

// Platforms run on South African time — "tonight at 18:00" means 18:00 there,
// whatever timezone the server is in.
const TZ = 'Africa/Johannesburg';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type PlanDay = { type: string; t: number } | null;

/** Local date + weekday (Monday = 0) + minutes since midnight, in TZ. */
export function localParts(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  const dow = WEEKDAYS.indexOf(p.weekday);
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    dow: dow < 0 ? 0 : dow,
    minutes: (Number(p.hour) % 24) * 60 + Number(p.minute),
  };
}

function normalizePlan(raw: unknown, allowed: string[]): PlanDay[] {
  const arr = Array.isArray(raw) ? raw : [];
  const out: PlanDay[] = [];
  for (let i = 0; i < 7; i++) {
    const e = arr[i] as { type?: unknown; t?: unknown } | null | undefined;
    if (
      e &&
      typeof e.type === 'string' &&
      LIVE_TYPES.includes(e.type) &&
      typeof e.t === 'number' &&
      Number.isInteger(e.t) &&
      e.t >= 0 &&
      e.t <= 47
    ) {
      out.push({ type: e.type, t: e.t });
    } else {
      out.push(null);
    }
  }
  // A day can only use a type the platform actually offers.
  return out.map((d) => (d && allowed.includes(d.type) ? d : d && allowed.length ? { ...d, type: allowed[0] } : d));
}

function cleanTypes(types: unknown): string[] {
  if (!Array.isArray(types)) return [];
  return LIVE_TYPES.filter((t) => types.includes(t));
}

@Injectable()
export class PlatformsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  // ── Shape ──────────────────────────────────────────────────────────────
  private shape(p: {
    id: string;
    name: string;
    about: string;
    colorIdx: number;
    liveTypes: string[];
    plan: Prisma.JsonValue;
    repeatWeekly: boolean;
    remindFollowers: boolean;
    whoCanWatch: string;
    saveLives: boolean;
    captions: boolean;
    onBreak: boolean;
    skippedOn: string | null;
  }) {
    return {
      id: p.id,
      name: p.name,
      about: p.about,
      colorIdx: p.colorIdx,
      liveTypes: p.liveTypes,
      plan: normalizePlan(p.plan, p.liveTypes),
      repeatWeekly: p.repeatWeekly,
      remindFollowers: p.remindFollowers,
      whoCanWatch: p.whoCanWatch,
      saveLives: p.saveLives,
      captions: p.captions,
      onBreak: p.onBreak,
      skippedToday: p.skippedOn === localParts().date,
    };
  }

  private async mineOrThrow(userId: string) {
    const p = await this.prisma.platform.findUnique({ where: { ownerId: userId } });
    if (!p) throw new NotFoundException('You have not created a platform yet');
    return p;
  }

  // ── Create / read / update / delete ────────────────────────────────────
  async create(
    userId: string,
    dto: {
      name?: string;
      about?: string;
      colorIdx?: number;
      liveTypes?: string[];
      plan?: unknown;
      remindFollowers?: boolean;
    },
  ) {
    const name = (dto.name ?? '').trim();
    if (!name) throw new BadRequestException('Give your platform a name');
    if (name.length > 40) throw new BadRequestException('Name is too long');
    const about = (dto.about ?? '').trim().slice(0, 120);
    const liveTypes = cleanTypes(dto.liveTypes);
    if (!liveTypes.length) throw new BadRequestException('Pick at least one live type');

    const existing = await this.prisma.platform.findUnique({ where: { ownerId: userId } });
    if (existing) throw new ConflictException('You already have a platform');

    const p = await this.prisma.platform.create({
      data: {
        ownerId: userId,
        name,
        about,
        colorIdx: Math.min(5, Math.max(0, Math.trunc(dto.colorIdx ?? 0))),
        liveTypes,
        plan: normalizePlan(dto.plan, liveTypes) as unknown as Prisma.InputJsonValue,
        remindFollowers: dto.remindFollowers ?? true,
      },
    });
    return this.shape(p);
  }

  async getMine(userId: string) {
    const p = await this.prisma.platform.findUnique({
      where: { ownerId: userId },
      include: { _count: { select: { followers: true } } },
    });
    if (!p) return null;
    const shaped = this.shape(p);

    const [requests, lastEnded, doneRooms] = await Promise.all([
      this.prisma.platformTeamMember.count({ where: { platformId: p.id, status: 'REQUESTED' } }),
      this.prisma.liveRoom.findFirst({
        where: { platformId: p.id, isLive: false, savedHidden: false },
        orderBy: { startedAt: 'desc' },
      }),
      this.prisma.liveRoom.findMany({
        where: { platformId: p.id, startedAt: { gte: new Date(Date.now() - 8 * 86400_000) } },
        select: { startedAt: true },
      }),
    ]);

    // Which days of THIS week (Mon..Sun, local) already had a live.
    const now = localParts();
    const ranOn = new Set(doneRooms.map((r) => localParts(r.startedAt).date));
    const week = shaped.plan.map((d, i) => {
      if (!d) return { day: WEEKDAYS[i], status: 'off' as const, t: null, type: null };
      const offset = i - now.dow; // days from today
      const date = localParts(new Date(Date.now() + offset * 86400_000)).date;
      let status: 'done' | 'missed' | 'today' | 'upcoming' = 'upcoming';
      if (offset < 0) status = ranOn.has(date) ? 'done' : 'missed';
      else if (offset === 0) status = ranOn.has(date) ? 'done' : 'today';
      return { day: WEEKDAYS[i], status, t: d.t, type: d.type };
    });

    const today = shaped.plan[now.dow];
    const tonight =
      today && !shaped.onBreak
        ? { type: today.type, t: today.t, skipped: shaped.skippedToday }
        : null;

    return {
      ...shaped,
      followers: p._count.followers,
      teamRequests: requests,
      tonight,
      week,
      weekDone: week.filter((w) => w.status === 'done').length,
      weekToGo: week.filter((w) => w.status === 'today' || w.status === 'upcoming').length,
      lastLive: lastEnded
        ? {
            id: lastEnded.id,
            title: lastEnded.title,
            watched: lastEnded.watched,
            endedAt: lastEnded.endedAt,
            startedAt: lastEnded.startedAt,
          }
        : null,
    };
  }

  async updateMine(
    userId: string,
    dto: Partial<{
      name: string;
      about: string;
      colorIdx: number;
      liveTypes: string[];
      remindFollowers: boolean;
      whoCanWatch: string;
      saveLives: boolean;
      captions: boolean;
      onBreak: boolean;
    }>,
  ) {
    const p = await this.mineOrThrow(userId);
    const data: Prisma.PlatformUpdateInput = {};
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) throw new BadRequestException('Give your platform a name');
      data.name = name.slice(0, 40);
    }
    if (dto.about !== undefined) data.about = dto.about.trim().slice(0, 120);
    if (dto.colorIdx !== undefined) data.colorIdx = Math.min(5, Math.max(0, Math.trunc(dto.colorIdx)));
    if (dto.liveTypes !== undefined) {
      const types = cleanTypes(dto.liveTypes);
      if (!types.length) throw new BadRequestException('Pick at least one live type');
      data.liveTypes = types;
      data.plan = normalizePlan(p.plan, types) as unknown as Prisma.InputJsonValue;
    }
    if (dto.remindFollowers !== undefined) data.remindFollowers = !!dto.remindFollowers;
    if (dto.whoCanWatch !== undefined) {
      if (!['EVERYONE', 'FOLLOWERS', 'INVITED'].includes(dto.whoCanWatch)) {
        throw new BadRequestException('Unknown audience');
      }
      data.whoCanWatch = dto.whoCanWatch;
    }
    if (dto.saveLives !== undefined) data.saveLives = !!dto.saveLives;
    if (dto.captions !== undefined) data.captions = !!dto.captions;
    if (dto.onBreak !== undefined) data.onBreak = !!dto.onBreak;
    const updated = await this.prisma.platform.update({ where: { id: p.id }, data });
    return this.shape(updated);
  }

  /** The owner, or a team member allowed to "change your plan", edits the week. */
  async setPlan(userId: string, rawPlan: unknown, repeatWeekly?: boolean, platformId?: string) {
    const p = platformId
      ? await this.prisma.platform.findUnique({ where: { id: platformId } })
      : await this.mineOrThrow(userId);
    if (!p) throw new NotFoundException('Platform not found');
    if (p.ownerId !== userId) {
      const m = await this.prisma.platformTeamMember.findUnique({
        where: { platformId_userId: { platformId: p.id, userId } },
      });
      if (!m || m.status !== 'MEMBER' || !m.canEditPlan) {
        throw new ForbiddenException('You cannot change this plan');
      }
    }
    const updated = await this.prisma.platform.update({
      where: { id: p.id },
      data: {
        plan: normalizePlan(rawPlan, p.liveTypes) as unknown as Prisma.InputJsonValue,
        ...(repeatWeekly !== undefined ? { repeatWeekly: !!repeatWeekly } : {}),
      },
    });
    return this.shape(updated);
  }

  async skipTonight(userId: string, skip: boolean) {
    const p = await this.mineOrThrow(userId);
    const updated = await this.prisma.platform.update({
      where: { id: p.id },
      data: { skippedOn: skip ? localParts().date : null },
    });
    if (skip) {
      // "Skipped. Followers were told."
      const followers = await this.prisma.platformFollower.findMany({
        where: { platformId: p.id },
        select: { userId: true },
      });
      await Promise.all(
        followers.map((f) =>
          this.notifications.create(f.userId, 'platform.skipped', p.name, `${p.name} is not live tonight.`, {
            platformId: p.id,
          }),
        ),
      );
    }
    return this.shape(updated);
  }

  async deleteMine(userId: string) {
    const p = await this.mineOrThrow(userId);
    await this.prisma.platform.delete({ where: { id: p.id } });
    return { deleted: true };
  }

  // ── Past lives ─────────────────────────────────────────────────────────
  async pastLives(userId: string) {
    const p = await this.mineOrThrow(userId);
    const rooms = await this.prisma.liveRoom.findMany({
      where: { platformId: p.id, isLive: false, savedHidden: false },
      orderBy: { startedAt: 'desc' },
      take: 60,
    });
    const items = await Promise.all(
      rooms.map(async (r) => {
        const until = r.endedAt ?? new Date(r.startedAt.getTime() + 3600_000);
        const newFollowers = await this.prisma.platformFollower.count({
          where: { platformId: p.id, createdAt: { gte: r.startedAt, lte: new Date(until.getTime() + 3600_000) } },
        });
        return {
          id: r.id,
          title: r.title,
          liveType: r.liveType,
          startedAt: r.startedAt,
          endedAt: r.endedAt,
          minutes: Math.max(1, Math.round((until.getTime() - r.startedAt.getTime()) / 60000)),
          watched: r.watched,
          newFollowers,
        };
      }),
    );
    const weekAgo = Date.now() - 7 * 86400_000;
    const top = items
      .filter((i) => i.startedAt.getTime() >= weekAgo)
      .sort((a, b) => b.watched - a.watched)[0];
    return { items, top: top ?? null };
  }

  async hideLive(userId: string, roomId: string, hidden: boolean) {
    const p = await this.mineOrThrow(userId);
    const room = await this.prisma.liveRoom.findUnique({ where: { id: roomId } });
    if (!room || room.platformId !== p.id) throw new NotFoundException('Live not found');
    await this.prisma.liveRoom.update({ where: { id: roomId }, data: { savedHidden: hidden } });
    return { id: roomId, hidden };
  }

  // ── Team ───────────────────────────────────────────────────────────────
  private teamShape(m: {
    userId: string;
    status: string;
    canModerateChat: boolean;
    canMuteRemove: boolean;
    canBlockEverywhere: boolean;
    canEditPlan: boolean;
    user: { username: string; profile: { displayName: string | null; avatarUrl: string | null } | null };
  }) {
    return {
      userId: m.userId,
      name: m.user.profile?.displayName || m.user.username,
      username: m.user.username,
      avatarUrl: m.user.profile?.avatarUrl ?? null,
      status: m.status,
      perms: {
        canModerateChat: m.canModerateChat,
        canMuteRemove: m.canMuteRemove,
        canBlockEverywhere: m.canBlockEverywhere,
        canEditPlan: m.canEditPlan,
      },
    };
  }

  async team(userId: string) {
    const p = await this.mineOrThrow(userId);
    const rows = await this.prisma.platformTeamMember.findMany({
      where: { platformId: p.id },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { username: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
    });
    const watched = await Promise.all(
      rows
        .filter((r) => r.status === 'REQUESTED')
        .map(async (r) => [r.userId, await this.livesWatchedBy(p.id, r.userId)] as const),
    );
    const wmap = new Map(watched);
    return {
      requests: rows
        .filter((r) => r.status === 'REQUESTED')
        .map((r) => ({ ...this.teamShape(r), watchedLives: wmap.get(r.userId) ?? 0 })),
      members: rows.filter((r) => r.status === 'MEMBER').map((r) => this.teamShape(r)),
    };
  }

  // Joined one of this platform's lives. LiveRoom has no per-viewer table, so
  // approximate with chat-visible participation: lives they moderated or were
  // a guest in count, plus 0 otherwise. Kept honest: never invented.
  private async livesWatchedBy(platformId: string, userId: string) {
    const [guest, mod] = await Promise.all([
      this.prisma.liveRoomGuest.count({ where: { userId, room: { platformId } } }),
      this.prisma.liveRoomModerator.count({ where: { userId, room: { platformId } } }),
    ]);
    return guest + mod;
  }

  /** A viewer offers to help. */
  async requestToHelp(userId: string, platformId: string) {
    const p = await this.prisma.platform.findUnique({ where: { id: platformId } });
    if (!p) throw new NotFoundException('Platform not found');
    if (p.ownerId === userId) throw new BadRequestException('This is your own platform');
    const row = await this.prisma.platformTeamMember.upsert({
      where: { platformId_userId: { platformId, userId } },
      update: {},
      create: {
        platformId,
        userId,
        status: 'REQUESTED',
        canModerateChat: false,
        canMuteRemove: false,
        canBlockEverywhere: false,
        canEditPlan: false,
      },
    });
    if (row.status === 'REQUESTED') {
      await this.notifications.create(p.ownerId, 'platform.helpRequest', p.name, 'Someone wants to help on your platform.', {
        platformId,
        userId,
      });
    }
    return { status: row.status };
  }

  async addByUsername(userId: string, username: string) {
    const p = await this.mineOrThrow(userId);
    const target = await this.prisma.user.findUnique({ where: { username: username.trim() } });
    if (!target) throw new NotFoundException('No one has that username');
    if (target.id === userId) throw new BadRequestException('You are already the owner');
    await this.prisma.platformTeamMember.upsert({
      where: { platformId_userId: { platformId: p.id, userId: target.id } },
      update: { status: 'MEMBER' },
      create: { platformId: p.id, userId: target.id, status: 'MEMBER' },
    });
    return this.team(userId);
  }

  async respondToRequest(userId: string, memberUserId: string, accept: boolean) {
    const p = await this.mineOrThrow(userId);
    const row = await this.prisma.platformTeamMember.findUnique({
      where: { platformId_userId: { platformId: p.id, userId: memberUserId } },
    });
    if (!row || row.status !== 'REQUESTED') throw new NotFoundException('No request from that person');
    if (accept) {
      await this.prisma.platformTeamMember.update({
        where: { id: row.id },
        data: { status: 'MEMBER', canModerateChat: true, canMuteRemove: true },
      });
    } else {
      await this.prisma.platformTeamMember.delete({ where: { id: row.id } });
    }
    await this.notifications.create(
      memberUserId,
      'platform.helpAnswer',
      p.name,
      accept ? `You are now on the ${p.name} team.` : `${p.name} cannot add you to the team right now.`,
      { platformId: p.id },
    );
    return this.team(userId);
  }

  async setPerms(
    userId: string,
    memberUserId: string,
    perms: Partial<{
      canModerateChat: boolean;
      canMuteRemove: boolean;
      canBlockEverywhere: boolean;
      canEditPlan: boolean;
    }>,
  ) {
    const p = await this.mineOrThrow(userId);
    const row = await this.prisma.platformTeamMember.findUnique({
      where: { platformId_userId: { platformId: p.id, userId: memberUserId } },
    });
    if (!row || row.status !== 'MEMBER') throw new NotFoundException('Not on your team');
    const data: Prisma.PlatformTeamMemberUpdateInput = {};
    for (const k of ['canModerateChat', 'canMuteRemove', 'canBlockEverywhere', 'canEditPlan'] as const) {
      if (perms[k] !== undefined) data[k] = !!perms[k];
    }
    await this.prisma.platformTeamMember.update({ where: { id: row.id }, data });
    return this.team(userId);
  }

  async removeMember(userId: string, memberUserId: string) {
    const p = await this.mineOrThrow(userId);
    await this.prisma.platformTeamMember.deleteMany({ where: { platformId: p.id, userId: memberUserId } });
    return this.team(userId);
  }

  // ── Public page + following ────────────────────────────────────────────
  async publicPage(viewerId: string, platformId: string) {
    const p = await this.prisma.platform.findUnique({
      where: { id: platformId },
      include: { _count: { select: { followers: true } } },
    });
    if (!p) throw new NotFoundException('Platform not found');
    const shaped = this.shape(p);
    const [mine, pastRooms] = await Promise.all([
      this.prisma.platformFollower.findUnique({
        where: { platformId_userId: { platformId, userId: viewerId } },
      }),
      p.saveLives
        ? this.prisma.liveRoom.findMany({
            where: { platformId, isLive: false, savedHidden: false },
            orderBy: { startedAt: 'desc' },
            take: 5,
          })
        : Promise.resolve([]),
    ]);

    const now = localParts();
    const today = shaped.plan[now.dow];
    const tonight = today && !shaped.onBreak && !shaped.skippedToday ? today : null;
    const comingUp: { day: string; t: number; type: string }[] = [];
    const daysOff: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const idx = (now.dow + i) % 7;
      const d = shaped.plan[idx];
      if (d) comingUp.push({ day: WEEKDAYS[idx], t: d.t, type: d.type });
      else daysOff.push(WEEKDAYS[idx]);
    }
    return {
      id: p.id,
      name: p.name,
      about: p.about,
      colorIdx: p.colorIdx,
      followers: p._count.followers,
      following: !!mine,
      reminding: !!mine?.remind,
      isOwner: p.ownerId === viewerId,
      onBreak: shaped.onBreak,
      tonight,
      comingUp: shaped.onBreak ? [] : comingUp,
      daysOff: shaped.onBreak ? [] : daysOff,
      pastLives: pastRooms.map((r) => ({
        id: r.id,
        title: r.title,
        liveType: r.liveType,
        startedAt: r.startedAt,
        minutes: Math.max(
          1,
          Math.round(((r.endedAt ?? new Date(r.startedAt.getTime() + 3600_000)).getTime() - r.startedAt.getTime()) / 60000),
        ),
      })),
    };
  }

  async follow(userId: string, platformId: string, follow: boolean) {
    const p = await this.prisma.platform.findUnique({ where: { id: platformId } });
    if (!p) throw new NotFoundException('Platform not found');
    if (follow) {
      await this.prisma.platformFollower.upsert({
        where: { platformId_userId: { platformId, userId } },
        update: {},
        create: { platformId, userId },
      });
    } else {
      await this.prisma.platformFollower.deleteMany({ where: { platformId, userId } });
    }
    const followers = await this.prisma.platformFollower.count({ where: { platformId } });
    return { following: follow, followers };
  }

  async remind(userId: string, platformId: string, remind: boolean) {
    const row = await this.prisma.platformFollower.findUnique({
      where: { platformId_userId: { platformId, userId } },
    });
    if (!row) throw new ForbiddenException('Follow this platform first');
    await this.prisma.platformFollower.update({
      where: { platformId_userId: { platformId, userId } },
      data: { remind },
    });
    return { reminding: remind };
  }

  // ── Moderator home: lives I can look after ─────────────────────────────
  async moderating(userId: string) {
    const rooms = await this.prisma.liveRoom.findMany({
      where: {
        isLive: true,
        hostId: { not: userId },
        OR: [
          { moderators: { some: { userId } } },
          { platform: { team: { some: { userId, status: 'MEMBER', canModerateChat: true } } } },
        ],
      },
      orderBy: { startedAt: 'desc' },
      include: { host: { select: { username: true, profile: { select: { displayName: true } } } } },
    });
    return rooms.map((r) => ({
      id: r.id,
      roomName: r.roomName,
      title: r.title,
      categoryId: r.categoryId,
      liveType: r.liveType,
      hostId: r.hostId,
      hostUsername: r.host.username,
      hostName: r.host.profile?.displayName || r.host.username,
      startedAt: r.startedAt,
    }));
  }

  // ── Reminders ──────────────────────────────────────────────────────────
  /** Called every minute: remind followers 15 minutes before a planned live. */
  async sendDueReminders() {
    const now = localParts();
    const target = now.minutes + 15; // minutes since midnight at the planned start
    const t = Math.floor(target / 30);
    if (target % 30 !== 0 || t > 47) return 0; // plans start on :00 / :30
    const platforms = await this.prisma.platform.findMany({
      where: { onBreak: false, remindFollowers: true },
      include: {
        followers: {
          where: { remind: true },
          select: { userId: true, user: { select: { expoPushToken: true } } },
        },
      },
    });
    let sent = 0;
    for (const p of platforms) {
      if (p.skippedOn === now.date) continue;
      const day = normalizePlan(p.plan, p.liveTypes)[now.dow];
      if (!day || day.t !== t) continue;
      const body = `${p.name} goes live in 15 minutes.`;
      for (const f of p.followers) {
        await this.notifications.create(f.userId, 'platform.reminder', p.name, body, { platformId: p.id });
        // Best effort: a failed push must never stop the other reminders.
        await sendCategorizedPush(this.prisma, f.userId, 'reminders', f.user.expoPushToken, p.name, body, {
          type: 'platform_reminder',
          platformId: p.id,
        }).catch(() => false);
        sent++;
      }
    }
    return sent;
  }
}
