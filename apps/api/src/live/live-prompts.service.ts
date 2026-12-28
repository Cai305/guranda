import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LivePrompt } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { LiveService } from './live.service';
import { LiveGateway } from './live.gateway';

// Live questions. The host prepares them (before or during a live), each one is
// opened by hand or at a set minute of the live, viewers answer with one tap,
// and the host gets the full picture: how many were there, how many opened it,
// how many answered what, and how many ignored it.

export const SHOW_RESULTS = ['LIVE', 'AFTER', 'HOST'] as const;
const MAX_PROMPTS_PER_ROOM = 30;

export interface PromptInput {
  question?: string;
  kind?: string;
  options?: string[];
  correctIndexes?: number[];
  timeLimitSec?: number | null;
  showResults?: string;
  allowChange?: boolean;
  fireAtMin?: number | null;
}

export interface PromptStats {
  audience: number; // people in the live when it opened
  opened: number; // saw the question
  answered: number;
  ignored: number; // opened but did not answer
  notOpened: number; // were there but never opened it
  counts: number[]; // per option
  correct: number | null; // answered correctly (only for questions with right answers)
}

@Injectable()
export class LivePromptsService {
  private readonly logger = new Logger(LivePromptsService.name);
  private broadcastTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private prisma: PrismaService,
    private live: LiveService,
    private gateway: LiveGateway,
  ) {}

  // ── validation ──────────────────────────────────────────────────────────
  private clean(input: PromptInput, partial = false) {
    const out: Partial<{
      question: string; kind: string; options: string[]; correctIndexes: number[];
      timeLimitSec: number | null; showResults: string; allowChange: boolean; fireAtMin: number | null;
    }> = {};

    if (input.question !== undefined || !partial) {
      const q = String(input.question ?? '').trim();
      if (q.length < 3 || q.length > 200) throw new BadRequestException('The question needs 3 to 200 characters');
      out.question = q;
    }
    if (input.options !== undefined || !partial) {
      const opts = (input.options ?? []).map((o) => String(o ?? '').trim());
      if (opts.length < 2 || opts.length > 8) throw new BadRequestException('Give between 2 and 8 answers');
      if (opts.some((o) => !o || o.length > 60)) throw new BadRequestException('Each answer needs 1 to 60 characters');
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) throw new BadRequestException('Answers must be different');
      out.options = opts;
    }
    if (input.kind !== undefined || !partial) {
      const kind = input.kind ?? 'SINGLE';
      if (kind !== 'SINGLE' && kind !== 'MULTI') throw new BadRequestException('Choose one answer or many');
      out.kind = kind;
    }
    if (input.correctIndexes !== undefined || !partial) {
      out.correctIndexes = [...new Set(input.correctIndexes ?? [])];
    }
    if (input.timeLimitSec !== undefined || !partial) {
      const t = input.timeLimitSec ?? null;
      if (t !== null && (!Number.isInteger(t) || t < 10 || t > 3600)) throw new BadRequestException('Time limit must be 10 seconds to 1 hour');
      out.timeLimitSec = t;
    }
    if (input.showResults !== undefined || !partial) {
      const s = input.showResults ?? 'LIVE';
      if (!(SHOW_RESULTS as readonly string[]).includes(s)) throw new BadRequestException('Unknown results setting');
      out.showResults = s;
    }
    if (input.allowChange !== undefined || !partial) out.allowChange = !!input.allowChange;
    if (input.fireAtMin !== undefined || !partial) {
      const f = input.fireAtMin ?? null;
      if (f !== null && (!Number.isInteger(f) || f < 0 || f > 720)) throw new BadRequestException('Start time must be 0 to 720 minutes into the live');
      out.fireAtMin = f;
    }

    // Cross-field checks use whatever is being set.
    if (out.correctIndexes && out.options) {
      if (out.correctIndexes.some((i) => !Number.isInteger(i) || i < 0 || i >= out.options!.length)) {
        throw new BadRequestException('A right answer is not one of the answers');
      }
      if ((out.kind ?? 'SINGLE') === 'SINGLE' && out.correctIndexes.length > 1) {
        throw new BadRequestException('A one-answer question can only have one right answer');
      }
    }
    return out;
  }

  // ── host: prepare ───────────────────────────────────────────────────────
  async create(hostId: string, roomId: string, input: PromptInput) {
    const room = await this.live.requireHost(roomId, hostId);
    const count = await this.prisma.livePrompt.count({ where: { roomId } });
    if (count >= MAX_PROMPTS_PER_ROOM) throw new BadRequestException(`You can prepare up to ${MAX_PROMPTS_PER_ROOM} questions per live`);
    const data = this.clean(input) as Required<ReturnType<LivePromptsService['clean']>>;
    const row = await this.prisma.livePrompt.create({ data: { ...data, roomId: room.id, position: count } });
    return this.hostShape(row);
  }

  async update(hostId: string, promptId: string, input: PromptInput) {
    const p = await this.getPrompt(promptId);
    await this.live.requireHost(p.roomId, hostId);
    if (p.status !== 'DRAFT') throw new ConflictException('A question that has been opened cannot be changed');
    const merged: PromptInput = {
      question: input.question ?? p.question,
      kind: input.kind ?? p.kind,
      options: input.options ?? p.options,
      correctIndexes: input.correctIndexes ?? p.correctIndexes,
      timeLimitSec: input.timeLimitSec === undefined ? p.timeLimitSec : input.timeLimitSec,
      showResults: input.showResults ?? p.showResults,
      allowChange: input.allowChange ?? p.allowChange,
      fireAtMin: input.fireAtMin === undefined ? p.fireAtMin : input.fireAtMin,
    };
    const data = this.clean(merged);
    return this.hostShape(await this.prisma.livePrompt.update({ where: { id: promptId }, data }));
  }

  async remove(hostId: string, promptId: string) {
    const p = await this.getPrompt(promptId);
    await this.live.requireHost(p.roomId, hostId);
    if (p.status !== 'DRAFT') throw new ConflictException('A question that has been opened keeps its results');
    await this.prisma.livePrompt.delete({ where: { id: promptId } });
    return { deleted: true };
  }

  // ── open / close ────────────────────────────────────────────────────────
  async open(hostId: string, promptId: string) {
    const p = await this.getPrompt(promptId);
    await this.live.requireHost(p.roomId, hostId);
    return this.doOpen(p);
  }

  private async doOpen(p: LivePrompt) {
    const room = await this.prisma.liveRoom.findUnique({ where: { id: p.roomId } });
    if (!room || !room.isLive) throw new BadRequestException('Go live first');
    if (p.status !== 'DRAFT') throw new ConflictException('This question was already opened');
    const other = await this.prisma.livePrompt.findFirst({ where: { roomId: p.roomId, status: 'OPEN' } });
    if (other) throw new ConflictException('Close the open question first');
    const audience = Math.max(0, this.gateway.getParticipantCount(room.roomName) - 1); // not counting the host
    const row = await this.prisma.livePrompt.update({
      where: { id: p.id },
      data: { status: 'OPEN', openedAt: new Date(), audience },
    });
    this.gateway.broadcastToRoom(room.roomName, 'wc_prompt', this.publicShape(row));
    this.broadcastStats(row.id, true);
    return this.hostShape(row);
  }

  async close(hostId: string, promptId: string) {
    const p = await this.getPrompt(promptId);
    await this.live.requireHost(p.roomId, hostId);
    return this.doClose(p);
  }

  private async doClose(p: LivePrompt) {
    if (p.status !== 'OPEN') throw new ConflictException('This question is not open');
    const room = await this.prisma.liveRoom.findUnique({ where: { id: p.roomId } });
    const row = await this.prisma.livePrompt.update({ where: { id: p.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    if (room) {
      const stats = await this.statsOf(row);
      this.gateway.broadcastToRoom(room.roomName, 'wc_prompt', {
        ...this.publicShape(row),
        results: row.showResults === 'HOST' ? undefined : this.publicResults(stats),
      });
      this.gateway.broadcastToStaff(room.roomName, 'wc_prompt_results', { id: row.id, ...stats });
    }
    return { ...this.hostShape(row), stats: await this.statsOf(row) };
  }

  /** Called when a live ends: nothing should stay open. */
  async closeAllForRoom(roomId: string) {
    const open = await this.prisma.livePrompt.findMany({ where: { roomId, status: 'OPEN' } });
    for (const p of open) {
      await this.prisma.livePrompt.update({ where: { id: p.id }, data: { status: 'CLOSED', closedAt: new Date() } });
    }
  }

  // ── viewers ─────────────────────────────────────────────────────────────
  async activeFor(userId: string, roomId: string) {
    const room = await this.live.requireLiveViewer(roomId, userId);
    const p = await this.prisma.livePrompt.findFirst({ where: { roomId: room.id, status: 'OPEN' } });
    if (!p) return { prompt: null };
    const mine = await this.prisma.livePromptResponse.findUnique({
      where: { promptId_userId: { promptId: p.id, userId } },
      select: { choices: true },
    });
    const stats = p.showResults === 'LIVE' ? await this.statsOf(p) : null;
    return {
      prompt: this.publicShape(p),
      mine: mine?.choices ?? null,
      results: stats ? this.publicResults(stats) : null,
    };
  }

  async markViewed(userId: string, promptId: string) {
    const p = await this.getPrompt(promptId);
    await this.live.requireLiveViewer(p.roomId, userId);
    if (p.status !== 'OPEN') return { ok: true };
    await this.prisma.livePromptView.upsert({
      where: { promptId_userId: { promptId, userId } },
      update: {},
      create: { promptId, userId },
    });
    this.broadcastStats(promptId);
    return { ok: true };
  }

  async respond(userId: string, promptId: string, choices: unknown) {
    const p = await this.getPrompt(promptId);
    const room = await this.live.requireLiveViewer(p.roomId, userId);
    if (room.hostId === userId) throw new BadRequestException("You can't answer your own question");
    if (p.status !== 'OPEN') throw new ConflictException('This question is closed');
    if (p.timeLimitSec && p.openedAt && Date.now() > p.openedAt.getTime() + p.timeLimitSec * 1000 + 1500) {
      throw new ConflictException('Time is up');
    }
    if (!Array.isArray(choices) || choices.length === 0) throw new BadRequestException('Pick an answer');
    const picked = [...new Set(choices.map(Number))];
    if (picked.some((i) => !Number.isInteger(i) || i < 0 || i >= p.options.length)) throw new BadRequestException('That is not one of the answers');
    if (p.kind === 'SINGLE' && picked.length > 1) throw new BadRequestException('Pick one answer');

    const existing = await this.prisma.livePromptResponse.findUnique({ where: { promptId_userId: { promptId, userId } } });
    if (existing && !p.allowChange) throw new ConflictException('You already answered');

    const hasCorrect = p.correctIndexes.length > 0;
    const correct = hasCorrect
      ? picked.length === p.correctIndexes.length && picked.every((i) => p.correctIndexes.includes(i))
      : null;
    await this.prisma.$transaction([
      this.prisma.livePromptView.upsert({ where: { promptId_userId: { promptId, userId } }, update: {}, create: { promptId, userId } }),
      this.prisma.livePromptResponse.upsert({
        where: { promptId_userId: { promptId, userId } },
        update: { choices: picked, correct, answeredAt: new Date() },
        create: { promptId, userId, choices: picked, correct },
      }),
    ]);
    this.broadcastStats(promptId);
    // Right/wrong is only revealed once the question closes, so nobody can
    // fish for the answer by changing theirs.
    return { choices: picked };
  }

  // ── host: results ───────────────────────────────────────────────────────
  async list(actorId: string, roomId: string) {
    // Host or moderator; works after the live has ended so the results stay available.
    const room = await this.prisma.liveRoom.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Stream not found');
    if (room.hostId !== actorId) {
      const mod = await this.prisma.liveRoomModerator.findUnique({ where: { roomId_userId: { roomId, userId: actorId } }, select: { id: true } });
      if (!mod) throw new ForbiddenException('Only the host and moderators can see question results');
    }
    const rows = await this.prisma.livePrompt.findMany({ where: { roomId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
    return Promise.all(rows.map(async (r) => ({ ...this.hostShape(r), stats: await this.statsOf(r) })));
  }

  // ── scheduler ───────────────────────────────────────────────────────────
  @Cron(CronExpression.EVERY_10_SECONDS)
  async tick() {
    try {
      const now = Date.now();
      // 1) close questions whose time is up
      const open = await this.prisma.livePrompt.findMany({ where: { status: 'OPEN', timeLimitSec: { not: null } } });
      for (const p of open) {
        if (p.openedAt && now >= p.openedAt.getTime() + (p.timeLimitSec as number) * 1000) {
          await this.doClose(p).catch(() => {});
        }
      }
      // 2) fire prepared questions whose minute has come, one at a time per live
      const due = await this.prisma.livePrompt.findMany({
        where: { status: 'DRAFT', fireAtMin: { not: null } },
        orderBy: [{ fireAtMin: 'asc' }, { position: 'asc' }],
      });
      if (due.length === 0) return;
      const rooms = await this.prisma.liveRoom.findMany({
        where: { id: { in: [...new Set(due.map((d) => d.roomId))] }, isLive: true },
        select: { id: true, startedAt: true },
      });
      const started = new Map(rooms.map((r) => [r.id, r.startedAt.getTime()]));
      const fired = new Set<string>();
      for (const p of due) {
        const startedAt = started.get(p.roomId);
        if (startedAt === undefined || fired.has(p.roomId)) continue;
        if (now < startedAt + (p.fireAtMin as number) * 60_000) continue;
        const busy = await this.prisma.livePrompt.findFirst({ where: { roomId: p.roomId, status: 'OPEN' } });
        if (busy) continue; // wait until the open one closes
        fired.add(p.roomId);
        await this.doOpen(p).catch((e) => this.logger.warn(`Could not fire prompt ${p.id}: ${e.message}`));
      }
    } catch (err) {
      this.logger.warn(`Prompt tick failed: ${(err as Error).message}`);
    }
  }

  // ── internals ───────────────────────────────────────────────────────────
  private async getPrompt(id: string) {
    const p = await this.prisma.livePrompt.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Question not found');
    return p;
  }

  private async statsOf(p: LivePrompt): Promise<PromptStats> {
    const [opened, responses] = await Promise.all([
      this.prisma.livePromptView.count({ where: { promptId: p.id } }),
      this.prisma.livePromptResponse.findMany({ where: { promptId: p.id }, select: { choices: true, correct: true } }),
    ]);
    const counts = p.options.map(() => 0);
    let correct = 0;
    for (const r of responses) {
      for (const c of r.choices) if (counts[c] !== undefined) counts[c]++;
      if (r.correct) correct++;
    }
    const answered = responses.length;
    return {
      audience: p.audience,
      opened: Math.max(opened, answered),
      answered,
      ignored: Math.max(0, opened - answered),
      notOpened: Math.max(0, p.audience - Math.max(opened, answered)),
      counts,
      correct: p.correctIndexes.length > 0 ? correct : null,
    };
  }

  private publicResults(s: PromptStats) {
    return { counts: s.counts, answered: s.answered };
  }

  /** Debounced: a burst of answers produces one update a second, not one each. */
  private broadcastStats(promptId: string, immediate = false) {
    if (this.broadcastTimers.has(promptId)) return;
    const run = async () => {
      this.broadcastTimers.delete(promptId);
      const p = await this.prisma.livePrompt.findUnique({ where: { id: promptId } });
      if (!p || p.status !== 'OPEN') return;
      const room = await this.prisma.liveRoom.findUnique({ where: { id: p.roomId }, select: { roomName: true } });
      if (!room) return;
      const stats = await this.statsOf(p);
      this.gateway.broadcastToStaff(room.roomName, 'wc_prompt_results', { id: p.id, ...stats });
      if (p.showResults === 'LIVE') {
        this.gateway.broadcastToRoom(room.roomName, 'wc_prompt_results', { id: p.id, ...this.publicResults(stats) });
      }
    };
    if (immediate) { run().catch(() => {}); return; }
    this.broadcastTimers.set(promptId, setTimeout(() => run().catch(() => {}), 1000));
  }

  /** What viewers may see. Right answers are revealed only once closed. */
  private publicShape(p: LivePrompt) {
    const remaining =
      p.status === 'OPEN' && p.timeLimitSec && p.openedAt
        ? Math.max(0, Math.round((p.openedAt.getTime() + p.timeLimitSec * 1000 - Date.now()) / 1000))
        : null;
    return {
      id: p.id,
      roomId: p.roomId,
      question: p.question,
      kind: p.kind,
      options: p.options,
      status: p.status,
      timeLimitSec: p.timeLimitSec,
      remainingSec: remaining,
      showResults: p.showResults,
      allowChange: p.allowChange,
      hasCorrect: p.correctIndexes.length > 0,
      correctIndexes: p.status === 'CLOSED' ? p.correctIndexes : undefined,
    };
  }

  private hostShape(p: LivePrompt) {
    return {
      id: p.id,
      roomId: p.roomId,
      question: p.question,
      kind: p.kind,
      options: p.options,
      correctIndexes: p.correctIndexes,
      timeLimitSec: p.timeLimitSec,
      showResults: p.showResults,
      allowChange: p.allowChange,
      fireAtMin: p.fireAtMin,
      status: p.status,
      position: p.position,
      openedAt: p.openedAt,
      closedAt: p.closedAt,
    };
  }
}
