import { fetchApi, API_BASE_URL } from '../utils/api';

/** Uploads come back as relative paths on some servers. */
export const mediaUrl = (u?: string | null) => (!u ? '' : u.startsWith('http') ? u : `${API_BASE_URL}${u}`);

// Series are edited and followed live, so never serve them from the app's
// stale-while-revalidate GET cache.
const fresh = (endpoint: string, init: RequestInit = {}) =>
  fetchApi(endpoint, { ...init, headers: { ...((init.headers as Record<string, string>) || {}), 'Cache-Control': 'no-cache' } });

async function json<T>(res: Response): Promise<T> {
  let body: any = null;
  try { body = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(body?.message ? [].concat(body.message).join(', ') : `Request failed (${res.status})`);
  return body as T;
}

const send = (method: string, endpoint: string, body?: unknown) =>
  fresh(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// SERIAL = ordered episodes ("Part 2 of 5"). COLLECTION = related pieces in
// no set order; with an autoTag it also gathers the owner's tagged videos
// by itself, so it keeps growing without any editing.
export type SeriesMode = 'SERIAL' | 'COLLECTION';
export type SeriesItemRef = { type: 'VIDEO' | 'POST'; id: string };

export interface SeriesOwner {
  id: string;
  username: string;
  profile?: { displayName?: string | null; avatarUrl?: string | null } | null;
}

export interface SeriesCard {
  id: string;
  title: string;
  description: string;
  mode: SeriesMode;
  autoTag: string | null;
  isPublic: boolean;
  cover: string | null;
  count: number;
  owner: SeriesOwner;
  updatedAt: string;
  followers: number;
  mine: boolean;
}

export interface SeriesVideo {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  duration: number;
  views: number;
  createdAt: string;
  category: string;
  tags: string[];
  videoType: string;
  creator: SeriesOwner;
  _count?: { likes: number; comments: number };
}

export interface SeriesPost {
  id: string;
  content: string;
  createdAt: string;
  author: SeriesOwner;
  media: { url: string; type: 'IMAGE' | 'VIDEO'; thumbnailUrl: string | null }[];
  _count?: { likes: number; comments: number };
}

export interface SeriesEntry {
  /** null for items a collection gathered by tag (they have no row to remove). */
  itemId: string | null;
  auto: boolean;
  number: number;
  type: 'VIDEO' | 'POST';
  video?: SeriesVideo;
  post?: SeriesPost;
}

export interface SeriesDetail extends Omit<SeriesCard, 'cover' | 'followers'> {
  coverUrl: string | null;
  cover: string | null;
  followers: number;
  followedByMe: boolean;
  items: SeriesEntry[];
}

export interface SeriesBadge {
  seriesId: string;
  title: string;
  mode: SeriesMode;
  number: number;
  total: number;
  next: SeriesItemRef | null;
}

export interface PickerContent {
  videos: { id: string; title: string; thumbnailUrl: string | null; duration: number; createdAt: string; tags: string[] }[];
  posts: { id: string; content: string; createdAt: string; media: { url: string; type: 'IMAGE' | 'VIDEO'; thumbnailUrl: string | null }[] }[];
}

export interface SeriesInput {
  title: string;
  description?: string;
  mode?: SeriesMode;
  autoTag?: string | null;
  isPublic?: boolean;
  coverUrl?: string | null;
  items?: SeriesItemRef[];
}

export const getDiscoverSeries = async () => json<SeriesCard[]>(await fresh('/series/discover?take=30'));
export const getMySeries = async () => json<SeriesCard[]>(await fresh('/series/mine'));
export const getFollowingSeries = async () => json<SeriesCard[]>(await fresh('/series/following'));
export const getUserSeries = async (userId: string) => json<SeriesCard[]>(await fresh(`/series/user/${userId}`));
export const getSeries = async (id: string) => json<SeriesDetail>(await fresh(`/series/${id}`));
export const getPickerContent = async () => json<PickerContent>(await fresh('/series/picker'));

export const createSeries = async (input: SeriesInput) => json<SeriesDetail>(await send('POST', '/series', input));
export const updateSeries = async (id: string, input: Partial<SeriesInput>) => json<SeriesDetail>(await send('PATCH', `/series/${id}`, input));
export const deleteSeries = async (id: string) => json<{ ok: true }>(await send('DELETE', `/series/${id}`));
export const addToSeries = async (id: string, items: SeriesItemRef[]) => json<SeriesDetail>(await send('POST', `/series/${id}/items`, { items }));
export const removeFromSeries = async (id: string, itemId: string) => json<SeriesDetail>(await send('DELETE', `/series/${id}/items/${itemId}`));
export const reorderSeries = async (id: string, itemIds: string[]) => json<SeriesDetail>(await send('PUT', `/series/${id}/order`, { itemIds }));
export const followSeries = async (id: string) => json<{ followedByMe: boolean }>(await send('POST', `/series/${id}/follow`));
export const unfollowSeries = async (id: string) => json<{ followedByMe: boolean }>(await send('DELETE', `/series/${id}/follow`));

/** Which series each item belongs to — a map keyed by video/post id. */
export async function lookupSeries(videoIds: string[], postIds: string[] = []): Promise<Record<string, SeriesBadge>> {
  if (!videoIds.length && !postIds.length) return {};
  const qs = [videoIds.length ? `videoIds=${videoIds.join(',')}` : '', postIds.length ? `postIds=${postIds.join(',')}` : '']
    .filter(Boolean)
    .join('&');
  try {
    return await json<Record<string, SeriesBadge>>(await fresh(`/series/lookup?${qs}`));
  } catch {
    return {};
  }
}

export const modeLabel = (m: SeriesMode) => (m === 'SERIAL' ? 'Series' : 'Collection');
export const partLabel = (n: number, total: number, mode: SeriesMode) => (mode === 'SERIAL' ? `Part ${n} of ${total}` : `${total} related`);
