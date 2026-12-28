import { fetchApi } from '../utils/api';
import { LiveStream, LiveCreator } from './mockLiveStreams';

// Real backend integration for Guranda Live, layered on top of the
// mock catalog (mockLiveStreams.ts) so discover always has rich
// content even when no one is actually broadcasting.

export interface RealLiveStream extends LiveStream {
  real: true;
  roomId: string;
  roomName: string;
  liveType?: string | null;
  platformId?: string | null;
}

interface ApiLiveRoom {
  liveType?: string | null;
  platformId?: string | null;
  id: string;
  roomName: string;
  title: string;
  categoryId: string;
  hostId: string;
  isLive: boolean;
  startedAt: string;
  host?: {
    id: string;
    username: string;
    profile?: { displayName?: string | null; avatarUrl?: string | null } | null;
  };
  // Only present on /trending's live items — a real count from LiveGateway's
  // participant roster, not a guess. /live/rooms doesn't send this, so
  // toLiveStream() falls back to 1 for that (unrelated) list.
  viewerCount?: number;
}

const CATEGORY_TO_TAG: Record<string, string> = {
  social: 'Trending',
  shopping: 'Shopping',
  business: 'Business',
  gaming: 'Gaming',
  education: 'Education',
  entertainment: 'Entertainment',
  sports: 'Sports',
  food: 'Food',
  ride: 'Nearby',
  career: 'Business',
};

export function toLiveStream(room: ApiLiveRoom): RealLiveStream {
  const hostName = room.host?.profile?.displayName || room.host?.username || 'Guranda Creator';
  const creator: LiveCreator = {
    id: room.hostId,
    name: hostName,
    avatarSeed: room.host?.username || room.hostId,
    verified: false,
    followers: 0,
    following: 0,
    totalViews: 0,
    totalLikes: 0,
    watchTimeHours: 0,
    badges: [],
    categoryIds: [room.categoryId],
  };

  return {
    id: room.id,
    title: room.title,
    categoryId: room.categoryId,
    tags: ['All', CATEGORY_TO_TAG[room.categoryId] || 'Trending'],
    viewers: room.viewerCount ?? 1,
    creator,
    real: true,
    roomId: room.id,
    roomName: room.roomName,
    liveType: room.liveType ?? null,
    platformId: room.platformId ?? null,
  };
}

export async function fetchLiveRooms(): Promise<RealLiveStream[]> {
  try {
    const res = await fetchApi('/live/rooms');
    if (!res.ok) return [];
    const rooms: ApiLiveRoom[] = await res.json();
    return rooms.map(toLiveStream);
  } catch {
    return [];
  }
}

export async function goLive(
  title: string,
  categoryId: string,
  conversationTopic?: string,
  opts?: { liveType?: string; platformId?: string },
) {
  const res = await fetchApi('/live/rooms', {
    method: 'POST',
    body: JSON.stringify({ title, categoryId, conversationTopic, ...opts }),
  });
  if (!res.ok) {
    let msg = 'Failed to start your stream. Please try again.';
    try { const b = await res.json(); if (typeof b?.message === 'string') msg = b.message; } catch {}
    throw new Error(msg);
  }
  return res.json() as Promise<{
    id: string; roomName: string; title: string; categoryId: string; token: string; wsUrl: string;
    liveType?: string | null; platformId?: string | null;
  }>;
}

export async function joinRoom(roomId: string) {
  const res = await fetchApi(`/live/rooms/${roomId}/join`, { method: 'POST' });
  if (!res.ok) throw new Error('This stream is no longer available.');
  return res.json() as Promise<{
    roomName: string; token: string; wsUrl: string; isHost: boolean; isGuest: boolean; title: string; categoryId: string;
    isModerator?: boolean; liveType?: string | null; platformId?: string | null;
    mentionRules?: { host: 'EVERYONE' | 'STAFF' | 'HOST' | 'OFF'; mods: 'EVERYONE' | 'STAFF' | 'HOST' | 'OFF' };
  }>;
}

// ── Multi-guest streaming ───────────────────────────────────────────────
export type LiveGuest = {
  id: string;
  userId: string;
  status: 'INVITED' | 'ACCEPTED' | 'DECLINED' | 'REMOVED';
  user: { id: string; username: string; profile?: { displayName?: string | null } | null };
};

export async function inviteGuest(roomId: string, userId: string) {
  const res = await fetchApi(`/live/rooms/${roomId}/guests/invite`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'Could not invite that friend.');
  return res.json();
}

export async function listGuests(roomId: string): Promise<LiveGuest[]> {
  const res = await fetchApi(`/live/rooms/${roomId}/guests`);
  if (!res.ok) return [];
  return res.json();
}

export async function getMyGuestInvite(roomId: string) {
  const res = await fetchApi(`/live/rooms/${roomId}/guests/mine`);
  if (!res.ok) return null;
  return res.json() as Promise<{ status: LiveGuest['status'] } | null>;
}

export async function respondGuestInvite(roomId: string, accept: boolean) {
  const res = await fetchApi(`/live/rooms/${roomId}/guests/respond`, {
    method: 'POST',
    body: JSON.stringify({ accept }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'Could not respond to the invite.');
  return res.json();
}

export async function removeGuest(roomId: string, userId: string) {
  const res = await fetchApi(`/live/rooms/${roomId}/guests/remove`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) throw new Error('Could not remove that guest.');
  return res.json();
}

// Shared entry point for tapping a live tile anywhere in the app (Home,
// Live feed, etc.) — routes the host straight back into their own studio
// instead of the read-only viewer screen when the stream is theirs.
//
// `allStreams`, when the caller already has a list on screen (a grid, a
// category rail), becomes the swipe order in LiveViewerScreen's TikTok-style
// feed, starting at whichever tile was actually tapped. Omit it and the
// viewer just shows this one stream, non-swipeable — still fully correct
// for entry points that only ever have a single stream in hand.
export async function enterLiveStream(
  stream: LiveStream,
  currentUserId: string | undefined,
  navigation: any,
  allStreams?: LiveStream[],
) {
  const real = stream as RealLiveStream;
  if (real.real && currentUserId && stream.creator.id === currentUserId) {
    try {
      const room = await joinRoom(real.roomId);
      if (room.isHost) {
        navigation.navigate('LiveHost', {
          roomId: real.roomId,
          roomName: room.roomName,
          token: room.token,
          wsUrl: room.wsUrl,
          title: room.title,
          categoryId: room.categoryId,
          guestCount: 0,
          moderatorsOn: false,
        });
        return;
      }
    } catch {
      // fall through to the viewer experience below
    }
  }
  const initialIndex = allStreams ? allStreams.findIndex((s) => s.id === stream.id) : -1;
  navigation.navigate('LiveViewer', {
    stream,
    streams: allStreams,
    initialIndex: initialIndex >= 0 ? initialIndex : 0,
  });
}

export async function endRoom(roomId: string) {
  const res = await fetchApi(`/live/rooms/${roomId}/end`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to end the stream.');
  return res.json();
}
