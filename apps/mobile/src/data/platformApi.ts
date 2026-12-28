import { fetchApi } from '../utils/api';
// Live data must never come from the app's stale-while-revalidate GET cache.
const fresh = (endpoint: string, init: RequestInit = {}) =>
  fetchApi(endpoint, { ...init, headers: { ...((init.headers as Record<string, string>) || {}), 'Cache-Control': 'no-cache' } });

import type { WcType } from '../config/watercooler';

// Client for /platforms (a host's own place on Guranda: name, weekly plan,
// team, saved lives) and the staff-only live channel in /live/rooms/:id/wc-*.

export type PlanDay = { type: WcType; t: number } | null; // t = half-hour slot 0–47
export type WhoCanWatch = 'EVERYONE' | 'FOLLOWERS' | 'INVITED';

export interface Platform {
  id: string;
  name: string;
  about: string;
  colorIdx: number;
  liveTypes: WcType[];
  plan: PlanDay[]; // 7 entries, Monday first
  repeatWeekly: boolean;
  remindFollowers: boolean;
  whoCanWatch: WhoCanWatch;
  saveLives: boolean;
  captions: boolean;
  onBreak: boolean;
  skippedToday: boolean;
}

export type WeekStatus = 'done' | 'missed' | 'today' | 'upcoming' | 'off';

export interface MyPlatform extends Platform {
  followers: number;
  teamRequests: number;
  tonight: { type: WcType; t: number; skipped: boolean } | null;
  week: { day: string; status: WeekStatus; t: number | null; type: WcType | null }[];
  weekDone: number;
  weekToGo: number;
  lastLive: { id: string; title: string; watched: number; endedAt: string | null; startedAt: string } | null;
}

export interface PastLive {
  id: string;
  title: string;
  liveType: WcType | null;
  startedAt: string;
  endedAt: string | null;
  minutes: number;
  watched: number;
  newFollowers: number;
}

export interface TeamPerms {
  canModerateChat: boolean;
  canMuteRemove: boolean;
  canBlockEverywhere: boolean;
  canEditPlan: boolean;
}

export interface TeamPerson {
  userId: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  status: 'REQUESTED' | 'MEMBER';
  perms: TeamPerms;
  watchedLives: number;
}

export interface PublicPlatform {
  id: string;
  name: string;
  about: string;
  colorIdx: number;
  followers: number;
  following: boolean;
  reminding: boolean;
  isOwner: boolean;
  onBreak: boolean;
  tonight: { type: WcType; t: number } | null;
  comingUp: { day: string; t: number; type: WcType }[];
  daysOff: string[];
  pastLives: { id: string; title: string; liveType: WcType | null; startedAt: string; minutes: number }[];
}

export interface ModeratingRoom {
  id: string;
  roomName: string;
  title: string;
  categoryId: string;
  liveType: WcType | null;
  hostId: string;
  hostUsername: string;
  hostName: string;
  startedAt: string;
}

async function parse<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    let msg = fallback;
    try {
      const body = await res.json();
      if (typeof body?.message === 'string') msg = body.message;
      else if (Array.isArray(body?.message)) msg = body.message[0];
    } catch {}
    throw new Error(msg);
  }
  // `GET /platforms/mine` answers 200 with an empty body when there is none.
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const getMyPlatform = async () =>
  parse<MyPlatform | null>(await fresh('/platforms/mine'), 'Could not load your platform.');

export const createPlatform = async (input: {
  name: string; about?: string; colorIdx?: number; liveTypes: WcType[]; plan?: PlanDay[]; remindFollowers?: boolean;
}) => parse<Platform>(await fresh('/platforms', json('POST', input)), 'Could not create your platform.');

export const updatePlatform = async (patch: Partial<Pick<Platform,
  'name' | 'about' | 'colorIdx' | 'liveTypes' | 'remindFollowers' | 'whoCanWatch' | 'saveLives' | 'captions' | 'onBreak'>>) =>
  parse<Platform>(await fresh('/platforms/mine', json('PATCH', patch)), 'Could not save that.');

export const savePlan = async (plan: PlanDay[], repeatWeekly?: boolean) =>
  parse<Platform>(await fresh('/platforms/mine/plan', json('PUT', { plan, repeatWeekly })), 'Could not save your plan.');

export const skipTonight = async (skip: boolean) =>
  parse<{ skippedToday: boolean }>(await fresh('/platforms/mine/skip-tonight', json('POST', { skip })), 'Could not update tonight.');

export const deletePlatform = async () =>
  parse<{ deleted: true }>(await fresh('/platforms/mine', json('DELETE')), 'Could not delete your platform.');

export const getPastLives = async () =>
  parse<{ items: PastLive[]; top: PastLive | null }>(await fresh('/platforms/mine/lives'), 'Could not load your lives.');

export const hideLive = async (roomId: string, hidden: boolean) =>
  parse<{ id: string; hidden: boolean }>(await fresh(`/platforms/mine/lives/${roomId}/hide`, json('POST', { hidden })), 'Could not update that live.');

export type TeamState = { requests: TeamPerson[]; members: TeamPerson[] };
export const getTeam = async () => parse<TeamState>(await fresh('/platforms/mine/team'), 'Could not load your team.');
export const addTeamMember = async (username: string) =>
  parse<TeamState>(await fresh('/platforms/mine/team', json('POST', { username })), 'Could not add that person.');
export const respondToRequest = async (userId: string, accept: boolean) =>
  parse<TeamState>(await fresh(`/platforms/mine/team/${userId}/respond`, json('POST', { accept })), 'Could not answer that request.');
export const setMemberPerms = async (userId: string, perms: Partial<TeamPerms>) =>
  parse<TeamState>(await fresh(`/platforms/mine/team/${userId}`, json('PATCH', perms)), 'Could not change that.');
export const removeMember = async (userId: string) =>
  parse<TeamState>(await fresh(`/platforms/mine/team/${userId}`, json('DELETE')), 'Could not remove that person.');

export const getModerating = async () =>
  parse<ModeratingRoom[]>(await fresh('/platforms/moderating'), 'Could not load your lives.');

export const getPublicPlatform = async (id: string) =>
  parse<PublicPlatform>(await fresh(`/platforms/${id}`), 'This platform is not available.');
export const followPlatform = async (id: string, follow: boolean) =>
  parse<{ following: boolean; followers: number }>(await fresh(`/platforms/${id}/follow`, json('POST', { follow })), 'Could not update that.');
export const remindMe = async (id: string, remind: boolean) =>
  parse<{ reminding: boolean }>(await fresh(`/platforms/${id}/remind`, json('POST', { remind })), 'Follow first to get reminders.');
export const requestToHelp = async (id: string) =>
  parse<{ status: string }>(await fresh(`/platforms/${id}/team/request`, json('POST')), 'Could not send your request.');

// ── Live channel (shared state + viewer→staff signals) ────────────────────
export const setLiveState = async (roomId: string, patch: Record<string, unknown>) =>
  parse<Record<string, unknown>>(await fresh(`/live/rooms/${roomId}/wc-state`, json('PUT', { patch })), 'Could not update the live.');
export const getLiveState = async (roomId: string) =>
  parse<Record<string, unknown>>(await fresh(`/live/rooms/${roomId}/wc-state`), 'Could not load the live.');
export const sendLiveSignal = async (roomId: string, kind: string, data: Record<string, unknown> = {}) =>
  parse<{ id: string }>(await fresh(`/live/rooms/${roomId}/wc-signal`, json('POST', { kind, data })), 'Could not send that.');
