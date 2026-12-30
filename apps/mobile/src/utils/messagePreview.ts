// What a message says in words. Cards are stored as tagged JSON, which must
// never be shown to people: reply quotes, the pinned banner and Guranda
// screenshots all read messages through here.
import { parseVemojiMessage } from '@mxit2/types';

const rand = (amount: unknown) => `R${Number(amount || 0).toFixed(2)}`;

/** The card inside a message, or null for ordinary text. */
export function parseCard(content?: string | null): Record<string, any> | null {
  if (!content?.startsWith('{') || !content.includes('"__')) return null;
  try {
    const card = JSON.parse(content);
    return Object.keys(card).some((key) => key.startsWith('__') && card[key]) ? card : null;
  } catch {
    return null;
  }
}

export function cardText(card: Record<string, any>): string {
  if (card.__pollCard) return `📊 Poll: ${card.question}`;
  if (card.__pollDraftCard) return `📊 Poll idea: ${card.question}`;
  if (card.__electionCard) return `🗳️ Election: ${card.title}`;
  if (card.__eventCard) return card.title ? `📅 Event: ${card.title}` : '📅 Event';
  if (card.__productCard) return card.name ? `🛍️ ${card.name}` : '🛍️ Product';
  if (card.__locationCard) return card.live ? '📍 Live location' : '📍 Location';
  if (card.__contactCard) return `👤 Contact: ${card.name}`;
  if (card.__profileCard) return `👤 Profile: ${card.displayName || card.username || ''}`.trim();
  if (card.__fileCard) return `📄 ${card.name}`;
  if (card.__moneyCard) return `💸 Money sent: ${rand(card.amount)}`;
  if (card.__paymentRequestCard) return `🧾 Payment request: ${rand(card.amount)}`;
  if (card.__rideCard || card.__rideAskCard || card.__rideDraftCard) return '🚗 Ride';
  if (card.__posterDraftCard) return '🎨 Poster design';
  return 'Shared a card';
}

export function attachmentText(url: string): string {
  if (/\.(m4a|mp3|wav|aac|3gp|ogg|caf)(\?|$)/i.test(url)) return '🎤 Voice message';
  if (/\.(mp4|mov|webm|m3u8)(\?|$)/i.test(url)) return '🎬 Video';
  if (/\.(gif)(\?|$)/i.test(url)) return 'GIF';
  return '📷 Photo';
}

export function messagePreview(content?: string | null, mediaUrl?: string | null): string {
  if (content && parseVemojiMessage(content)) return '🔥 Vemoji';
  const card = parseCard(content);
  if (card) return cardText(card);
  return content || (mediaUrl ? attachmentText(mediaUrl) : '');
}
