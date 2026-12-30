import { fetchApi } from '../utils/api';
import { invalidateCachedResponse } from '../utils/apiCache';

export interface Person {
  id: string;
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}

export interface PartnerRequest {
  id: string;
  intendedStatus: 'IN_RELATIONSHIP' | 'MARRIED';
  person: Person;
}

export type Memory =
  | { kind: 'challenge'; at: string; title: string; note?: string | null }
  | { kind: 'question'; at: string; title: string; mine: string; theirs: string };

export interface Couple {
  id: string;
  partner: Person;
  rank: string;
  xp: number;
  nextRank: { name: string; at: number; from: number } | null;
  streak: number;
  since: string;
  anniversaryDate: string | null;
  daysTogether: number;
  daysUntilAnniversary: number;
  anniversaryYears: number;
  showOnProfile: boolean;
  partnerShowsOnProfile: boolean;
  nudgeAgainAt: string | null;
  daily: {
    question: string;
    myAnswer: string | null;
    partnerAnswered: boolean;
    partnerAnswer: string | null;
  };
  memories: Memory[];
}

export interface RelationshipOverview {
  status: string | null;
  incoming: PartnerRequest[];
  sent: PartnerRequest[];
  couple: Couple | null;
}

export const personName = (p: Person) => p.displayName || p.username;

const FRESH = { headers: { 'Cache-Control': 'no-cache' } };

/** Other screens keep their own copy of these for five minutes. */
export async function forgetRelationshipCache(partnerId?: string) {
  const keys = ['/relationships/mine', '/relationships/pending', '/couples/challenges', '/couples/spice-settings'];
  if (partnerId) keys.push(`/users/${partnerId}/public-profile`);
  await Promise.all(keys.map((k) => invalidateCachedResponse(k).catch(() => {})));
}

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetchApi(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new Error(message || 'Something went wrong. Please try again.');
  }
  return data as T;
}

export async function loadOverview(): Promise<RelationshipOverview> {
  const res = await fetchApi('/relationships/overview', FRESH);
  if (!res.ok) throw new Error('Could not load your relationship');
  return res.json();
}

export const relationshipApi = {
  answerDaily: (answer: string) => send<RelationshipOverview>('/relationships/daily', 'POST', { answer }),
  nudge: () => send<{ nudgeAgainAt: string }>('/relationships/nudge', 'POST'),
  setAnniversary: (date: string | null) => send<RelationshipOverview>('/relationships/anniversary', 'PATCH', { date }),
  setVisibility: (showOnProfile: boolean) => send<RelationshipOverview>('/relationships/visibility', 'PATCH', { showOnProfile }),
  respond: (id: string, action: 'accept' | 'decline') => send(`/relationships/${id}/${action}`, 'POST'),
  cancel: (id: string) => send(`/relationships/request/${id}`, 'DELETE'),
  end: () => send('/relationships/end', 'POST'),
};
