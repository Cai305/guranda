import { NotFoundException } from '@nestjs/common';
import { SongsService } from './songs.service';

// Newest first, as the database would return them.
const SONGS = [{ id: 'new' }, { id: 'quiet' }, { id: 'hit' }];

describe('SongsService', () => {
  const prisma = {
    song: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    songSave: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    performance: { groupBy: jest.fn(), count: jest.fn() },
    story: { groupBy: jest.fn() },
  };
  const service = new SongsService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.song.findMany.mockImplementation(async ({ where }) =>
      where.id ? SONGS.filter((s) => where.id.in.includes(s.id)) : SONGS,
    );
    prisma.songSave.findMany.mockResolvedValue([{ songId: 'quiet' }]);
    prisma.performance.groupBy.mockResolvedValue([
      { songId: 'hit', _count: { _all: 2 } },
      { songId: 'new', _count: { _all: 1 } },
    ]);
    prisma.story.groupBy.mockResolvedValue([{ songId: 'hit', _count: { _all: 1 } }]);
  });

  it('puts the sounds used most lately first when asked for trending', async () => {
    const songs = await service.listSongs('me', { trending: true });
    expect(songs.map((s) => s.id)).toEqual(['hit', 'new', 'quiet']);
    expect(songs.map((s) => s.saved)).toEqual([false, false, true]);
  });

  it('narrows to the sounds this user saved', async () => {
    await service.listSongs('me', { saved: true });
    expect(prisma.song.findMany.mock.calls[0][0].where).toEqual({ saves: { some: { userId: 'me' } } });
  });

  it('counts only published videos on a sound', async () => {
    prisma.song.findUnique.mockResolvedValue({ id: 'quiet' });
    prisma.performance.count.mockResolvedValue(4);
    await expect(service.getSong('me', 'quiet')).resolves.toEqual({ id: 'quiet', saved: true, videoCount: 4 });
    expect(prisma.performance.count).toHaveBeenCalledWith({ where: { songId: 'quiet', status: 'PUBLISHED' } });
  });

  it('saves and unsaves for the caller only', async () => {
    prisma.song.findUnique.mockResolvedValue({ id: 'hit' });
    await service.setSaved('me', 'hit', true);
    expect(prisma.songSave.upsert.mock.calls[0][0].create).toEqual({ userId: 'me', songId: 'hit' });
    await service.setSaved('me', 'hit', false);
    expect(prisma.songSave.deleteMany).toHaveBeenCalledWith({ where: { userId: 'me', songId: 'hit' } });
  });

  it('refuses to save a sound that does not exist', async () => {
    prisma.song.findUnique.mockResolvedValue(null);
    await expect(service.setSaved('me', 'gone', true)).rejects.toThrow(NotFoundException);
  });
});
