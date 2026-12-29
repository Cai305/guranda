import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { isOurStorageUrl, VideoRenderService } from './video-render.service';

jest.mock('../supabase.util', () => ({ uploadBufferToSupabase: jest.fn() }));
jest.mock('../performances/performances.service', () => ({ PerformancesService: class {} }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegPath: string = require('ffmpeg-static');

describe('video rendering', () => {
  jest.setTimeout(240_000);
  let dir: string;
  const service = new VideoRenderService({} as any, {} as any) as any;
  const made: string[] = [];

  const make = (name: string, args: string[]) => {
    execFileSync(ffmpegPath, ['-loglevel', 'error', '-y', ...args, path.join(dir, name)]);
  };
  const picture = ['-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=30:duration=2'];
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2'];

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'render-spec-'));
    make('sound.mp4', [...picture, ...tone, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
    make('silent.mp4', [...picture, '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
    make('song.mp3', ['-f', 'lavfi', '-i', 'sine=frequency=880:duration=10']);
    make('photo.jpg', ['-f', 'lavfi', '-i', 'testsrc2=size=720x1280', '-frames:v', '1']);
    make('photo.png', ['-f', 'lavfi', '-i', 'testsrc2=size=900x600', '-frames:v', '1']);
    // Stands in for the download from storage.
    service.downloadToTemp = async (name: string) => {
      const copy = path.join(dir, `${made.length}-${name}`);
      made.push(copy);
      await fs.copyFile(path.join(dir, name), copy);
      return copy;
    };
  });

  afterAll(async () => {
    await Promise.all(made.map((f) => fs.unlink(f).catch(() => undefined)));
    await fs.rm(dir, { recursive: true, force: true });
  });

  const clip = (sourceUrl: string) => ({ id: sourceUrl, sourceUrl, sourceType: 'LIBRARY', trimStartMs: 0, trimEndMs: 2000, speed: 1 });
  const compose = async (input: string, voiceEffect: string | null, musicUrl: string | null = null) => {
    const out = await service.composeAudio(input, {
      voiceEffect, filterPreset: 'bw', musicUrl, musicOffsetMs: 1000, musicVolume: 0.5, tempFiles: made,
    });
    made.push(out);
    return out;
  };
  const render = async (name: string) => {
    const out = await service.renderClip(clip(name), made);
    made.push(out);
    return out;
  };
  const seconds = async (file: string) => (await service.probe(file)).duration as number;

  it.each(['chipmunk', 'deep', 'echo', 'robot'])('the %s voice keeps the whole video', async (effect) => {
    const out = await compose(await render('sound.mp4'), effect);
    expect(await seconds(out)).toBeGreaterThan(1.9);
    expect(await seconds(out)).toBeLessThan(2.2);
  });

  it('renders a clip that has no sound, with music', async () => {
    const out = await compose(await render('silent.mp4'), null, 'song.mp3');
    expect((await service.probe(out)).hasAudio).toBe(true);
    expect(await seconds(out)).toBeGreaterThan(1.9);
  });

  it('joins a cut followed by a fade and a slide', async () => {
    const parts: string[] = [];
    for (const name of ['sound.mp4', 'silent.mp4', 'sound.mp4', 'sound.mp4']) parts.push(await render(name));
    const out = await service.combineClips(parts, ['cut', 'fade', 'slide']);
    made.push(out);
    // Four 2 s clips, less two half-second overlaps.
    expect(await seconds(out)).toBeGreaterThan(6.7);
    expect(await seconds(out)).toBeLessThan(7.3);
  });

  it.each(['photo.jpg', 'photo.png'])('turns a %s into footage and joins it to a video', async (name) => {
    const photo = await service.renderClip(
      { id: name, sourceUrl: name, sourceType: 'LIBRARY', mediaType: 'image', trimStartMs: 0, trimEndMs: 3000, speed: 1 },
      made,
    );
    made.push(photo);
    expect(await seconds(photo)).toBeGreaterThan(2.9);
    expect((await service.probe(photo)).hasAudio).toBe(true);
    const out = await service.combineClips([photo, await render('sound.mp4')], ['fade']);
    made.push(out);
    expect(await seconds(out)).toBeGreaterThan(4.3);
  });

  it('turns the original sound off under the music when its volume is zero', async () => {
    const out = await service.composeAudio(await render('sound.mp4'), {
      voiceEffect: null, filterPreset: null, musicUrl: null, musicOffsetMs: 0, musicVolume: 1, originalVolume: 0, tempFiles: made,
    });
    made.push(out);
    const report = spawnSync(ffmpegPath, ['-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    expect(Number(/max_volume: (-?[\d.]+) dB/.exec(report)![1])).toBeLessThan(-60);
  });

  it.each([
    ['DUET', 'KARAOKE'],
    ['STITCH', 'SONG_SYNC'],
  ])('%s with a %s original that has no sound of its own', async (mode, sourceMode) => {
    const mine = await compose(await render('sound.mp4'), null);
    const out = await service.composeWithSource(
      mine,
      { videoUrl: 'silent.mp4', mode: sourceMode, offsetMs: 500, song: { audioUrl: 'song.mp3' } },
      mode,
      made,
    );
    made.push(out);
    expect((await service.probe(out)).hasAudio).toBe(true);
    expect(await seconds(out)).toBeGreaterThan(mode === 'DUET' ? 1.9 : 3.8);
  });
});

describe('what the renderer may download', () => {
  const ours = 'https://abc.supabase.co';

  it('allows our public storage', () => {
    expect(isOurStorageUrl(`${ours}/storage/v1/object/public/media/videos/a.mp4`, ours)).toBe(true);
  });

  it.each([
    'http://127.0.0.1:5678/rest/users',
    'http://169.254.169.254/latest/meta-data',
    'https://abc.supabase.co.evil.example/storage/v1/object/public/media/a.mp4',
    `${ours}/rest/v1/User`,
    `${ours}/storage/v1/object/public/../../../../rest/v1/User`,
    'file:///etc/passwd',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isOurStorageUrl(url, ours)).toBe(false);
  });
});
