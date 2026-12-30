// Disappearing messages: view once, a number of views, or a time limit.
// The rules live here so every place that reads a message applies the same ones.
import { BadRequestException } from '@nestjs/common';

export const MAX_VIEWS = 100;
export const MIN_SECONDS = 60;
export const MAX_SECONDS = 365 * 24 * 60 * 60;

export interface SelfDestructRule {
  views?: number;
  seconds?: number;
}

export interface SelfDestructFields {
  maxViews?: number | null;
  expiresAt?: Date | null;
  destroyedAt?: Date | null;
}

export type SecretKind = 'text' | 'photo' | 'video' | 'voice' | 'file';

/** What the sender asked for, as the columns to store. */
export function parseRule(rule: unknown, now = Date.now()): { maxViews?: number; expiresAt?: Date } {
  if (rule === undefined || rule === null) return {};
  const { views, seconds } = rule as SelfDestructRule;
  if (views !== undefined) {
    if (!Number.isInteger(views) || views < 1 || views > MAX_VIEWS) {
      throw new BadRequestException(`Views must be between 1 and ${MAX_VIEWS}`);
    }
    return { maxViews: views };
  }
  if (!Number.isInteger(seconds) || seconds! < MIN_SECONDS || seconds! > MAX_SECONDS) {
    throw new BadRequestException('The time limit must be between 1 minute and 365 days');
  }
  return { expiresAt: new Date(now + seconds! * 1000) };
}

export const isSecret = (m: SelfDestructFields) => !!(m.maxViews || m.expiresAt || m.destroyedAt);

/** True once the content must no longer be shown to anyone. */
export const isGone = (m: SelfDestructFields, now = Date.now()) =>
  !!m.destroyedAt || (!!m.expiresAt && m.expiresAt.getTime() <= now);

export function secretKind(content: string, mediaUrl?: string | null): SecretKind {
  if (content.includes('"__fileCard"')) return 'file';
  if (!mediaUrl) return 'text';
  if (/\.(m4a|mp3|wav|aac|3gp|ogg|caf)(\?|$)/i.test(mediaUrl)) return 'voice';
  if (/\.(mp4|mov|webm|m3u8)(\?|$)/i.test(mediaUrl)) return 'video';
  return 'photo';
}

/** Stands in for the content wherever a preview would otherwise repeat it. */
export const secretLabel = (m: SelfDestructFields) =>
  m.maxViews === 1 ? '🔒 View once message' : m.maxViews ? '🔒 Limited views message' : '⏳ Disappearing message';

/** Cards record things (payments, rides, polls) that must not vanish. */
export function assertCanSelfDestruct(content: string) {
  if (content.startsWith('{') && content.includes('"__') && !content.includes('"__fileCard"')) {
    throw new BadRequestException("Cards can't be set to disappear");
  }
}

const REF = /secret:[A-Za-z0-9._/-]+/g;

/** References to files held in private storage, wherever the message carries them. */
export const secretRefs = (content?: string | null, mediaUrl?: string | null): string[] => [
  ...new Set([...(content?.match(REF) ?? []), ...(mediaUrl?.match(REF) ?? [])]),
];

/** A private file belongs to whoever uploaded it: the first part of its path. */
export const ownsRef = (ref: string, userId: string) => ref.startsWith(`secret:${userId}/`) && !ref.includes('..');
