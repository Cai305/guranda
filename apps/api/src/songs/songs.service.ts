import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { CreateSongDto } from './dto/create-song.dto';

const SONG_SELECT = {
  id: true,
  title: true,
  artistName: true,
  audioUrl: true,
  coverUrl: true,
  durationSeconds: true,
  source: true,
  uploadedById: true,
  useCount: true,
  createdAt: true,
};

const LIST_SIZE = 50;
const TRENDING_DAYS = 14;

@Injectable()
export class SongsService {
  constructor(private prisma: PrismaService) {}

  /** An artist attaching their own track to the catalog — always ARTIST_UPLOAD, always attributed to them. */
  async uploadSong(userId: string, dto: CreateSongDto) {
    return this.prisma.song.create({
      data: {
        title: dto.title.trim(),
        artistName: dto.artistName.trim(),
        audioUrl: dto.audioUrl,
        coverUrl: dto.coverUrl,
        durationSeconds: dto.durationSeconds,
        source: 'ARTIST_UPLOAD',
        uploadedById: userId,
      },
      select: SONG_SELECT,
    });
  }

  /**
   * `mine` is the caller's own uploads, `saved` the sounds they kept and
   * `trending` the ones most used lately; otherwise the whole catalog, newest
   * first. `query` matches title or artist.
   */
  async listSongs(userId: string, opts: { mine?: boolean; saved?: boolean; trending?: boolean; query?: string } = {}) {
    const where: any = {};
    if (opts.mine) where.uploadedById = userId;
    if (opts.saved) where.saves = { some: { userId } };
    if (opts.query?.trim()) {
      where.OR = [
        { title: { contains: opts.query.trim(), mode: 'insensitive' } },
        { artistName: { contains: opts.query.trim(), mode: 'insensitive' } },
      ];
    }

    const newest = await this.prisma.song.findMany({
      where,
      select: SONG_SELECT,
      orderBy: { createdAt: 'desc' },
      take: LIST_SIZE,
    });
    if (!opts.trending) return this.markSaved(userId, newest);

    // What people used in the last two weeks comes first, then the newest.
    const uses = await this.recentUses();
    const hot = await this.prisma.song.findMany({
      where: { ...where, id: { in: [...uses.keys()] } },
      select: SONG_SELECT,
    });
    hot.sort((a, b) => uses.get(b.id)! - uses.get(a.id)!);
    const rest = newest.filter((song) => !uses.has(song.id));
    return this.markSaved(userId, [...hot, ...rest].slice(0, LIST_SIZE));
  }

  async getSong(userId: string, id: string) {
    const song = await this.prisma.song.findUnique({
      where: { id },
      select: { ...SONG_SELECT, uploadedBy: { select: { id: true, username: true } } },
    });
    if (!song) throw new NotFoundException('Song not found');
    const videoCount = await this.prisma.performance.count({ where: { songId: id, status: 'PUBLISHED' } });
    const [marked] = await this.markSaved(userId, [song]);
    return { ...marked, videoCount };
  }

  async setSaved(userId: string, songId: string, saved: boolean) {
    const song = await this.prisma.song.findUnique({ where: { id: songId }, select: { id: true } });
    if (!song) throw new NotFoundException('Song not found');
    if (saved) {
      await this.prisma.songSave.upsert({
        where: { userId_songId: { userId, songId } },
        create: { userId, songId },
        update: {},
      });
    } else {
      await this.prisma.songSave.deleteMany({ where: { userId, songId } });
    }
    return { saved };
  }

  private async markSaved<T extends { id: string }>(userId: string, songs: T[]) {
    const rows = await this.prisma.songSave.findMany({
      where: { userId, songId: { in: songs.map((s) => s.id) } },
      select: { songId: true },
    });
    const saved = new Set(rows.map((r) => r.songId));
    return songs.map((song) => ({ ...song, saved: saved.has(song.id) }));
  }

  private async recentUses(): Promise<Map<string, number>> {
    const since = new Date(Date.now() - TRENDING_DAYS * 24 * 60 * 60 * 1000);
    const [videos, stories] = await Promise.all([
      this.prisma.performance.groupBy({
        by: ['songId'],
        where: { status: 'PUBLISHED', publishedAt: { gte: since }, songId: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.story.groupBy({
        by: ['songId'],
        where: { createdAt: { gte: since }, songId: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const uses = new Map<string, number>();
    for (const row of [...videos, ...stories]) {
      uses.set(row.songId!, (uses.get(row.songId!) ?? 0) + row._count._all);
    }
    return uses;
  }

  async deleteSong(userId: string, id: string) {
    const song = await this.prisma.song.findUnique({ where: { id } });
    if (!song) throw new NotFoundException('Song not found');
    if (song.uploadedById !== userId) {
      throw new ForbiddenException('You can only remove your own uploads');
    }
    await this.prisma.song.delete({ where: { id } });
    return { ok: true };
  }

  /** Bumps a song's use count — called whenever it's attached to a Status or a published Performance, never on drafts (a draft might be discarded, and shouldn't inflate "how many people used this sound"). */
  async recordUse(songId: string) {
    await this.prisma.song.update({ where: { id: songId }, data: { useCount: { increment: 1 } } }).catch(() => {});
  }
}
