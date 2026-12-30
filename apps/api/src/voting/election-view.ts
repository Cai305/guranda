// What the outside world may know about an election, and when it is open.

export type ElectionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED';

export function electionStatus(
  e: { status: string; opensAt: Date; closesAt: Date | null },
  now = new Date(),
): ElectionStatus {
  if (e.status === 'CLOSED' || (e.closesAt && e.closesAt <= now)) return 'CLOSED';
  return e.opensAt > now ? 'SCHEDULED' : 'OPEN';
}

/** The ballot box key stays on the server: every response goes through here. */
export function publicElection<T extends { status: string; opensAt: Date; closesAt: Date | null }>(
  election: T,
): Omit<T, 'ballotBoxXrplSeed'> & { status: ElectionStatus } {
  const { ballotBoxXrplSeed: _secret, ...rest } = election as T & { ballotBoxXrplSeed?: string | null };
  return { ...rest, status: electionStatus(election) } as Omit<T, 'ballotBoxXrplSeed'> & { status: ElectionStatus };
}

export const personName = (u: { username: string; profile?: { displayName?: string | null } | null }) =>
  u.profile?.displayName || u.username;
