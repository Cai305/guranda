import { parseVemojiMessage } from '@mxit2/types';

/** A message as the assistant should read it: stickers, files and cards become words. */
export function messageText(m: {
  content?: string | null;
  mediaUrl?: string | null;
  deletedAt?: Date | null;
  maxViews?: number | null;
  expiresAt?: Date | null;
  destroyedAt?: Date | null;
}): string {
  if (m.deletedAt) return '(deleted message)';
  // Never read out: an answer that repeats it would outlive the message.
  if (m.maxViews || m.expiresAt || m.destroyedAt) return '(disappearing message)';
  const content = (m.content ?? '').trim();
  if (parseVemojiMessage(content)) return '(sticker)';
  // Structured cards (money, location, contact) are stored as tagged JSON.
  if (content.startsWith('{') && content.includes('"__')) {
    return `(${content.match(/"__([a-zA-Z]+?)(Card)?"/)?.[1] ?? 'shared'} card)`;
  }
  if (m.mediaUrl) return content ? `(attachment) ${content}` : '(attachment)';
  return content.replace(/\s+/g, ' ');
}
