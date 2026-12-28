import { fetchApi } from '../utils/api';
// Live data must never come from the app's stale-while-revalidate GET cache.
const fresh = (endpoint: string, init: RequestInit = {}) =>
  fetchApi(endpoint, { ...init, headers: { ...((init.headers as Record<string, string>) || {}), 'Cache-Control': 'no-cache' } });


// Live questions: the host prepares them, opens them by hand or at a set
// minute of the live, viewers answer with one tap, and the host reads the
// numbers (how many were there, opened it, answered what, ignored it).

export type PromptKind = 'SINGLE' | 'MULTI';
export type PromptShow = 'LIVE' | 'AFTER' | 'HOST';
export type PromptStatus = 'DRAFT' | 'OPEN' | 'CLOSED';

export interface PromptStats {
  audience: number;
  opened: number;
  answered: number;
  ignored: number;
  notOpened: number;
  counts: number[];
  correct: number | null;
}

/** What a viewer is sent. Right answers only appear once it has closed. */
export interface PublicPrompt {
  id: string;
  roomId: string;
  question: string;
  kind: PromptKind;
  options: string[];
  status: PromptStatus;
  timeLimitSec: number | null;
  remainingSec: number | null;
  showResults: PromptShow;
  allowChange: boolean;
  hasCorrect: boolean;
  correctIndexes?: number[];
  results?: { counts: number[]; answered: number };
}

export interface HostPrompt {
  id: string;
  roomId: string;
  question: string;
  kind: PromptKind;
  options: string[];
  correctIndexes: number[];
  timeLimitSec: number | null;
  showResults: PromptShow;
  allowChange: boolean;
  fireAtMin: number | null;
  status: PromptStatus;
  position: number;
  openedAt: string | null;
  closedAt: string | null;
  stats?: PromptStats;
}

export interface PromptDraft {
  question: string;
  kind: PromptKind;
  options: string[];
  correctIndexes: number[];
  timeLimitSec: number | null;
  showResults: PromptShow;
  allowChange: boolean;
  fireAtMin: number | null;
}

async function failure(res: Response, fallback: string): Promise<never> {
  let msg = fallback;
  try {
    const b = await res.json();
    if (typeof b?.message === 'string') msg = b.message;
    else if (Array.isArray(b?.message)) msg = b.message[0];
  } catch {}
  throw new Error(msg);
}

async function send<T>(method: string, path: string, body: unknown, fallback: string): Promise<T> {
  const res = await fresh(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) return failure(res, fallback);
  return res.json();
}

export const listPrompts = (roomId: string) =>
  send<HostPrompt[]>('GET', `/live/rooms/${roomId}/prompts`, undefined, 'Could not load your questions');
export const createPrompt = (roomId: string, d: PromptDraft) =>
  send<HostPrompt>('POST', `/live/rooms/${roomId}/prompts`, d, 'Could not save that question');
export const updatePrompt = (id: string, d: Partial<PromptDraft>) =>
  send<HostPrompt>('PATCH', `/live/prompts/${id}`, d, 'Could not save that question');
export const deletePrompt = (id: string) =>
  send<{ deleted: boolean }>('DELETE', `/live/prompts/${id}`, undefined, 'Could not delete that question');
export const openPrompt = (id: string) =>
  send<HostPrompt>('POST', `/live/prompts/${id}/open`, undefined, 'Could not open that question');
export const closePrompt = (id: string) =>
  send<HostPrompt>('POST', `/live/prompts/${id}/close`, undefined, 'Could not close that question');
export const getActivePrompt = (roomId: string) =>
  send<{ prompt: PublicPrompt | null; mine?: number[] | null; results?: { counts: number[]; answered: number } | null }>(
    'GET', `/live/rooms/${roomId}/prompts/active`, undefined, 'Could not load the question');
export const viewPrompt = (id: string) =>
  send<{ ok: boolean }>('POST', `/live/prompts/${id}/view`, undefined, 'Could not load the question');
export const respondPrompt = (id: string, choices: number[]) =>
  send<{ choices: number[] }>('POST', `/live/prompts/${id}/respond`, { choices }, 'Could not send your answer');
