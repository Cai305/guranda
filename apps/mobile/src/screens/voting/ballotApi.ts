// Ballot's calls to the server, and the shapes it gets back.
import { fetchApi } from '../../utils/api';

export interface PollView {
  id: string;
  question: string;
  multiple: boolean;
  anonymous: boolean;
  friends: boolean;
  closesAt: string | null;
  createdAt: string;
  closed: boolean;
  mine: boolean;
  creatorName: string;
  myChoices: number[] | null;
  totalVoters: number;
  resultsVisible: boolean;
  options: { text: string; count: number | null; voters?: string[] }[];
}

export type BallotKind = 'poll' | 'election' | 'stokvel' | 'live' | 'challenge';

export interface BallotItem {
  kind: BallotKind;
  id: string;
  title: string;
  context: string;
  detail?: string;
  closesAt: string | null;
  poll?: PollView;
  options?: string[];
  amountXrp?: number;
  roomId?: string;
}

export interface Inbox {
  pending: BallotItem[];
  polls: PollView[];
  elections: BallotItem[];
}

/** Always asks the server: a vote count from the cache would be wrong. Throws its message. */
export async function ballotRequest<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetchApi(path, {
    method,
    headers: { 'Cache-Control': 'no-cache' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new Error(message || 'Something went wrong. Please try again.');
  }
  return data as T;
}

export function closesLabel(closesAt: string | null, closed = false): string {
  if (closed) return 'Closed';
  if (!closesAt) return '';
  const minutes = Math.round((new Date(closesAt).getTime() - Date.now()) / 60_000);
  if (minutes <= 0) return 'Closed';
  if (minutes < 60) return `Closes in ${minutes} min`;
  if (minutes < 60 * 36) return `Closes in ${Math.round(minutes / 60)} h`;
  return `Closes in ${Math.round(minutes / 1440)} days`;
}

/** Opens a Ballot screen from anywhere, including screens outside the Life tab. */
export function openBallot(navigation: any, screen: string, params?: object) {
  navigation.navigate('Main', { screen: 'Life', params: { screen, params, initial: false } });
}
