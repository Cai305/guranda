import { fetchApi } from '../utils/api';
import type { PerformanceItem } from './exploreStream';
import type { PickedSong } from '../screens/SongPickerScreen';

export interface Sound extends PickedSong {
  useCount: number;
  saved: boolean;
  uploadedById?: string | null;
}

export interface SoundDetail extends Sound {
  uploadedBy: { id: string; username: string } | null;
  videoCount: number;
}

export type SoundTab = 'trending' | 'saved' | 'mine';

// fetchApi normally answers from its saved copy first; saved state and new
// videos would look out of date here, so these reads always go to the server.
const FRESH = { headers: { 'Cache-Control': 'no-cache' } };

async function read<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).message || fallback);
  return data as T;
}

export async function listSounds(tab: SoundTab, query: string): Promise<Sound[]> {
  const qs = new URLSearchParams();
  if (tab === 'trending') qs.set('sort', 'trending');
  if (tab === 'saved') qs.set('saved', 'true');
  if (tab === 'mine') qs.set('mine', 'true');
  if (query.trim()) qs.set('query', query.trim());
  return read(await fetchApi(`/songs?${qs.toString()}`, FRESH), 'Could not load sounds');
}

export async function getSound(id: string): Promise<SoundDetail> {
  return read(await fetchApi(`/songs/${id}`, FRESH), 'That sound is no longer available');
}

export async function setSoundSaved(id: string, saved: boolean): Promise<void> {
  await read(await fetchApi(`/songs/${id}/save`, { method: saved ? 'POST' : 'DELETE' }), 'Could not update your saved sounds');
}

export async function soundVideos(id: string, cursor?: string): Promise<{ performances: PerformanceItem[]; nextCursor: string | null }> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return read(await fetchApi(`/performances/by-song/${id}${qs}`, FRESH), 'Could not load videos');
}

export const formatTime = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
