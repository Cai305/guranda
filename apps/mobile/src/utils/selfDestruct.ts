// Disappearing messages, as the app talks about them.
export type SelfDestructRule = { views: number } | { seconds: number };

export const HOUR = 60 * 60;
export const DAY = 24 * HOUR;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function describeRule(rule: SelfDestructRule): string {
  if ('views' in rule) return rule.views === 1 ? 'View once' : plural(rule.views, 'view');
  return rule.seconds % DAY === 0
    ? `Disappears after ${plural(rule.seconds / DAY, 'day')}`
    : `Disappears after ${plural(Math.round(rule.seconds / HOUR), 'hour')}`;
}

export function timeLeft(expiresAt: Date | string, now = Date.now()): string {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms >= DAY * 1000) return `${Math.ceil(ms / (DAY * 1000))}d`;
  if (ms >= HOUR * 1000) return `${Math.ceil(ms / (HOUR * 1000))}h`;
  return `${Math.max(1, Math.ceil(ms / 60000))}m`;
}

/** Wiped by the server, or past its time on this screen. */
export const isGone = (m: { destroyed?: boolean; expiresAt?: Date | string }, now = Date.now()) =>
  !!m.destroyed || (!!m.expiresAt && new Date(m.expiresAt).getTime() <= now);

/** Anything meant to disappear: it can't be copied, forwarded, pinned or screenshotted. */
export const isDisappearing = (m: { secret?: unknown; expiresAt?: unknown; destroyed?: boolean }) =>
  !!(m.secret || m.expiresAt || m.destroyed);
